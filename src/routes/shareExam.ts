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
  examVariants,
  guestSubmitters,
  practiceSessions,
  proctoringEvents,
  questionGroups,
  questions,
  subjects,
  submissions,
  users,
} from '../db/schema.ts';
import { verifyPassword } from '../lib/auth-crypto.ts';
import { loadQuestionRelations, sanitizeMatchingAndHotspotForAttempt } from '../lib/question-loader.ts';
import { optionalAuth, requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import {
  buildShuffledExamOrder,
  DEFAULT_TRUE_FALSE_SCORING_TABLE,
  generateExamCode,
  getExamAvailability,
  normalizePracticeConfig,
  normalizeProctoringConfig,
  shuffleArray,
} from '../utils/examLogic.ts';

const router = Router();

export async function generateUniqueExamCode(): Promise<string> {
  for (let attempt = 0; attempt < 15; attempt++) {
    const candidate = generateExamCode(6);
    const existing = await db
      .select({ id: exams.id })
      .from(exams)
      .where(eq(exams.examCode, candidate))
      .limit(1);
    if (existing.length === 0) return candidate;
  }
  return generateExamCode(8);
}

const updateShareSchema = z.object({
  accessMode: z.enum(['PUBLIC', 'LOGIN_REQUIRED', 'CLASS_ONLY']),
  classId: z.coerce.number().int().positive().optional().nullable(),
  linkActive: z.boolean().optional(),
  openAt: z.string().optional().nullable(),
  closeAt: z.string().optional().nullable(),
});

router.get('/exams/:id/share', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }

    const [exam] = await db
      .select({
        id: exams.id,
        title: exams.title,
        description: exams.description,
        teacherId: exams.teacherId,
        subjectName: subjects.name,
        classId: exams.classId,
        className: classes.name,
        examCode: exams.examCode,
        accessMode: exams.accessMode,
        linkActive: exams.linkActive,
        duration: exams.duration,
        totalQuestions: exams.totalQuestions,
        maxAttempts: exams.maxAttempts,
        examMode: exams.examMode,
        practiceConfig: exams.practiceConfig,
        openAt: exams.openAt,
        closeAt: exams.closeAt,
      })
      .from(exams)
      .innerJoin(subjects, eq(exams.subjectId, subjects.id))
      .leftJoin(classes, eq(exams.classId, classes.id))
      .where(eq(exams.id, id))
      .limit(1);

    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }

    if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Bạn không có quyền quản lý chia sẻ đề thi này.' });
      return;
    }

    let examCode = exam.examCode;
    if (!examCode) {
      examCode = await generateUniqueExamCode();
      await db.update(exams).set({ examCode }).where(eq(exams.id, exam.id));
    }

    res.json({
      share: {
        ...exam,
        examCode,
        availability: getExamAvailability(exam),
        sharePath: `/exam/${examCode}/intro`,
      },
    });
  } catch (error) {
    console.error('Get share config error:', error);
    res.status(500).json({ error: 'Không thể tải cấu hình chia sẻ đề thi.' });
  }
});

router.patch('/exams/:id/share', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }
    if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Bạn không có quyền cập nhật đề thi này.' });
      return;
    }

    const parsed = updateShareSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Cấu hình link không hợp lệ.' });
      return;
    }

    const data = parsed.data;
    if (data.accessMode === 'CLASS_ONLY' && !data.classId && !exam.classId) {
      res.status(400).json({ error: 'Vui lòng chọn lớp học khi giới hạn truy cập theo lớp.' });
      return;
    }

    const openAt = data.openAt !== undefined ? (data.openAt ? new Date(data.openAt) : null) : exam.openAt;
    const closeAt = data.closeAt !== undefined ? (data.closeAt ? new Date(data.closeAt) : null) : exam.closeAt;
    if (openAt && closeAt && openAt >= closeAt) {
      res.status(400).json({ error: 'Thời gian đóng link phải sau thời gian mở link.' });
      return;
    }

    const nextClassId =
      data.accessMode === 'CLASS_ONLY' ? (data.classId ?? exam.classId) : data.classId !== undefined ? data.classId : exam.classId;

    const [updated] = await db
      .update(exams)
      .set({
        accessMode: data.accessMode,
        classId: nextClassId,
        linkActive: data.linkActive ?? exam.linkActive,
        openAt,
        closeAt,
      })
      .where(eq(exams.id, id))
      .returning();

    res.json({
      share: {
        id: updated.id,
        title: updated.title,
        examCode: updated.examCode,
        accessMode: updated.accessMode,
        classId: updated.classId,
        linkActive: updated.linkActive,
        openAt: updated.openAt,
        closeAt: updated.closeAt,
        availability: getExamAvailability(updated),
        sharePath: `/exam/${updated.examCode}/intro`,
      },
    });
  } catch (error) {
    console.error('Update share config error:', error);
    res.status(500).json({ error: 'Không thể cập nhật cấu hình chia sẻ.' });
  }
});

router.post(
  '/exams/:id/regenerate-code',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
        return;
      }

      const [exam] = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
      if (!exam) {
        res.status(404).json({ error: 'Không tìm thấy đề thi.' });
        return;
      }
      if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Bạn không có quyền thao tác đề thi này.' });
        return;
      }

      const newCode = await generateUniqueExamCode();
      const [updated] = await db
        .update(exams)
        .set({ examCode: newCode, linkActive: true })
        .where(eq(exams.id, id))
        .returning();

      await db.insert(activityLogs).values({
        userId: req.currentUser!.id,
        userEmail: req.currentUser!.email,
        action: 'REGENERATE_EXAM_CODE',
        detail: `Tạo lại mã chia sẻ mới "${newCode}" cho đề thi #${exam.id}`,
      });

      res.json({
        examCode: updated.examCode,
        linkActive: updated.linkActive,
        sharePath: `/exam/${updated.examCode}/intro`,
      });
    } catch (error) {
      console.error('Regenerate exam code error:', error);
      res.status(500).json({ error: 'Không thể tạo lại mã link mới.' });
    }
  },
);

router.get('/exam-links/:examCode/intro', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const rawCode = String(req.params['examCode'] || '').trim().toUpperCase();
    if (!rawCode) {
      res.status(400).json({ error: 'Mã đề thi không hợp lệ.' });
      return;
    }

    const [exam] = await db
      .select({
        id: exams.id,
        title: exams.title,
        description: exams.description,
        subjectId: exams.subjectId,
        subjectName: subjects.name,
        teacherId: exams.teacherId,
        teacherName: users.name,
        classId: exams.classId,
        className: classes.name,
        examCode: exams.examCode,
        accessMode: exams.accessMode,
        linkActive: exams.linkActive,
        examPasswordHash: exams.examPasswordHash,
        proctoringEnabled: exams.proctoringEnabled,
        proctoringConfig: exams.proctoringConfig,
        examFormat: exams.examFormat,
        essayPrompt: exams.essayPrompt,
        essayMaxScore: exams.essayMaxScore,
        trueFalseScoringTable: exams.trueFalseScoringTable,
        duration: exams.duration,
        totalQuestions: exams.totalQuestions,
        shuffleQuestions: exams.shuffleQuestions,
        shuffleOptions: exams.shuffleOptions,
        shuffleMode: exams.shuffleMode,
        showResultMode: exams.showResultMode,
        resultsReleased: exams.resultsReleased,
        showLeaderboard: exams.showLeaderboard,
        maxAttempts: exams.maxAttempts,
        examMode: exams.examMode,
        practiceConfig: exams.practiceConfig,
        openAt: exams.openAt,
        closeAt: exams.closeAt,
      })
      .from(exams)
      .innerJoin(subjects, eq(exams.subjectId, subjects.id))
      .innerJoin(users, eq(exams.teacherId, users.id))
      .leftJoin(classes, eq(exams.classId, classes.id))
      .where(eq(exams.examCode, rawCode))
      .limit(1);

    if (!exam || !exam.linkActive) {
      res.status(404).json({ error: 'Liên kết đề thi không tồn tại hoặc đã bị vô hiệu hóa.' });
      return;
    }

    const user = req.currentUser;
    const availability = getExamAvailability(exam);
    let requiresLogin = false;
    let notInClass = false;
    let accessDeniedReason: string | null = null;

    if (exam.accessMode === 'LOGIN_REQUIRED' && !user) {
      requiresLogin = true;
      accessDeniedReason = 'Đề thi yêu cầu đăng nhập tài khoản OnThi247 để làm bài.';
    } else if (exam.accessMode === 'CLASS_ONLY') {
      if (!user) {
        requiresLogin = true;
        accessDeniedReason = `Đề thi chỉ dành cho học sinh lớp ${exam.className || 'được chỉ định'}. Vui lòng đăng nhập.`;
      } else if (user.role === 'STUDENT' && exam.classId) {
        const member = await db
          .select()
          .from(classMembers)
          .where(and(eq(classMembers.classId, exam.classId), eq(classMembers.userId, user.id)))
          .limit(1);
        if (member.length === 0) {
          notInClass = true;
          accessDeniedReason = `Bạn chưa tham gia lớp ${exam.className || 'được giao đề'}. Hãy tham gia lớp trước khi làm bài.`;
        }
      }
    }

    const mySubmissions = user
      ? await db
          .select()
          .from(submissions)
          .where(and(eq(submissions.examId, exam.id), eq(submissions.studentId, user.id)))
          .orderBy(desc(submissions.id))
      : [];

    let leaderboard: { studentName: string; score: number; durationSeconds: number }[] = [];
    if (exam.showLeaderboard) {
      const allSubs = await db
        .select({
          userName: users.name,
          guestName: guestSubmitters.name,
          score: submissions.score,
          startedAt: submissions.startedAt,
          submittedAt: submissions.submittedAt,
        })
        .from(submissions)
        .leftJoin(users, eq(submissions.studentId, users.id))
        .leftJoin(guestSubmitters, eq(submissions.guestSubmitterId, guestSubmitters.id))
        .where(and(eq(submissions.examId, exam.id), eq(submissions.status, 'SUBMITTED')))
        .orderBy(desc(submissions.score), submissions.submittedAt)
        .limit(10);

      leaderboard = allSubs.map((s) => ({
        studentName: s.userName || s.guestName || 'Thí sinh tự do',
        score: s.score,
        durationSeconds: s.submittedAt
          ? Math.max(1, Math.round((s.submittedAt.getTime() - s.startedAt.getTime()) / 1000))
          : 0,
      }));
    }

    const myPracticeSessions = user
      ? await db
          .select()
          .from(practiceSessions)
          .where(and(eq(practiceSessions.examId, exam.id), eq(practiceSessions.studentId, user.id)))
          .orderBy(desc(practiceSessions.id))
      : [];
    const inProgressPractice = myPracticeSessions.find((p) => p.status === 'IN_PROGRESS');
    const completedPracticeRounds = myPracticeSessions.filter((p) => p.status === 'COMPLETED').length;

    const { examPasswordHash, ...safeExam } = exam;
    res.json({
      exam: {
        ...safeExam,
        hasPassword: Boolean(examPasswordHash),
        proctoringConfig: normalizeProctoringConfig(exam.proctoringConfig),
        trueFalseScoringTable: exam.trueFalseScoringTable ?? DEFAULT_TRUE_FALSE_SCORING_TABLE,
        practiceConfig: normalizePracticeConfig(exam.practiceConfig),
        availability,
      },
      requiresLogin,
      notInClass,
      accessDeniedReason,
      isGuestEligible: exam.accessMode === 'PUBLIC' && !user,
      mySubmissions,
      myPractice: user
        ? {
            inProgressSessionId: inProgressPractice?.id ?? null,
            inProgressRound: inProgressPractice?.round ?? null,
            completedRoundsCount: completedPracticeRounds,
            latestSessionId: myPracticeSessions[0]?.id ?? null,
          }
        : null,
      leaderboard,
    });
  } catch (error) {
    console.error('Get shared exam intro error:', error);
    res.status(500).json({ error: 'Không thể tải thông tin đề thi từ liên kết.' });
  }
});

const guestStartSchema = z.object({
  guestName: z.string().trim().min(2, 'Vui lòng nhập họ và tên (tối thiểu 2 ký tự)').max(120),
  guestClass: z.string().trim().max(120).optional().nullable(),
  guestPhone: z.string().trim().max(40).optional().nullable(),
});

router.post('/exam-links/:examCode/start', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const rawCode = String(req.params['examCode'] || '').trim().toUpperCase();
    const [exam] = await db.select().from(exams).where(eq(exams.examCode, rawCode)).limit(1);

    if (!exam || !exam.linkActive) {
      res.status(404).json({ error: 'Liên kết đề thi không tồn tại hoặc đã bị vô hiệu hóa.' });
      return;
    }

    if (exam.examFormat === 'ESSAY') {
      res.status(400).json({ error: 'Đây là đề thi Tự luận. Vui lòng truy cập trang nộp bài tự luận.' });
      return;
    }

    if (exam.examMode === 'PRACTICE') {
      res.status(400).json({ error: 'Đề này chỉ hỗ trợ chế độ Luyện tập.' });
      return;
    }

    const availability = getExamAvailability(exam);
    if (availability === 'UPCOMING') {
      res.status(403).json({ error: 'Đề thi chưa đến giờ mở.' });
      return;
    }
    if (availability === 'CLOSED') {
      res.status(403).json({ error: 'Đề thi đã hết thời gian làm bài.' });
      return;
    }

    const user = req.currentUser;
    if (exam.accessMode === 'LOGIN_REQUIRED' && !user) {
      res.status(401).json({ error: 'Đề thi yêu cầu đăng nhập để làm bài.' });
      return;
    }
    if (exam.accessMode === 'CLASS_ONLY') {
      if (!user) {
        res.status(401).json({ error: 'Đề thi yêu cầu đăng nhập để xác minh lớp học.' });
        return;
      }
      if (user.role === 'STUDENT' && exam.classId) {
        const member = await db
          .select()
          .from(classMembers)
          .where(and(eq(classMembers.classId, exam.classId), eq(classMembers.userId, user.id)))
          .limit(1);
        if (member.length === 0) {
          res.status(403).json({ error: 'Bạn chưa tham gia lớp học được giao đề thi này.' });
          return;
        }
      }
    }

    let guestSubmitterRow: typeof guestSubmitters.$inferSelect | null = null;
    let activeSub: typeof submissions.$inferSelect | undefined;

    if (user && !req.body?.guestName) {
      const existingSubs = await db
        .select()
        .from(submissions)
        .where(and(eq(submissions.examId, exam.id), eq(submissions.studentId, user.id)))
        .orderBy(desc(submissions.id));

      activeSub = existingSubs.find((s) => s.status === 'IN_PROGRESS');
      const completedCount = existingSubs.filter((s) => s.status === 'SUBMITTED').length;

      if (!activeSub && completedCount >= exam.maxAttempts) {
        res.status(403).json({ error: `Bạn đã hết số lượt làm bài (${exam.maxAttempts} lượt).` });
        return;
      }
    } else {
      // Guest flow (exam.accessMode === 'PUBLIC')
      const headerToken = req.get('x-guest-token')?.trim();
      if (headerToken) {
        const [existingGuest] = await db
          .select()
          .from(guestSubmitters)
          .where(and(eq(guestSubmitters.examId, exam.id), eq(guestSubmitters.guestToken, headerToken)))
          .limit(1);
        if (existingGuest) {
          guestSubmitterRow = existingGuest;
          const [inProg] = await db
            .select()
            .from(submissions)
            .where(
              and(
                eq(submissions.examId, exam.id),
                eq(submissions.guestSubmitterId, existingGuest.id),
                eq(submissions.status, 'IN_PROGRESS'),
              ),
            )
            .orderBy(desc(submissions.id))
            .limit(1);
          activeSub = inProg;
        }
      }

      if (!activeSub) {
        const parsedGuest = guestStartSchema.safeParse(req.body);
        if (!parsedGuest.success) {
          res.status(400).json({ error: parsedGuest.error.issues[0]?.message ?? 'Vui lòng nhập họ tên hợp lệ.' });
          return;
        }
        const token = crypto.randomBytes(24).toString('hex');
        const [createdGuest] = await db
          .insert(guestSubmitters)
          .values({
            examId: exam.id,
            name: parsedGuest.data.guestName,
            className: parsedGuest.data.guestClass || null,
            phone: parsedGuest.data.guestPhone || null,
            guestToken: token,
          })
          .returning();
        guestSubmitterRow = createdGuest;
      }
    }

    if (exam.examPasswordHash && !activeSub) {
      const rawPw = typeof req.body?.examPassword === 'string' ? req.body.examPassword.trim() : '';
      if (!rawPw || !verifyPassword(rawPw, exam.examPasswordHash)) {
        res.status(403).json({
          error: rawPw ? 'Mật khẩu vào thi không chính xác.' : 'Đề thi yêu cầu nhập mật khẩu để bắt đầu.',
          requiresPassword: true,
        });
        return;
      }
    }

    const eqRows = await db
      .select({
        questionId: examQuestions.questionId,
        order: examQuestions.order,
        points: examQuestions.points,
        section: examQuestions.section,
        groupId: examQuestions.groupId,
        content: questions.content,
        imageUrl: questions.imageUrl,
        baseImageUrl: questions.baseImageUrl,
        type: questions.type,
        difficulty: questions.difficulty,
        chapter: questions.chapter,
        answerFormat: questions.answerFormat,
        unit: questions.unit,
      })
      .from(examQuestions)
      .innerJoin(questions, eq(examQuestions.questionId, questions.id))
      .where(eq(examQuestions.examId, exam.id))
      .orderBy(examQuestions.order, examQuestions.id);

    const qIds = eqRows.map((q) => q.questionId);
    const { optsByQ, stmtsByQ, pairsByQ, hotspotsByQ } = await loadQuestionRelations(qIds);
    const groupRows = await db
      .select()
      .from(questionGroups)
      .where(eq(questionGroups.examId, exam.id))
      .orderBy(questionGroups.order, questionGroups.id);
    const groupById = new Map(groupRows.map((g) => [g.id, g]));

    const proctoringConfig = normalizeProctoringConfig(exam.proctoringConfig);
    const incomingDeviceToken =
      typeof req.body?.deviceToken === 'string' && req.body.deviceToken.trim().length > 4
        ? req.body.deviceToken.trim()
        : crypto.randomUUID();

    if (activeSub) {
      if (
        exam.proctoringEnabled &&
        proctoringConfig.singleDeviceLock &&
        activeSub.activeDeviceToken &&
        activeSub.activeDeviceToken !== incomingDeviceToken
      ) {
        await db.insert(proctoringEvents).values({
          submissionId: activeSub.id,
          type: 'MULTIPLE_DEVICE',
          metadata: { reason: 'Phát hiện mở bài thi từ thiết bị khác.' },
        });
        await db
          .update(submissions)
          .set({
            proctoringViolationCount: activeSub.proctoringViolationCount + 1,
            activeDeviceToken: incomingDeviceToken,
          })
          .where(eq(submissions.id, activeSub.id));
        activeSub = {
          ...activeSub,
          proctoringViolationCount: activeSub.proctoringViolationCount + 1,
          activeDeviceToken: incomingDeviceToken,
        };
      }
    } else {
      let orderedIds: number[];
      let assignedVariantCode: string | null = null;
      if (exam.shuffleMode === 'FIXED_VARIANTS') {
        const variants = await db
          .select()
          .from(examVariants)
          .where(eq(examVariants.examId, exam.id))
          .orderBy(examVariants.id);
        if (variants.length > 0) {
          const idx = (user?.id ?? guestSubmitterRow?.id ?? 0) % variants.length;
          assignedVariantCode = variants[idx].code;
          orderedIds = variants[idx].questionOrder.map((e) => e.questionId);
        } else {
          orderedIds = buildShuffledExamOrder(eqRows, {
            shuffleQuestions: exam.shuffleQuestions,
            shuffleMode: exam.shuffleMode,
          });
        }
      } else {
        orderedIds = buildShuffledExamOrder(eqRows, {
          shuffleQuestions: exam.shuffleQuestions,
          shuffleMode: exam.shuffleMode,
        });
      }

      const [inserted] = await db
        .insert(submissions)
        .values({
          examId: exam.id,
          studentId: guestSubmitterRow ? null : user!.id,
          guestSubmitterId: guestSubmitterRow ? guestSubmitterRow.id : null,
          answers: {},
          flagged: [],
          questionOrder: orderedIds,
          variantCode: assignedVariantCode,
          activeDeviceToken: incomingDeviceToken,
          totalCount: eqRows.length,
          status: 'IN_PROGRESS',
        })
        .returning();
      activeSub = inserted;
    }

    const orderList = activeSub.questionOrder.length ? activeSub.questionOrder : qIds;
    const qMap = new Map(eqRows.map((q) => [q.questionId, q]));

    const orderedQuestions = orderList
      .map((qId) => qMap.get(qId))
      .filter((q): q is NonNullable<typeof q> => Boolean(q))
      .map((q) => {
        const qOpts = (optsByQ.get(q.questionId) ?? []).map((o) => ({
          id: o.id,
          questionId: o.questionId,
          content: o.content,
          order: o.order,
        }));
        const qStmts = (stmtsByQ.get(q.questionId) ?? []).map((s) => ({
          id: s.id,
          questionId: s.questionId,
          label: s.label,
          content: s.content,
          order: s.order,
        }));
        const finalOpts =
          exam.shuffleOptions &&
          q.type !== 'TRUE_FALSE' &&
          q.type !== 'FILL_BLANK' &&
          q.type !== 'TRUE_FALSE_GROUP' &&
          q.type !== 'SHORT_ANSWER_NUMBER' &&
          q.type !== 'MATCHING' &&
          q.type !== 'IMAGE_HOTSPOT'
            ? shuffleArray(qOpts)
            : qOpts;
        const extraInteractive = sanitizeMatchingAndHotspotForAttempt({
          type: q.type,
          pairs: pairsByQ.get(q.questionId) ?? [],
          spots: hotspotsByQ.get(q.questionId) ?? [],
          revealAnswers: false,
        });
        const grp = q.groupId ? groupById.get(q.groupId) : undefined;
        return {
          id: q.questionId,
          content: q.content,
          imageUrl: q.imageUrl,
          baseImageUrl: q.baseImageUrl,
          type: q.type,
          difficulty: q.difficulty,
          chapter: q.chapter,
          section: q.section,
          group: grp ? { id: grp.id, title: grp.title, context: grp.context } : undefined,
          points: q.points,
          options:
            q.type === 'FILL_BLANK' ||
            q.type === 'TRUE_FALSE_GROUP' ||
            q.type === 'SHORT_ANSWER_NUMBER' ||
            q.type === 'MATCHING' ||
            q.type === 'IMAGE_HOTSPOT'
              ? []
              : finalOpts,
          statements: q.type === 'TRUE_FALSE_GROUP' ? qStmts : undefined,
          ...extraInteractive,
          answerFormat: q.type === 'SHORT_ANSWER_NUMBER' ? q.answerFormat : undefined,
          unit: q.type === 'SHORT_ANSWER_NUMBER' ? q.unit : undefined,
        };
      });

    res.json({
      exam: {
        id: exam.id,
        examCode: exam.examCode,
        title: exam.title,
        duration: exam.duration,
        totalQuestions: orderedQuestions.length,
        proctoringEnabled: exam.proctoringEnabled,
        proctoringConfig,
        shuffleMode: exam.shuffleMode,
      },
      deviceToken: activeSub.activeDeviceToken || incomingDeviceToken,
      submission: activeSub,
      guestToken: guestSubmitterRow?.guestToken ?? null,
      questions: orderedQuestions,
    });
  } catch (error) {
    console.error('Start shared exam error:', error);
    res.status(500).json({ error: 'Không thể khởi tạo phiên làm bài từ liên kết.' });
  }
});

export default router;
