import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  activityLogs,
  classes,
  classMembers,
  examQuestions,
  exams,
  guestSubmitters,
  hotspots,
  matchingPairs,
  options,
  practiceQuestionResults,
  practiceSessions,
  questions,
  subjects,
  trueFalseStatements,
  users,
} from '../db/schema.ts';
import { loadQuestionRelations, sanitizeMatchingAndHotspotForAttempt } from '../lib/question-loader.ts';
import { awardPracticeGamification, updateStudentMasteryForQuestion } from '../lib/adaptive.ts';
import { optionalAuth, requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import {
  buildRetryRoundQuestionIds,
  checkSingleQuestionAttempt,
  DEFAULT_TRUE_FALSE_SCORING_TABLE,
  getExamAvailability,
  normalizePracticeConfig,
  shuffleArray,
  summarizePracticeRound,
  type QuestionType,
} from '../utils/examLogic.ts';

const router = Router();

const startPracticeSchema = z.object({
  forceNew: z.boolean().optional(),
  guestName: z.string().trim().min(2, 'Vui lòng nhập họ và tên (tối thiểu 2 ký tự)').max(120).optional(),
  guestClass: z.string().trim().max(120).optional().nullable(),
  guestPhone: z.string().trim().max(40).optional().nullable(),
});

const checkAttemptSchema = z.object({
  questionId: z.coerce.number().int().positive(),
  selectedValues: z.array(z.string()).max(30),
  deltaSeconds: z.coerce.number().min(0).max(3600).optional(),
});

const revealAnswerSchema = z.object({
  questionId: z.coerce.number().int().positive(),
});

async function verifyPracticeAccess(
  req: AuthRequest,
  session: typeof practiceSessions.$inferSelect,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const user = req.currentUser;
  if (user && session.studentId === user.id) {
    return { ok: true };
  }
  if (session.guestSubmitterId) {
    const guestToken = req.get('x-guest-token')?.trim();
    if (!guestToken) {
      return { ok: false, status: 401, error: 'Thiếu mã xác thực phiên luyện tập.' };
    }
    const [guest] = await db
      .select()
      .from(guestSubmitters)
      .where(eq(guestSubmitters.id, session.guestSubmitterId))
      .limit(1);
    if (!guest || guest.guestToken !== guestToken) {
      return { ok: false, status: 403, error: 'Không có quyền truy cập phiên luyện tập này.' };
    }
    return { ok: true };
  }
  if (!user) {
    return { ok: false, status: 401, error: 'Vui lòng đăng nhập để tiếp tục luyện tập.' };
  }
  return { ok: false, status: 403, error: 'Không có quyền thao tác trên phiên luyện tập này.' };
}

async function resolveInitialRoundCount(
  session: typeof practiceSessions.$inferSelect,
  fallbackCount: number,
): Promise<number> {
  let rootId = session.id;
  let parentId = session.parentSessionId;
  let guard = 0;
  while (parentId && guard < 20) {
    const [parent] = await db
      .select({ id: practiceSessions.id, parentSessionId: practiceSessions.parentSessionId })
      .from(practiceSessions)
      .where(eq(practiceSessions.id, parentId))
      .limit(1);
    if (!parent) break;
    rootId = parent.id;
    parentId = parent.parentSessionId;
    guard += 1;
  }
  if (rootId === session.id) return fallbackCount;
  const rootResults = await db
    .select({ id: practiceQuestionResults.id })
    .from(practiceQuestionResults)
    .where(eq(practiceQuestionResults.sessionId, rootId));
  return rootResults.length || fallbackCount;
}

async function createOrResumeRound1(params: {
  exam: typeof exams.$inferSelect;
  studentId: number | null;
  guestSubmitterId: number | null;
  forceNew?: boolean;
}) {
  const { exam, studentId, guestSubmitterId, forceNew } = params;

  if (!forceNew) {
    const ownerFilter = studentId
      ? and(eq(practiceSessions.examId, exam.id), eq(practiceSessions.studentId, studentId))
      : and(
          eq(practiceSessions.examId, exam.id),
          eq(practiceSessions.guestSubmitterId, guestSubmitterId!),
        );

    const [inProgress] = await db
      .select()
      .from(practiceSessions)
      .where(and(ownerFilter, eq(practiceSessions.status, 'IN_PROGRESS')))
      .orderBy(desc(practiceSessions.id))
      .limit(1);

    if (inProgress) {
      return inProgress;
    }
  }

  const eqRows = await db
    .select({ questionId: examQuestions.questionId })
    .from(examQuestions)
    .where(eq(examQuestions.examId, exam.id))
    .orderBy(examQuestions.order, examQuestions.id);

  if (eqRows.length === 0) {
    return null;
  }

  const qIds = eqRows.map((r) => r.questionId);
  const orderedIds = exam.shuffleQuestions ? shuffleArray(qIds) : qIds;

  return db.transaction(async (tx) => {
    const [sessionRow] = await tx
      .insert(practiceSessions)
      .values({
        examId: exam.id,
        studentId,
        guestSubmitterId,
        round: 1,
        parentSessionId: null,
        status: 'IN_PROGRESS',
      })
      .returning();

    await tx.insert(practiceQuestionResults).values(
      orderedIds.map((qId, idx) => ({
        sessionId: sessionRow.id,
        questionId: qId,
        wrongAttempts: 0,
        wrongOptionIds: [],
        isCorrectFinal: false,
        timeSpentSeconds: 0,
        order: idx,
      })),
    );

    return sessionRow;
  });
}

router.post('/exams/:id/practice/start', requireAuth, async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    if (!Number.isFinite(examId)) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }

    const parsed = startPracticeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Yêu cầu không hợp lệ.' });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }

    if (exam.examMode !== 'PRACTICE' && exam.examMode !== 'BOTH') {
      res.status(400).json({ error: 'Đề thi này chưa bật chế độ Luyện tập.' });
      return;
    }

    const user = req.currentUser!;
    if (user.role === 'STUDENT' && exam.classId) {
      const member = await db
        .select()
        .from(classMembers)
        .where(and(eq(classMembers.classId, exam.classId), eq(classMembers.userId, user.id)))
        .limit(1);
      if (member.length === 0) {
        res.status(403).json({ error: 'Bạn chưa tham gia lớp học của đề thi này.' });
        return;
      }
    }

    const availability = getExamAvailability(exam);
    if (availability === 'UPCOMING') {
      res.status(403).json({ error: 'Đề luyện tập chưa đến giờ mở.' });
      return;
    }
    if (availability === 'CLOSED') {
      res.status(403).json({ error: 'Đề luyện tập đã hết thời gian mở.' });
      return;
    }

    const sessionRow = await createOrResumeRound1({
      exam,
      studentId: user.id,
      guestSubmitterId: null,
      forceNew: parsed.data.forceNew,
    });

    if (!sessionRow) {
      res.status(400).json({ error: 'Đề thi chưa có câu hỏi nào.' });
      return;
    }

    res.status(201).json({ session: sessionRow, guestToken: null });
  } catch (error) {
    console.error('Start practice error:', error);
    res.status(500).json({ error: 'Không thể khởi tạo phiên luyện tập.' });
  }
});

router.post('/exam-links/:examCode/practice/start', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const rawCode = String(req.params['examCode'] || '').trim().toUpperCase();
    const [exam] = await db.select().from(exams).where(eq(exams.examCode, rawCode)).limit(1);
    if (!exam || !exam.linkActive) {
      res.status(404).json({ error: 'Liên kết đề thi không tồn tại hoặc đã bị vô hiệu hóa.' });
      return;
    }

    if (exam.examMode !== 'PRACTICE' && exam.examMode !== 'BOTH') {
      res.status(400).json({ error: 'Đề thi này chưa bật chế độ Luyện tập.' });
      return;
    }

    const availability = getExamAvailability(exam);
    if (availability === 'UPCOMING') {
      res.status(403).json({ error: 'Đề luyện tập chưa đến giờ mở.' });
      return;
    }
    if (availability === 'CLOSED') {
      res.status(403).json({ error: 'Đề luyện tập đã hết thời gian mở.' });
      return;
    }

    const user = req.currentUser;
    if (exam.accessMode === 'LOGIN_REQUIRED' && !user) {
      res.status(401).json({ error: 'Đề này yêu cầu đăng nhập để luyện tập.' });
      return;
    }
    if (exam.accessMode === 'CLASS_ONLY') {
      if (!user) {
        res.status(401).json({ error: 'Vui lòng đăng nhập để xác minh lớp học.' });
        return;
      }
      if (user.role === 'STUDENT' && exam.classId) {
        const member = await db
          .select()
          .from(classMembers)
          .where(and(eq(classMembers.classId, exam.classId), eq(classMembers.userId, user.id)))
          .limit(1);
        if (member.length === 0) {
          res.status(403).json({ error: 'Bạn chưa tham gia lớp học được giao đề này.' });
          return;
        }
      }
    }

    const parsed = startPracticeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Thông tin thí sinh không hợp lệ.' });
      return;
    }

    let guestRow: typeof guestSubmitters.$inferSelect | null = null;
    if (!user) {
      const headerToken = req.get('x-guest-token')?.trim();
      if (headerToken) {
        const [found] = await db
          .select()
          .from(guestSubmitters)
          .where(and(eq(guestSubmitters.examId, exam.id), eq(guestSubmitters.guestToken, headerToken)))
          .limit(1);
        if (found) guestRow = found;
      }
      if (!guestRow) {
        const token = crypto.randomBytes(24).toString('hex');
        const [createdGuest] = await db
          .insert(guestSubmitters)
          .values({
            examId: exam.id,
            name: parsed.data.guestName || 'Học sinh luyện tập',
            className: parsed.data.guestClass || null,
            phone: parsed.data.guestPhone || null,
            guestToken: token,
          })
          .returning();
        guestRow = createdGuest;
      }
    }

    const sessionRow = await createOrResumeRound1({
      exam,
      studentId: guestRow ? null : user!.id,
      guestSubmitterId: guestRow ? guestRow.id : null,
      forceNew: parsed.data.forceNew,
    });

    if (!sessionRow) {
      res.status(400).json({ error: 'Đề thi chưa có câu hỏi nào.' });
      return;
    }

    res.status(201).json({
      session: sessionRow,
      guestToken: guestRow?.guestToken ?? null,
    });
  } catch (error) {
    console.error('Start shared practice error:', error);
    res.status(500).json({ error: 'Không thể khởi tạo phiên luyện tập.' });
  }
});

router.get('/practice/:sessionId', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params['sessionId']);
    if (!Number.isFinite(sessionId)) {
      res.status(400).json({ error: 'ID phiên luyện tập không hợp lệ.' });
      return;
    }

    const [session] = await db
      .select()
      .from(practiceSessions)
      .where(eq(practiceSessions.id, sessionId))
      .limit(1);

    if (!session) {
      res.status(404).json({ error: 'Không tìm thấy phiên luyện tập.' });
      return;
    }

    const access = await verifyPracticeAccess(req, session);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const [exam] = await db
      .select({
        id: exams.id,
        examCode: exams.examCode,
        title: exams.title,
        subjectName: subjects.name,
        examMode: exams.examMode,
        shuffleOptions: exams.shuffleOptions,
        practiceConfig: exams.practiceConfig,
        trueFalseScoringTable: exams.trueFalseScoringTable,
        aiTutorEnabled: exams.aiTutorEnabled,
        gamificationEnabled: exams.gamificationEnabled,
      })
      .from(exams)
      .innerJoin(subjects, eq(exams.subjectId, subjects.id))
      .where(eq(exams.id, session.examId))
      .limit(1);

    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }

    const config = normalizePracticeConfig(exam.practiceConfig);
    const resultRows = await db
      .select()
      .from(practiceQuestionResults)
      .where(eq(practiceQuestionResults.sessionId, session.id))
      .orderBy(practiceQuestionResults.order, practiceQuestionResults.id);

    const qIds = resultRows.map((r) => r.questionId);
    const questionRows = qIds.length
      ? await db.select().from(questions).where(inArray(questions.id, qIds))
      : [];
    const { optsByQ, stmtsByQ, pairsByQ, hotspotsByQ } = await loadQuestionRelations(qIds);

    const qMap = new Map(questionRows.map((q) => [q.id, q]));

    const initialTotalCount = await resolveInitialRoundCount(session, resultRows.length);
    const summary = summarizePracticeRound(resultRows, initialTotalCount);

    const items = resultRows
      .map((r) => {
        const q = qMap.get(r.questionId);
        if (!q) return null;

        const qOpts = optsByQ.get(q.id) ?? [];
        const qStmts = stmtsByQ.get(q.id) ?? [];
        const showHint =
          Boolean(q.hint) &&
          (r.isCorrectFinal ||
            (config.showHintAfterNFails > 0 && r.wrongAttempts >= config.showHintAfterNFails));
        const canRevealAnswer =
          config.showAnswerAfterNFails > 0 && r.wrongAttempts >= config.showAnswerAfterNFails;
        const shouldIncludeReveal = r.isCorrectFinal;

        const safeOptions =
          q.type === 'FILL_BLANK' ||
          q.type === 'TRUE_FALSE_GROUP' ||
          q.type === 'SHORT_ANSWER_NUMBER' ||
          q.type === 'MATCHING' ||
          q.type === 'IMAGE_HOTSPOT'
            ? []
            : qOpts.map((o) => ({
                id: o.id,
                questionId: o.questionId,
                content: o.content,
                order: o.order,
                ...(shouldIncludeReveal ? { isCorrect: o.isCorrect } : {}),
              }));

        const safeStatements =
          q.type === 'TRUE_FALSE_GROUP'
            ? qStmts.map((s) => ({
                id: s.id,
                questionId: s.questionId,
                label: s.label,
                content: s.content,
                order: s.order,
                ...(shouldIncludeReveal
                  ? { isCorrectTrue: s.isCorrectTrue, explanation: s.explanation }
                  : {}),
              }))
            : undefined;

        const extraInteractive = sanitizeMatchingAndHotspotForAttempt({
          type: q.type,
          pairs: pairsByQ.get(q.id) ?? [],
          spots: hotspotsByQ.get(q.id) ?? [],
          revealAnswers: shouldIncludeReveal,
        });

        return {
          resultId: r.id,
          questionId: q.id,
          order: r.order,
          wrongAttempts: r.wrongAttempts,
          wrongOptionIds: r.wrongOptionIds ?? [],
          isCorrectFinal: r.isCorrectFinal,
          timeSpentSeconds: r.timeSpentSeconds,
          hint: showHint ? q.hint : null,
          hasHint: Boolean(q.hint),
          canRevealAnswer,
          explanation:
            r.isCorrectFinal && config.showExplanationAfterCorrect ? q.explanation : null,
          correctAnswer:
            shouldIncludeReveal && q.type === 'SHORT_ANSWER_NUMBER' ? q.correctAnswer : undefined,
          fillBlankAnswer:
            shouldIncludeReveal && q.type === 'FILL_BLANK'
              ? qOpts.filter((o) => o.isCorrect).map((o) => o.content)
              : undefined,
          question: {
            id: q.id,
            content: q.content,
            imageUrl: q.imageUrl,
            baseImageUrl: q.baseImageUrl,
            type: q.type,
            difficulty: q.difficulty,
            chapter: q.chapter,
            answerFormat: q.type === 'SHORT_ANSWER_NUMBER' ? q.answerFormat : undefined,
            unit: q.type === 'SHORT_ANSWER_NUMBER' ? q.unit : undefined,
            options: safeOptions,
            statements: safeStatements,
            ...extraInteractive,
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    res.json({
      session,
      exam: {
        ...exam,
        practiceConfig: config,
        trueFalseScoringTable: exam.trueFalseScoringTable ?? DEFAULT_TRUE_FALSE_SCORING_TABLE,
      },
      summary,
      items,
    });
  } catch (error) {
    console.error('Get practice session error:', error);
    res.status(500).json({ error: 'Không thể tải phiên luyện tập.' });
  }
});

router.post('/practice/:sessionId/check', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params['sessionId']);
    if (!Number.isFinite(sessionId)) {
      res.status(400).json({ error: 'ID phiên luyện tập không hợp lệ.' });
      return;
    }

    const [session] = await db
      .select()
      .from(practiceSessions)
      .where(eq(practiceSessions.id, sessionId))
      .limit(1);

    if (!session) {
      res.status(404).json({ error: 'Không tìm thấy phiên luyện tập.' });
      return;
    }

    const access = await verifyPracticeAccess(req, session);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const parsed = checkAttemptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu kiểm tra không hợp lệ.' });
      return;
    }

    const { questionId, selectedValues, deltaSeconds } = parsed.data;

    const [exam] = await db.select().from(exams).where(eq(exams.id, session.examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }
    const config = normalizePracticeConfig(exam.practiceConfig);

    const [resultRow] = await db
      .select()
      .from(practiceQuestionResults)
      .where(
        and(
          eq(practiceQuestionResults.sessionId, session.id),
          eq(practiceQuestionResults.questionId, questionId),
        ),
      )
      .limit(1);

    if (!resultRow) {
      res.status(404).json({ error: 'Câu hỏi không thuộc phiên luyện tập này.' });
      return;
    }

    const [question] = await db
      .select()
      .from(questions)
      .where(eq(questions.id, questionId))
      .limit(1);
    if (!question) {
      res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
      return;
    }

    const [qOpts, qStmts, qPairs, qSpots] = await Promise.all([
      db
        .select()
        .from(options)
        .where(eq(options.questionId, questionId))
        .orderBy(options.order, options.id),
      db
        .select()
        .from(trueFalseStatements)
        .where(eq(trueFalseStatements.questionId, questionId))
        .orderBy(trueFalseStatements.order, trueFalseStatements.id),
      db
        .select()
        .from(matchingPairs)
        .where(eq(matchingPairs.questionId, questionId))
        .orderBy(matchingPairs.order, matchingPairs.id),
      db
        .select()
        .from(hotspots)
        .where(eq(hotspots.questionId, questionId))
        .orderBy(hotspots.order, hotspots.id),
    ]);

    const addedSec =
      typeof deltaSeconds === 'number' && Number.isFinite(deltaSeconds)
        ? Math.max(0, Math.min(3600, Math.round(deltaSeconds)))
        : 0;

    if (resultRow.isCorrectFinal) {
      const allResults = await db
        .select()
        .from(practiceQuestionResults)
        .where(eq(practiceQuestionResults.sessionId, session.id))
        .orderBy(practiceQuestionResults.order, practiceQuestionResults.id);
      const initialCount = await resolveInitialRoundCount(session, allResults.length);
      res.json({
        isCorrect: true,
        wrongAttempts: resultRow.wrongAttempts,
        wrongOptionIds: resultRow.wrongOptionIds,
        explanation: config.showExplanationAfterCorrect ? question.explanation : null,
        correctOptionIds: qOpts.filter((o) => o.isCorrect).map((o) => o.id),
        correctAnswer: question.type === 'SHORT_ANSWER_NUMBER' ? question.correctAnswer : undefined,
        fillBlankAnswer:
          question.type === 'FILL_BLANK'
            ? qOpts.filter((o) => o.isCorrect).map((o) => o.content)
            : undefined,
        statements:
          question.type === 'TRUE_FALSE_GROUP'
            ? qStmts.map((s) => ({
                id: s.id,
                label: s.label,
                content: s.content,
                isCorrectTrue: s.isCorrectTrue,
                explanation: s.explanation,
              }))
            : undefined,
        matchingPairs: question.type === 'MATCHING' ? qPairs : undefined,
        hotspots: question.type === 'IMAGE_HOTSPOT' ? qSpots : undefined,
        sessionCompleted: session.status === 'COMPLETED',
        summary: summarizePracticeRound(allResults, initialCount),
      });
      return;
    }

    const attempt = checkSingleQuestionAttempt(
      {
        id: question.id,
        type: question.type as QuestionType,
        points: 1,
        options: qOpts.map((o) => ({ id: o.id, content: o.content, isCorrect: o.isCorrect })),
        statements: qStmts.map((s) => ({
          id: s.id,
          label: s.label,
          content: s.content,
          isCorrectTrue: s.isCorrectTrue,
          explanation: s.explanation,
        })),
        matchingPairs: qPairs.map((p) => ({
          id: p.id,
          leftItem: p.leftItem,
          rightItem: p.rightItem,
        })),
        hotspots: qSpots.map((h) => ({
          id: h.id,
          x: h.x,
          y: h.y,
          label: h.label,
        })),
        correctAnswer: question.correctAnswer,
        answerFormat: question.answerFormat,
        decimalPlaces: question.decimalPlaces,
        tolerance: question.tolerance,
        unit: question.unit,
      },
      selectedValues,
      { trueFalseScoringTable: exam.trueFalseScoringTable },
    );

    if (attempt.isCorrect) {
      await db
        .update(practiceQuestionResults)
        .set({
          isCorrectFinal: true,
          timeSpentSeconds: resultRow.timeSpentSeconds + addedSec,
        })
        .where(eq(practiceQuestionResults.id, resultRow.id));

      const allResults = await db
        .select()
        .from(practiceQuestionResults)
        .where(eq(practiceQuestionResults.sessionId, session.id))
        .orderBy(practiceQuestionResults.order, practiceQuestionResults.id);

      const allPassed = allResults.length > 0 && allResults.every((r) => r.isCorrectFinal);
      if (allPassed && session.status !== 'COMPLETED') {
        await db
          .update(practiceSessions)
          .set({ status: 'COMPLETED', completedAt: new Date() })
          .where(eq(practiceSessions.id, session.id));
      }

      const initialCount = await resolveInitialRoundCount(session, allResults.length);
      const summary = summarizePracticeRound(allResults, initialCount);

      let gamification = null;
      if (session.studentId) {
        updateStudentMasteryForQuestion({
          studentId: session.studentId,
          questionId,
          isCorrect: true,
          wrongAttempts: resultRow.wrongAttempts,
        }).catch(() => {});
        if (exam.gamificationEnabled !== false) {
          gamification = await awardPracticeGamification({
            studentId: session.studentId,
            wrongAttempts: resultRow.wrongAttempts,
            roundCompleted: allPassed,
          }).catch(() => null);
        }
      }

      res.json({
        isCorrect: true,
        wrongAttempts: resultRow.wrongAttempts,
        wrongOptionIds: resultRow.wrongOptionIds,
        explanation: config.showExplanationAfterCorrect ? question.explanation : null,
        correctOptionIds: qOpts.filter((o) => o.isCorrect).map((o) => o.id),
        correctAnswer: question.type === 'SHORT_ANSWER_NUMBER' ? question.correctAnswer : undefined,
        fillBlankAnswer:
          question.type === 'FILL_BLANK'
            ? qOpts.filter((o) => o.isCorrect).map((o) => o.content)
            : undefined,
        statements:
          question.type === 'TRUE_FALSE_GROUP'
            ? qStmts.map((s) => ({
                id: s.id,
                label: s.label,
                content: s.content,
                isCorrectTrue: s.isCorrectTrue,
                explanation: s.explanation,
              }))
            : undefined,
        matchingPairs: question.type === 'MATCHING' ? qPairs : undefined,
        hotspots: question.type === 'IMAGE_HOTSPOT' ? qSpots : undefined,
        sessionCompleted: allPassed,
        summary,
        gamification,
      });
      return;
    }

    // Wrong answer
    const nextWrongAttempts = resultRow.wrongAttempts + 1;
    const prevKeys = Array.isArray(resultRow.wrongOptionIds) ? resultRow.wrongOptionIds : [];
    const nextWrongKeys =
      attempt.wrongSelectionKey && !prevKeys.includes(attempt.wrongSelectionKey)
        ? [...prevKeys, attempt.wrongSelectionKey]
        : prevKeys;

    await db
      .update(practiceQuestionResults)
      .set({
        wrongAttempts: nextWrongAttempts,
        wrongOptionIds: nextWrongKeys,
        timeSpentSeconds: resultRow.timeSpentSeconds + addedSec,
      })
      .where(eq(practiceQuestionResults.id, resultRow.id));

    const showHint =
      Boolean(question.hint) &&
      config.showHintAfterNFails > 0 &&
      nextWrongAttempts >= config.showHintAfterNFails;
    const canRevealAnswer =
      config.showAnswerAfterNFails > 0 && nextWrongAttempts >= config.showAnswerAfterNFails;

    res.json({
      isCorrect: false,
      wrongAttempts: nextWrongAttempts,
      wrongOptionIds: nextWrongKeys,
      hint: showHint ? question.hint : null,
      canRevealAnswer,
      sessionCompleted: false,
    });
  } catch (error) {
    console.error('Check practice attempt error:', error);
    res.status(500).json({ error: 'Không thể kiểm tra câu trả lời.' });
  }
});

router.post('/practice/:sessionId/reveal', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params['sessionId']);
    if (!Number.isFinite(sessionId)) {
      res.status(400).json({ error: 'ID phiên luyện tập không hợp lệ.' });
      return;
    }

    const parsed = revealAnswerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
      return;
    }

    const [session] = await db
      .select()
      .from(practiceSessions)
      .where(eq(practiceSessions.id, sessionId))
      .limit(1);

    if (!session) {
      res.status(404).json({ error: 'Không tìm thấy phiên luyện tập.' });
      return;
    }

    const access = await verifyPracticeAccess(req, session);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, session.examId)).limit(1);
    const config = normalizePracticeConfig(exam?.practiceConfig);

    const [resultRow] = await db
      .select()
      .from(practiceQuestionResults)
      .where(
        and(
          eq(practiceQuestionResults.sessionId, session.id),
          eq(practiceQuestionResults.questionId, parsed.data.questionId),
        ),
      )
      .limit(1);

    if (!resultRow) {
      res.status(404).json({ error: 'Không tìm thấy câu hỏi trong phiên luyện tập.' });
      return;
    }

    if (
      !resultRow.isCorrectFinal &&
      (config.showAnswerAfterNFails <= 0 || resultRow.wrongAttempts < config.showAnswerAfterNFails)
    ) {
      res.status(403).json({
        error: `Bạn cần thử ít nhất ${config.showAnswerAfterNFails} lần trước khi xem đáp án.`,
      });
      return;
    }

    const [question] = await db
      .select()
      .from(questions)
      .where(eq(questions.id, parsed.data.questionId))
      .limit(1);
    if (!question) {
      res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
      return;
    }

    const [qOpts, qStmts, qPairs, qSpots] = await Promise.all([
      db
        .select()
        .from(options)
        .where(eq(options.questionId, question.id))
        .orderBy(options.order, options.id),
      db
        .select()
        .from(trueFalseStatements)
        .where(eq(trueFalseStatements.questionId, question.id))
        .orderBy(trueFalseStatements.order, trueFalseStatements.id),
      db
        .select()
        .from(matchingPairs)
        .where(eq(matchingPairs.questionId, question.id))
        .orderBy(matchingPairs.order, matchingPairs.id),
      db
        .select()
        .from(hotspots)
        .where(eq(hotspots.questionId, question.id))
        .orderBy(hotspots.order, hotspots.id),
    ]);

    res.json({
      questionId: question.id,
      explanation: question.explanation,
      correctOptionIds: qOpts.filter((o) => o.isCorrect).map((o) => o.id),
      correctOptionContents: qOpts.filter((o) => o.isCorrect).map((o) => o.content),
      correctAnswer: question.type === 'SHORT_ANSWER_NUMBER' ? question.correctAnswer : undefined,
      unit: question.type === 'SHORT_ANSWER_NUMBER' ? question.unit : undefined,
      statements:
        question.type === 'TRUE_FALSE_GROUP'
          ? qStmts.map((s) => ({
              id: s.id,
              label: s.label,
              content: s.content,
              isCorrectTrue: s.isCorrectTrue,
              explanation: s.explanation,
            }))
          : undefined,
      matchingPairs: question.type === 'MATCHING' ? qPairs : undefined,
      hotspots: question.type === 'IMAGE_HOTSPOT' ? qSpots : undefined,
    });
  } catch (error) {
    console.error('Reveal practice answer error:', error);
    res.status(500).json({ error: 'Không thể xem đáp án câu hỏi.' });
  }
});

router.post('/practice/:sessionId/retry-wrong', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params['sessionId']);
    if (!Number.isFinite(sessionId)) {
      res.status(400).json({ error: 'ID phiên luyện tập không hợp lệ.' });
      return;
    }

    const [session] = await db
      .select()
      .from(practiceSessions)
      .where(eq(practiceSessions.id, sessionId))
      .limit(1);

    if (!session) {
      res.status(404).json({ error: 'Không tìm thấy phiên luyện tập.' });
      return;
    }

    const access = await verifyPracticeAccess(req, session);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    if (session.status !== 'COMPLETED') {
      res.status(400).json({ error: 'Bạn cần hoàn thành tất cả câu hỏi trong vòng hiện tại trước.' });
      return;
    }

    // Return existing child session if already created for this round
    const [existingNext] = await db
      .select()
      .from(practiceSessions)
      .where(eq(practiceSessions.parentSessionId, session.id))
      .orderBy(desc(practiceSessions.id))
      .limit(1);

    if (existingNext) {
      const nextCountRows = await db
        .select({ id: practiceQuestionResults.id })
        .from(practiceQuestionResults)
        .where(eq(practiceQuestionResults.sessionId, existingNext.id));
      res.json({
        alreadyMastered: false,
        nextSessionId: existingNext.id,
        round: existingNext.round,
        questionCount: nextCountRows.length,
      });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, session.examId)).limit(1);
    const config = normalizePracticeConfig(exam?.practiceConfig);

    const results = await db
      .select()
      .from(practiceQuestionResults)
      .where(eq(practiceQuestionResults.sessionId, session.id))
      .orderBy(practiceQuestionResults.order, practiceQuestionResults.id);

    const retryIds = buildRetryRoundQuestionIds(results, config.shuffleOnRetryRound);
    if (retryIds.length === 0) {
      res.json({ alreadyMastered: true, nextSessionId: null, round: session.round, questionCount: 0 });
      return;
    }

    const nextSession = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(practiceSessions)
        .values({
          examId: session.examId,
          studentId: session.studentId,
          guestSubmitterId: session.guestSubmitterId,
          round: session.round + 1,
          parentSessionId: session.id,
          status: 'IN_PROGRESS',
        })
        .returning();

      await tx.insert(practiceQuestionResults).values(
        retryIds.map((qId, idx) => ({
          sessionId: inserted.id,
          questionId: qId,
          wrongAttempts: 0,
          wrongOptionIds: [],
          isCorrectFinal: false,
          timeSpentSeconds: 0,
          order: idx,
        })),
      );

      return inserted;
    });

    await db.insert(activityLogs).values({
      userId: req.currentUser?.id ?? null,
      userEmail: req.currentUser?.email ?? `guest#${session.guestSubmitterId ?? session.id}`,
      action: 'PRACTICE_RETRY_ROUND',
      detail: `Tạo vòng luyện tập #${nextSession.round} (${retryIds.length} câu sai) cho đề #${session.examId}`,
    });

    res.status(201).json({
      alreadyMastered: false,
      nextSessionId: nextSession.id,
      round: nextSession.round,
      questionCount: retryIds.length,
    });
  } catch (error) {
    console.error('Create retry-wrong round error:', error);
    res.status(500).json({ error: 'Không thể tạo vòng luyện lại câu sai.' });
  }
});

router.get(
  '/exams/:id/practice-report',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const examId = Number(req.params['id']);
      if (!Number.isFinite(examId)) {
        res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
        return;
      }

      const [exam] = await db
        .select({
          id: exams.id,
          title: exams.title,
          teacherId: exams.teacherId,
          subjectName: subjects.name,
          className: classes.name,
          totalQuestions: exams.totalQuestions,
          examMode: exams.examMode,
        })
        .from(exams)
        .innerJoin(subjects, eq(exams.subjectId, subjects.id))
        .leftJoin(classes, eq(exams.classId, classes.id))
        .where(eq(exams.id, examId))
        .limit(1);

      if (!exam) {
        res.status(404).json({ error: 'Không tìm thấy đề thi.' });
        return;
      }
      if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Bạn không có quyền xem báo cáo luyện tập của đề này.' });
        return;
      }

      const sessions = await db
        .select({
          id: practiceSessions.id,
          studentId: practiceSessions.studentId,
          guestSubmitterId: practiceSessions.guestSubmitterId,
          userName: users.name,
          userEmail: users.email,
          guestName: guestSubmitters.name,
          guestClass: guestSubmitters.className,
          round: practiceSessions.round,
          parentSessionId: practiceSessions.parentSessionId,
          status: practiceSessions.status,
          startedAt: practiceSessions.startedAt,
          completedAt: practiceSessions.completedAt,
        })
        .from(practiceSessions)
        .leftJoin(users, eq(practiceSessions.studentId, users.id))
        .leftJoin(guestSubmitters, eq(practiceSessions.guestSubmitterId, guestSubmitters.id))
        .where(eq(practiceSessions.examId, examId))
        .orderBy(desc(practiceSessions.id));

      const sessionIds = sessions.map((s) => s.id);
      const pResults = sessionIds.length
        ? await db
            .select()
            .from(practiceQuestionResults)
            .where(inArray(practiceQuestionResults.sessionId, sessionIds))
        : [];

      const eqRows = await db
        .select({
          questionId: examQuestions.questionId,
          content: questions.content,
          chapter: questions.chapter,
          type: questions.type,
        })
        .from(examQuestions)
        .innerJoin(questions, eq(examQuestions.questionId, questions.id))
        .where(eq(examQuestions.examId, examId))
        .orderBy(examQuestions.order, examQuestions.id);

      const qIds = eqRows.map((q) => q.questionId);
      const optRows = qIds.length
        ? await db.select().from(options).where(inArray(options.questionId, qIds))
        : [];
      const optById = new Map(optRows.map((o) => [o.id, o]));
      const qMap = new Map(eqRows.map((q) => [q.questionId, q]));

      const resultsBySession = new Map<number, typeof pResults>();
      for (const r of pResults) {
        const list = resultsBySession.get(r.sessionId) ?? [];
        list.push(r);
        resultsBySession.set(r.sessionId, list);
      }

      // Group learner progress
      const learnerMap = new Map<
        string,
        {
          learnerKey: string;
          studentName: string;
          studentEmail: string;
          sessions: typeof sessions;
        }
      >();
      for (const s of sessions) {
        const key = s.studentId
          ? `u:${s.studentId}`
          : s.guestSubmitterId
            ? `g:${s.guestSubmitterId}`
            : `s:${s.id}`;
        const existing = learnerMap.get(key);
        const name = s.userName || s.guestName || 'Học sinh luyện tập';
        const email =
          s.userEmail || (s.guestClass ? `Khách · ${s.guestClass}` : 'Khách luyện tập');
        if (existing) {
          existing.sessions.push(s);
        } else {
          learnerMap.set(key, { learnerKey: key, studentName: name, studentEmail: email, sessions: [s] });
        }
      }

      const studentProgress = Array.from(learnerMap.values()).map((entry) => {
        const completedSessions = entry.sessions.filter((s) => s.status === 'COMPLETED');
        const maxRoundReached = Math.max(...entry.sessions.map((s) => s.round));
        const latest = entry.sessions[0];
        const latestRes = resultsBySession.get(latest.id) ?? [];
        const allLearnerResults = entry.sessions.flatMap((s) => resultsBySession.get(s.id) ?? []);
        const totalWrongAttempts = allLearnerResults.reduce((sum, r) => sum + r.wrongAttempts, 0);

        const initialTotal = exam.totalQuestions || latestRes.length;
        const latestSummary = summarizePracticeRound(latestRes, initialTotal);
        const isFullyMastered =
          latest.status === 'COMPLETED' && latestSummary.wrongQuestionIds.length === 0;

        // Per-question wrong count across rounds for this learner
        const wrongByQ = new Map<number, { wrongAttempts: number; roundsMissed: number }>();
        for (const r of allLearnerResults) {
          if (r.wrongAttempts > 0) {
            const prev = wrongByQ.get(r.questionId) ?? { wrongAttempts: 0, roundsMissed: 0 };
            wrongByQ.set(r.questionId, {
              wrongAttempts: prev.wrongAttempts + r.wrongAttempts,
              roundsMissed: prev.roundsMissed + 1,
            });
          }
        }
        const hardestQuestionsForStudent = Array.from(wrongByQ.entries())
          .sort((a, b) => b[1].wrongAttempts - a[1].wrongAttempts)
          .slice(0, 3)
          .map(([qId, stats]) => ({
            questionId: qId,
            content: qMap.get(qId)?.content ?? `Câu #${qId}`,
            wrongAttempts: stats.wrongAttempts,
            roundsMissed: stats.roundsMissed,
          }));

        return {
          learnerKey: entry.learnerKey,
          studentName: entry.studentName,
          studentEmail: entry.studentEmail,
          roundsStarted: entry.sessions.length,
          roundsCompleted: completedSessions.length,
          maxRoundReached,
          latestStatus: latest.status,
          totalWrongAttempts,
          masteredCount: isFullyMastered ? initialTotal : latestSummary.masteredCount,
          initialTotalCount: initialTotal,
          isFullyMastered,
          lastActivityAt: latest.completedAt ?? latest.startedAt,
          hardestQuestionsForStudent,
        };
      });

      // Class-wide hardest questions (ranked by total wrong attempts before getting right)
      const qStatsMap = new Map<
        number,
        {
          totalAttemptsRows: number;
          totalWrongAttempts: number;
          sessionsMissed: number;
          wrongChoiceCounts: Map<string, number>;
        }
      >();

      for (const r of pResults) {
        const entry = qStatsMap.get(r.questionId) ?? {
          totalAttemptsRows: 0,
          totalWrongAttempts: 0,
          sessionsMissed: 0,
          wrongChoiceCounts: new Map<string, number>(),
        };
        entry.totalAttemptsRows += 1;
        entry.totalWrongAttempts += r.wrongAttempts;
        if (r.wrongAttempts > 0) entry.sessionsMissed += 1;
        for (const wKey of r.wrongOptionIds ?? []) {
          entry.wrongChoiceCounts.set(wKey, (entry.wrongChoiceCounts.get(wKey) ?? 0) + 1);
        }
        qStatsMap.set(r.questionId, entry);
      }

      const hardestQuestions = eqRows
        .map((q) => {
          const st = qStatsMap.get(q.questionId);
          if (!st || st.totalAttemptsRows === 0) {
            return {
              questionId: q.questionId,
              content: q.content,
              chapter: q.chapter,
              type: q.type,
              totalPracticeHits: 0,
              sessionsMissed: 0,
              totalWrongAttempts: 0,
              avgWrongPerTry: 0,
              topWrongAnswer: null as string | null,
            };
          }

          let topWrongAnswer: string | null = null;
          let topWrongCount = 0;
          for (const [key, cnt] of st.wrongChoiceCounts.entries()) {
            if (cnt > topWrongCount) {
              topWrongCount = cnt;
              const optId = Number(key);
              if ((q.type === 'SINGLE_CHOICE' || q.type === 'TRUE_FALSE') && Number.isFinite(optId)) {
                topWrongAnswer = optById.get(optId)?.content ?? key;
              } else {
                topWrongAnswer = key;
              }
            }
          }

          return {
            questionId: q.questionId,
            content: q.content,
            chapter: q.chapter,
            type: q.type,
            totalPracticeHits: st.totalAttemptsRows,
            sessionsMissed: st.sessionsMissed,
            totalWrongAttempts: st.totalWrongAttempts,
            avgWrongPerTry:
              Math.round((st.totalWrongAttempts / st.totalAttemptsRows) * 100) / 100,
            topWrongAnswer,
          };
        })
        .sort((a, b) => b.totalWrongAttempts - a.totalWrongAttempts);

      const completedRoundsCount = sessions.filter((s) => s.status === 'COMPLETED').length;
      const fullMasteryCount = studentProgress.filter((s) => s.isFullyMastered).length;
      const totalWrongAll = pResults.reduce((sum, r) => sum + r.wrongAttempts, 0);

      res.json({
        summary: {
          totalLearners: studentProgress.length,
          totalRounds: sessions.length,
          completedRounds: completedRoundsCount,
          fullMasteryLearners: fullMasteryCount,
          fullMasteryRate:
            studentProgress.length > 0
              ? Math.round((fullMasteryCount / studentProgress.length) * 100)
              : 0,
          avgWrongAttemptsPerQuestion:
            pResults.length > 0 ? Math.round((totalWrongAll / pResults.length) * 100) / 100 : 0,
        },
        studentProgress,
        hardestQuestions: hardestQuestions.slice(0, 12),
      });
    } catch (error) {
      console.error('Practice report error:', error);
      res.status(500).json({ error: 'Không thể tải báo cáo luyện tập.' });
    }
  },
);

export default router;
