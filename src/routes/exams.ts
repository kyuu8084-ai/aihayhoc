import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  activityLogs,
  classes,
  classMembers,
  essaySubmissions,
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
import { hashPassword, verifyPassword } from '../lib/auth-crypto.ts';
import { loadQuestionRelations, sanitizeMatchingAndHotspotForAttempt } from '../lib/question-loader.ts';
import { optionalAuth, requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import {
  buildScoreDistribution,
  buildShuffledExamOrder,
  canRevealAnswers,
  DEFAULT_TRUE_FALSE_SCORING_TABLE,
  getExamAvailability,
  gradeSubmission,
  normalizePracticeConfig,
  normalizeProctoringConfig,
  normalizeTrueFalseScoringTable,
  shuffleArray,
  type QuestionType,
} from '../utils/examLogic.ts';
import { generateUniqueExamCode } from './shareExam.ts';

const router = Router();

const createExamSchema = z.object({
  title: z.string().trim().min(3, 'Tên đề thi tối thiểu 3 ký tự').max(200),
  description: z.string().trim().max(1000).optional().nullable(),
  subjectId: z.coerce.number().int().positive(),
  classId: z.coerce.number().int().positive().optional().nullable(),
  targetClassIds: z.array(z.coerce.number().int().positive()).optional().nullable(),
  organizationId: z.coerce.number().int().positive().optional().nullable(),
  submitForApproval: z.boolean().optional(),
  accessMode: z.enum(['PUBLIC', 'LOGIN_REQUIRED', 'CLASS_ONLY']).optional(),
  examPassword: z.string().trim().max(80).optional().nullable(),
  proctoringEnabled: z.boolean().optional(),
  proctoringConfig: z
    .object({
      requireCamera: z.boolean().optional(),
      snapshotIntervalSeconds: z.coerce.number().int().min(15).max(300).optional(),
      requireMic: z.boolean().optional(),
      micAnomalyDetect: z.boolean().optional(),
      lockFullscreen: z.boolean().optional(),
      detectTabSwitch: z.boolean().optional(),
      blockCopyPaste: z.boolean().optional(),
      singleDeviceLock: z.boolean().optional(),
      violationAction: z.enum(['LOG_ONLY', 'WARN', 'AUTO_SUBMIT']).optional(),
      maxViolationsBeforeSubmit: z.coerce.number().int().min(1).max(20).optional(),
    })
    .optional()
    .nullable(),
  examFormat: z.enum(['QUIZ', 'ESSAY']).default('QUIZ'),
  essayPrompt: z.string().trim().max(6000).optional().nullable(),
  essayAttachmentUrl: z.string().trim().max(500).optional().nullable(),
  essaySampleAnswer: z.string().trim().max(8000).optional().nullable(),
  essayMaxScore: z.coerce.number().min(1).max(100).optional(),
  essayRubric: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(40),
        title: z.string().trim().min(1).max(200),
        maxPoints: z.coerce.number().min(0.25).max(100),
        description: z.string().trim().max(500).optional(),
      }),
    )
    .optional()
    .nullable(),
  trueFalseScoringTable: z
    .object({
      '1': z.coerce.number().min(0).max(10).default(0.1),
      '2': z.coerce.number().min(0).max(10).default(0.25),
      '3': z.coerce.number().min(0).max(10).default(0.5),
      '4': z.coerce.number().min(0).max(10).default(1),
    })
    .optional()
    .nullable(),
  duration: z.coerce.number().int().min(1).max(300),
  shuffleQuestions: z.boolean().default(true),
  shuffleOptions: z.boolean().default(true),
  shuffleMode: z.enum(['FULL', 'PARTIAL_BY_SECTION', 'GROUP', 'FIXED_VARIANTS']).default('FULL'),
  questionSections: z.record(z.string(), z.string()).optional(),
  questionGroupMap: z.record(z.string(), z.number().int().nonnegative()).optional(),
  questionGroups: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        context: z.string().trim().max(4000).optional().nullable(),
      }),
    )
    .optional(),
  showResultMode: z.enum(['IMMEDIATE', 'AFTER_CLOSE', 'MANUAL']).default('IMMEDIATE'),
  showLeaderboard: z.boolean().default(true),
  maxAttempts: z.coerce.number().int().min(1).max(50).default(1),
  examMode: z.enum(['EXAM', 'PRACTICE', 'BOTH']).default('EXAM'),
  practiceConfig: z
    .object({
      allowRetryUntilCorrect: z.boolean().optional(),
      excludeWrongOptionAfterFail: z.boolean().optional(),
      showExplanationAfterCorrect: z.boolean().optional(),
      showAnswerAfterNFails: z.coerce.number().int().min(0).max(20).optional(),
      showHintAfterNFails: z.coerce.number().int().min(0).max(20).optional(),
      shuffleOnRetryRound: z.boolean().optional(),
    })
    .optional()
    .nullable(),
  aiTutorEnabled: z.boolean().optional(),
  gamificationEnabled: z.boolean().optional(),
  leaderboardPublic: z.boolean().optional(),
  isPublicLibrary: z.boolean().optional(),
  gradeLevel: z.string().trim().max(40).optional().nullable(),
  schoolYear: z.string().trim().max(40).optional().nullable(),
  textbookPublisher: z.string().trim().max(80).optional().nullable(),
  sourceAttribution: z.string().trim().max(200).optional().nullable(),
  openAt: z.string().optional().nullable(),
  closeAt: z.string().optional().nullable(),
  questionIds: z.array(z.coerce.number().int().positive()).optional(),
  autoCriteria: z
    .object({
      count: z.coerce.number().int().min(1).max(500),
      difficulty: z.enum(['ALL', 'EASY', 'MEDIUM', 'HARD']).optional(),
      chapter: z.string().optional(),
    })
    .optional(),
});

const updateExamSchema = createExamSchema.partial().extend({
  clearPassword: z.boolean().optional(),
});

function parseOptionalDate(value: string | null | undefined): Date | null | 'INVALID' {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'INVALID';
  return parsed;
}

async function verifySubmissionAccess(
  req: AuthRequest,
  sub: typeof submissions.$inferSelect,
): Promise<{ ok: true; isGuest: boolean } | { ok: false; status: number; error: string }> {
  const user = req.currentUser;
  if (user && sub.studentId === user.id) {
    return { ok: true, isGuest: false };
  }
  if (sub.guestSubmitterId) {
    const guestToken = req.get('x-guest-token')?.trim();
    if (!guestToken) {
      return { ok: false, status: 401, error: 'Thiếu mã xác thực phiên làm bài của thí sinh.' };
    }
    const [guest] = await db
      .select()
      .from(guestSubmitters)
      .where(eq(guestSubmitters.id, sub.guestSubmitterId))
      .limit(1);
    if (!guest || guest.guestToken !== guestToken) {
      return { ok: false, status: 403, error: 'Không có quyền truy cập bài làm này.' };
    }
    return { ok: true, isGuest: true };
  }
  if (!user) {
    return { ok: false, status: 401, error: 'Chưa đăng nhập. Vui lòng đăng nhập để tiếp tục.' };
  }
  return { ok: false, status: 403, error: 'Không có quyền thao tác trên bài làm này.' };
}

router.get('/exams', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;

    if (user.role === 'TEACHER' || user.role === 'ADMIN') {
      const rows = await db
        .select({
          id: exams.id,
          title: exams.title,
          description: exams.description,
          subjectId: exams.subjectId,
          subjectName: subjects.name,
          classId: exams.classId,
          className: classes.name,
          targetClassIds: exams.targetClassIds,
          organizationId: exams.organizationId,
          approvalStatus: exams.approvalStatus,
          approvalNote: exams.approvalNote,
          examCode: exams.examCode,
          accessMode: exams.accessMode,
          linkActive: exams.linkActive,
          examPasswordHash: exams.examPasswordHash,
          proctoringEnabled: exams.proctoringEnabled,
          proctoringConfig: exams.proctoringConfig,
          examFormat: exams.examFormat,
          essayMaxScore: exams.essayMaxScore,
          shuffleMode: exams.shuffleMode,
          isPublicLibrary: exams.isPublicLibrary,
          gradeLevel: exams.gradeLevel,
          schoolYear: exams.schoolYear,
          textbookPublisher: exams.textbookPublisher,
          sourceAttribution: exams.sourceAttribution,
          duration: exams.duration,
          totalQuestions: exams.totalQuestions,
          showResultMode: exams.showResultMode,
          resultsReleased: exams.resultsReleased,
          showLeaderboard: exams.showLeaderboard,
          maxAttempts: exams.maxAttempts,
          examMode: exams.examMode,
          practiceConfig: exams.practiceConfig,
          openAt: exams.openAt,
          closeAt: exams.closeAt,
          createdAt: exams.createdAt,
        })
        .from(exams)
        .innerJoin(subjects, eq(exams.subjectId, subjects.id))
        .leftJoin(classes, eq(exams.classId, classes.id))
        .where(user.role === 'ADMIN' ? undefined : eq(exams.teacherId, user.id))
        .orderBy(desc(exams.id));

      const examIds = rows.map((r) => r.id);
      const subCounts = examIds.length
        ? await db
            .select({
              examId: submissions.examId,
              count: sql<number>`count(*)::int`,
            })
            .from(submissions)
            .where(and(inArray(submissions.examId, examIds), eq(submissions.status, 'SUBMITTED')))
            .groupBy(submissions.examId)
        : [];
      const subCountMap = new Map(subCounts.map((s) => [s.examId, s.count]));

      const essayCounts = examIds.length
        ? await db
            .select({
              examId: essaySubmissions.examId,
              count: sql<number>`count(*)::int`,
            })
            .from(essaySubmissions)
            .where(inArray(essaySubmissions.examId, examIds))
            .groupBy(essaySubmissions.examId)
        : [];
      const essayCountMap = new Map(essayCounts.map((e) => [e.examId, e.count]));

      const practiceCounts = examIds.length
        ? await db
            .select({
              examId: practiceSessions.examId,
              count: sql<number>`count(*)::int`,
            })
            .from(practiceSessions)
            .where(inArray(practiceSessions.examId, examIds))
            .groupBy(practiceSessions.examId)
        : [];
      const practiceCountMap = new Map(practiceCounts.map((p) => [p.examId, p.count]));

      res.json({
        exams: rows.map((r) => {
          const { examPasswordHash, ...safeExam } = r;
          return {
            ...safeExam,
            hasPassword: Boolean(examPasswordHash),
            proctoringConfig: normalizeProctoringConfig(r.proctoringConfig),
            practiceConfig: normalizePracticeConfig(r.practiceConfig),
            availability: getExamAvailability(r),
            submissionCount:
              r.examFormat === 'ESSAY'
                ? essayCountMap.get(r.id) ?? 0
                : subCountMap.get(r.id) ?? 0,
            practiceSessionCount: practiceCountMap.get(r.id) ?? 0,
          };
        }),
      });
      return;
    }

    // Student view: public exams or exams assigned to joined classes (including multi-class targetClassIds)
    const joined = await db
      .select({ classId: classMembers.classId })
      .from(classMembers)
      .where(eq(classMembers.userId, user.id));
    const joinedSet = new Set(joined.map((j) => j.classId));

    const rows = await db
      .select({
        id: exams.id,
        title: exams.title,
        description: exams.description,
        subjectId: exams.subjectId,
        subjectName: subjects.name,
        classId: exams.classId,
        targetClassIds: exams.targetClassIds,
        approvalStatus: exams.approvalStatus,
        className: classes.name,
        teacherName: users.name,
        examCode: exams.examCode,
        examPasswordHash: exams.examPasswordHash,
        proctoringEnabled: exams.proctoringEnabled,
        proctoringConfig: exams.proctoringConfig,
        examFormat: exams.examFormat,
        essayMaxScore: exams.essayMaxScore,
        duration: exams.duration,
        totalQuestions: exams.totalQuestions,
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
      .where(eq(exams.approvalStatus, 'APPROVED'))
      .orderBy(desc(exams.id));

    const visibleRows = rows.filter((r) => {
      const targets = Array.isArray(r.targetClassIds) ? r.targetClassIds : [];
      if (!r.classId && targets.length === 0) return true;
      if (r.classId && joinedSet.has(r.classId)) return true;
      return targets.some((cid) => joinedSet.has(cid));
    });

    const mySubs = await db
      .select()
      .from(submissions)
      .where(eq(submissions.studentId, user.id))
      .orderBy(desc(submissions.id));

    const subsByExam = new Map<number, typeof mySubs>();
    for (const s of mySubs) {
      const list = subsByExam.get(s.examId) ?? [];
      list.push(s);
      subsByExam.set(s.examId, list);
    }

    const myEssays = await db
      .select()
      .from(essaySubmissions)
      .where(eq(essaySubmissions.studentId, user.id))
      .orderBy(desc(essaySubmissions.id));
    const essayByExam = new Map(myEssays.map((e) => [e.examId, e]));

    const myPracticeSessions = await db
      .select()
      .from(practiceSessions)
      .where(eq(practiceSessions.studentId, user.id))
      .orderBy(desc(practiceSessions.id));

    const practiceByExam = new Map<number, typeof myPracticeSessions>();
    for (const p of myPracticeSessions) {
      const list = practiceByExam.get(p.examId) ?? [];
      list.push(p);
      practiceByExam.set(p.examId, list);
    }

    res.json({
      exams: visibleRows.map((r) => {
        const { examPasswordHash, ...safeExam } = r;
        const examSubs = subsByExam.get(r.id) ?? [];
        const completed = examSubs.filter((s) => s.status === 'SUBMITTED');
        const inProgress = examSubs.find((s) => s.status === 'IN_PROGRESS');
        const essaySub = essayByExam.get(r.id);
        const bestScore =
          r.examFormat === 'ESSAY'
            ? essaySub?.teacherScore ?? null
            : completed.length
              ? Math.max(...completed.map((s) => s.score))
              : null;
        const pList = practiceByExam.get(r.id) ?? [];
        const inProgressPractice = pList.find((p) => p.status === 'IN_PROGRESS');
        const completedPracticeRounds = pList.filter((p) => p.status === 'COMPLETED').length;
        return {
          ...safeExam,
          hasPassword: Boolean(examPasswordHash),
          proctoringConfig: normalizeProctoringConfig(r.proctoringConfig),
          practiceConfig: normalizePracticeConfig(r.practiceConfig),
          availability: getExamAvailability(r),
          attemptsUsed: r.examFormat === 'ESSAY' ? (essaySub ? 1 : 0) : completed.length,
          inProgressSubmissionId: inProgress?.id ?? null,
          latestSubmissionId: completed[0]?.id ?? null,
          essaySubmissionId: essaySub?.id ?? null,
          essayStatus: essaySub?.status ?? null,
          bestScore,
          inProgressPracticeSessionId: inProgressPractice?.id ?? null,
          inProgressPracticeRound: inProgressPractice?.round ?? null,
          completedPracticeRounds,
        };
      }),
    });
  } catch (error) {
    console.error('Fetch exams error:', error);
    res.status(500).json({ error: 'Không thể tải danh sách đề thi.' });
  }
});

router.post('/exams', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const parsed = createExamSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu đề thi không hợp lệ.' });
      return;
    }

    const data = parsed.data;
    let selectedQuestionIds = data.questionIds ?? [];

    if (data.examFormat === 'QUIZ') {
      if (selectedQuestionIds.length === 0 && data.autoCriteria) {
        const filters = [eq(questions.subjectId, data.subjectId)];
        if (data.autoCriteria.difficulty && data.autoCriteria.difficulty !== 'ALL') {
          filters.push(eq(questions.difficulty, data.autoCriteria.difficulty));
        }
        if (data.autoCriteria.chapter?.trim()) {
          filters.push(eq(questions.chapter, data.autoCriteria.chapter.trim()));
        }
        const candidates = await db
          .select({ id: questions.id })
          .from(questions)
          .where(and(...filters));

        if (candidates.length === 0) {
          res.status(400).json({ error: 'Không có câu hỏi nào phù hợp tiêu chí lọc trong ngân hàng.' });
          return;
        }

        selectedQuestionIds = shuffleArray(candidates.map((c) => c.id)).slice(
          0,
          data.autoCriteria.count,
        );
      }

      if (selectedQuestionIds.length === 0) {
        res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 câu hỏi cho đề thi trắc nghiệm.' });
        return;
      }
    } else if (!data.essayPrompt?.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập đề bài cho bài thi tự luận.' });
      return;
    }

    const openAt = data.openAt ? new Date(data.openAt) : null;
    const closeAt = data.closeAt ? new Date(data.closeAt) : null;
    if (openAt && closeAt && openAt >= closeAt) {
      res.status(400).json({ error: 'Thời gian đóng đề phải sau thời gian mở đề.' });
      return;
    }

    const resolvedAccessMode =
      data.accessMode ?? (data.classId || (data.targetClassIds?.length ?? 0) > 0 ? 'CLASS_ONLY' : 'PUBLIC');
    if (resolvedAccessMode === 'CLASS_ONLY' && !data.classId && !(data.targetClassIds?.length)) {
      res.status(400).json({ error: 'Vui lòng chọn lớp học khi đặt quyền truy cập theo lớp.' });
      return;
    }

    const examCode = await generateUniqueExamCode();
    const scoringTable = normalizeTrueFalseScoringTable(data.trueFalseScoringTable ?? undefined);
    const examPasswordHash = data.examPassword ? hashPassword(data.examPassword) : null;
    const proctoringConfig = normalizeProctoringConfig(data.proctoringConfig ?? undefined);

    const created = await db.transaction(async (tx) => {
      const [examRow] = await tx
        .insert(exams)
        .values({
          title: data.title,
          description: data.description || null,
          subjectId: data.subjectId,
          teacherId: req.currentUser!.id,
          classId: data.classId ?? (data.targetClassIds?.[0] ?? null),
          targetClassIds: data.targetClassIds?.length ? data.targetClassIds : null,
          organizationId: data.organizationId ?? null,
          approvalStatus: data.submitForApproval ? 'PENDING_APPROVAL' : 'APPROVED',
          examCode,
          accessMode: resolvedAccessMode,
          linkActive: true,
          examPasswordHash,
          proctoringEnabled: Boolean(data.proctoringEnabled),
          proctoringConfig,
          examFormat: data.examFormat,
          essayPrompt: data.essayPrompt || null,
          essayAttachmentUrl: data.essayAttachmentUrl || null,
          essaySampleAnswer: data.essaySampleAnswer || null,
          essayRubric: data.essayRubric ?? null,
          essayMaxScore: data.essayMaxScore ?? 10,
          trueFalseScoringTable: scoringTable,
          duration: data.duration,
          totalQuestions: data.examFormat === 'ESSAY' ? 1 : selectedQuestionIds.length,
          shuffleQuestions: data.shuffleQuestions,
          shuffleOptions: data.shuffleOptions,
          shuffleMode: data.shuffleMode,
          showResultMode: data.showResultMode,
          showLeaderboard: data.showLeaderboard,
          maxAttempts: data.maxAttempts,
          examMode: data.examFormat === 'ESSAY' ? 'EXAM' : data.examMode,
          practiceConfig: normalizePracticeConfig(data.practiceConfig ?? undefined),
          aiTutorEnabled: data.aiTutorEnabled ?? (data.examMode === 'PRACTICE'),
          gamificationEnabled: data.gamificationEnabled ?? true,
          leaderboardPublic: data.leaderboardPublic ?? true,
          isPublicLibrary: Boolean(data.isPublicLibrary),
          gradeLevel: data.gradeLevel || null,
          schoolYear: data.schoolYear || null,
          textbookPublisher: data.textbookPublisher || null,
          sourceAttribution: data.sourceAttribution || null,
          openAt,
          closeAt,
        })
        .returning();

      const insertedGroupIds: number[] = [];
      if (data.questionGroups && data.questionGroups.length > 0) {
        const gRows = await tx
          .insert(questionGroups)
          .values(
            data.questionGroups.map((g, idx) => ({
              examId: examRow.id,
              title: g.title,
              context: g.context || null,
              order: idx,
            })),
          )
          .returning();
        gRows.forEach((gr) => insertedGroupIds.push(gr.id));
      }

      if (selectedQuestionIds.length > 0) {
        await tx.insert(examQuestions).values(
          selectedQuestionIds.map((qId, idx) => {
            const gIdx = data.questionGroupMap?.[String(qId)];
            const groupId =
              gIdx !== undefined && insertedGroupIds[gIdx] !== undefined
                ? insertedGroupIds[gIdx]
                : null;
            return {
              examId: examRow.id,
              questionId: qId,
              order: idx,
              points: 1,
              section: data.questionSections?.[String(qId)]?.trim() || null,
              groupId,
            };
          }),
        );
      }

      await tx.insert(activityLogs).values({
        userId: req.currentUser!.id,
        userEmail: req.currentUser!.email,
        action: 'CREATE_EXAM',
        detail: `Tạo đề ${data.examFormat === 'ESSAY' ? 'tự luận' : 'thi'} "${examRow.title}" (mã ${examCode})`,
      });

      const { examPasswordHash: _hidden, ...safeCreated } = examRow;
      return { ...safeCreated, hasPassword: Boolean(_hidden) };
    });

    res.status(201).json({ exam: created });
  } catch (error) {
    console.error('Create exam error:', error);
    res.status(500).json({ error: 'Không thể tạo đề thi.' });
  }
});

router.get('/exams/:id/edit', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }
    if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Bạn không có quyền chỉnh sửa đề thi này.' });
      return;
    }

    const [eqRows, grpRows, subCountRow, essayCountRow] = await Promise.all([
      db.select().from(examQuestions).where(eq(examQuestions.examId, id)),
      db.select().from(questionGroups).where(eq(questionGroups.examId, id)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(submissions)
        .where(and(eq(submissions.examId, id), eq(submissions.status, 'SUBMITTED'))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(essaySubmissions)
        .where(eq(essaySubmissions.examId, id)),
    ]);

    const sortedGroups = [...grpRows].sort((a, b) => a.order - b.order);
    const groupIdToIndex = new Map(sortedGroups.map((g, idx) => [g.id, idx]));

    const sortedEq = [...eqRows].sort((a, b) => a.order - b.order);
    const questionIds = sortedEq.map((row) => row.questionId);
    const questionSections: Record<string, string> = {};
    const questionGroupMap: Record<string, number> = {};

    for (const row of sortedEq) {
      if (row.section) {
        questionSections[String(row.questionId)] = row.section;
      }
      if (row.groupId !== null && groupIdToIndex.has(row.groupId)) {
        questionGroupMap[String(row.questionId)] = groupIdToIndex.get(row.groupId)!;
      }
    }

    const { examPasswordHash, ...safeExam } = exam;
    const submissionCount =
      exam.examFormat === 'ESSAY'
        ? essayCountRow[0]?.count ?? 0
        : subCountRow[0]?.count ?? 0;

    res.json({
      exam: {
        ...safeExam,
        hasPassword: Boolean(examPasswordHash),
        proctoringConfig: normalizeProctoringConfig(exam.proctoringConfig),
        practiceConfig: normalizePracticeConfig(exam.practiceConfig),
        trueFalseScoringTable: normalizeTrueFalseScoringTable(exam.trueFalseScoringTable),
        submissionCount,
      },
      questionIds,
      questionSections,
      questionGroups: sortedGroups.map((g) => ({
        title: g.title,
        context: g.context ?? '',
      })),
      questionGroupMap,
    });
  } catch (error) {
    console.error('Load exam for edit error:', error);
    res.status(500).json({ error: 'Không thể tải dữ liệu đề thi để chỉnh sửa.' });
  }
});

router.patch('/exams/:id', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }

    const [existing] = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }
    if (req.currentUser!.role !== 'ADMIN' && existing.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Bạn không có quyền chỉnh sửa đề thi này.' });
      return;
    }

    const parsed = updateExamSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu cập nhật không hợp lệ.' });
      return;
    }

    const data = parsed.data;
    const resolvedExamFormat = data.examFormat ?? existing.examFormat;
    const resolvedSubjectId = data.subjectId ?? existing.subjectId;

    if (data.subjectId !== undefined && data.subjectId !== existing.subjectId) {
      const [subjectRow] = await db
        .select({ id: subjects.id })
        .from(subjects)
        .where(eq(subjects.id, data.subjectId))
        .limit(1);
      if (!subjectRow) {
        res.status(400).json({ error: 'Môn học không tồn tại.' });
        return;
      }
    }

    const resolvedOpenAt =
      data.openAt === undefined ? existing.openAt : parseOptionalDate(data.openAt);
    const resolvedCloseAt =
      data.closeAt === undefined ? existing.closeAt : parseOptionalDate(data.closeAt);

    if (resolvedOpenAt === 'INVALID' || resolvedCloseAt === 'INVALID') {
      res.status(400).json({ error: 'Định dạng thời gian mở/đóng đề không hợp lệ.' });
      return;
    }
    if (resolvedOpenAt && resolvedCloseAt && resolvedOpenAt >= resolvedCloseAt) {
      res.status(400).json({ error: 'Thời gian đóng đề phải sau thời gian mở đề.' });
      return;
    }

    const resolvedTargetClassIds =
      data.targetClassIds === undefined
        ? existing.targetClassIds
        : data.targetClassIds && data.targetClassIds.length > 0
          ? Array.from(new Set(data.targetClassIds))
          : null;
    const resolvedClassId =
      data.classId === undefined
        ? existing.classId
        : data.classId ?? (resolvedTargetClassIds?.[0] ?? null);
    const resolvedAccessMode = data.accessMode ?? existing.accessMode;

    if (
      resolvedAccessMode === 'CLASS_ONLY' &&
      !resolvedClassId &&
      (!resolvedTargetClassIds || resolvedTargetClassIds.length === 0)
    ) {
      res.status(400).json({ error: 'Vui lòng chọn lớp học khi đặt quyền truy cập theo lớp.' });
      return;
    }

    const resolvedEssayPrompt =
      data.essayPrompt === undefined ? existing.essayPrompt : data.essayPrompt?.trim() || null;

    let shouldReplaceQuestions = false;
    let nextQuestionIds: number[] = [];

    if (resolvedExamFormat === 'QUIZ') {
      if (data.questionIds !== undefined) {
        shouldReplaceQuestions = true;
        const uniqueIds = Array.from(new Set(data.questionIds));
        if (uniqueIds.length === 0) {
          res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 câu hỏi cho đề thi trắc nghiệm.' });
          return;
        }
        const foundQuestions = await db
          .select({ id: questions.id })
          .from(questions)
          .where(inArray(questions.id, uniqueIds));
        const foundSet = new Set(foundQuestions.map((q) => q.id));
        const missing = uniqueIds.filter((qId) => !foundSet.has(qId));
        if (missing.length > 0) {
          res.status(400).json({ error: `Một số câu hỏi không còn tồn tại trong ngân hàng (#${missing.slice(0, 3).join(', #')}).` });
          return;
        }
        nextQuestionIds = uniqueIds;
      } else if (data.autoCriteria) {
        shouldReplaceQuestions = true;
        const filters = [eq(questions.subjectId, resolvedSubjectId)];
        if (data.autoCriteria.difficulty && data.autoCriteria.difficulty !== 'ALL') {
          filters.push(eq(questions.difficulty, data.autoCriteria.difficulty));
        }
        if (data.autoCriteria.chapter?.trim()) {
          filters.push(eq(questions.chapter, data.autoCriteria.chapter.trim()));
        }
        const candidates = await db
          .select({ id: questions.id })
          .from(questions)
          .where(and(...filters));

        if (candidates.length === 0) {
          res.status(400).json({ error: 'Không có câu hỏi nào phù hợp tiêu chí lọc trong ngân hàng.' });
          return;
        }

        nextQuestionIds = shuffleArray(candidates.map((c) => c.id)).slice(0, data.autoCriteria.count);
      } else if (existing.examFormat === 'ESSAY') {
        res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 câu hỏi khi chuyển từ Tự luận sang Trắc nghiệm.' });
        return;
      }
    } else if (!resolvedEssayPrompt) {
      res.status(400).json({ error: 'Vui lòng nhập đề bài cho bài thi tự luận.' });
      return;
    }

    let nextPasswordHash = existing.examPasswordHash;
    if (data.clearPassword === true) {
      nextPasswordHash = null;
    } else if (typeof data.examPassword === 'string' && data.examPassword.trim().length > 0) {
      nextPasswordHash = hashPassword(data.examPassword.trim());
    }

    const nextProctoringEnabled =
      resolvedExamFormat === 'QUIZ'
        ? data.proctoringEnabled ?? existing.proctoringEnabled
        : false;
    const nextProctoringConfig =
      data.proctoringConfig !== undefined
        ? normalizeProctoringConfig(data.proctoringConfig ?? undefined)
        : normalizeProctoringConfig(existing.proctoringConfig);
    const nextScoringTable =
      data.trueFalseScoringTable !== undefined
        ? normalizeTrueFalseScoringTable(data.trueFalseScoringTable ?? undefined)
        : normalizeTrueFalseScoringTable(existing.trueFalseScoringTable);
    const nextPracticeConfig =
      data.practiceConfig !== undefined
        ? normalizePracticeConfig(data.practiceConfig ?? undefined)
        : normalizePracticeConfig(existing.practiceConfig);
    const nextApprovalStatus =
      data.submitForApproval === true ? 'PENDING_APPROVAL' : existing.approvalStatus;

    const updated = await db.transaction(async (tx) => {
      if (resolvedExamFormat === 'QUIZ' && shouldReplaceQuestions) {
        await tx.delete(examQuestions).where(eq(examQuestions.examId, id));
        await tx.delete(questionGroups).where(eq(questionGroups.examId, id));

        const insertedGroupIds: number[] = [];
        if (data.questionGroups && data.questionGroups.length > 0) {
          const gRows = await tx
            .insert(questionGroups)
            .values(
              data.questionGroups.map((g, idx) => ({
                examId: id,
                title: g.title,
                context: g.context || null,
                order: idx,
              })),
            )
            .returning();
          gRows.forEach((gr) => insertedGroupIds.push(gr.id));
        }

        await tx.insert(examQuestions).values(
          nextQuestionIds.map((qId, idx) => {
            const gIdx = data.questionGroupMap?.[String(qId)];
            const groupId =
              gIdx !== undefined && insertedGroupIds[gIdx] !== undefined
                ? insertedGroupIds[gIdx]
                : null;
            return {
              examId: id,
              questionId: qId,
              order: idx,
              points: 1,
              section: data.questionSections?.[String(qId)]?.trim() || null,
              groupId,
            };
          }),
        );
      } else if (
        resolvedExamFormat === 'QUIZ' &&
        (data.questionGroups !== undefined ||
          data.questionSections !== undefined ||
          data.questionGroupMap !== undefined)
      ) {
        const currentEq = await tx.select().from(examQuestions).where(eq(examQuestions.examId, id));
        const sortedCurrentEq = [...currentEq].sort((a, b) => a.order - b.order);
        await tx.delete(examQuestions).where(eq(examQuestions.examId, id));
        await tx.delete(questionGroups).where(eq(questionGroups.examId, id));

        const insertedGroupIds: number[] = [];
        if (data.questionGroups && data.questionGroups.length > 0) {
          const gRows = await tx
            .insert(questionGroups)
            .values(
              data.questionGroups.map((g, idx) => ({
                examId: id,
                title: g.title,
                context: g.context || null,
                order: idx,
              })),
            )
            .returning();
          gRows.forEach((gr) => insertedGroupIds.push(gr.id));
        }

        if (sortedCurrentEq.length > 0) {
          await tx.insert(examQuestions).values(
            sortedCurrentEq.map((row, idx) => {
              const qId = row.questionId;
              const gIdx = data.questionGroupMap?.[String(qId)];
              const groupId =
                gIdx !== undefined && insertedGroupIds[gIdx] !== undefined
                  ? insertedGroupIds[gIdx]
                  : null;
              return {
                examId: id,
                questionId: qId,
                order: idx,
                points: row.points,
                section:
                  data.questionSections !== undefined
                    ? data.questionSections[String(qId)]?.trim() || null
                    : row.section,
                groupId: data.questionGroups !== undefined ? groupId : row.groupId,
              };
            }),
          );
        }
      }

      const [examRow] = await tx
        .update(exams)
        .set({
          title: data.title ?? existing.title,
          description:
            data.description === undefined ? existing.description : data.description || null,
          subjectId: resolvedSubjectId,
          classId: resolvedClassId,
          targetClassIds: resolvedTargetClassIds,
          organizationId:
            data.organizationId === undefined ? existing.organizationId : data.organizationId ?? null,
          approvalStatus: nextApprovalStatus,
          accessMode: resolvedAccessMode,
          examPasswordHash: nextPasswordHash,
          proctoringEnabled: nextProctoringEnabled,
          proctoringConfig: nextProctoringConfig,
          examFormat: resolvedExamFormat,
          essayPrompt: resolvedExamFormat === 'ESSAY' ? resolvedEssayPrompt : null,
          essayAttachmentUrl:
            resolvedExamFormat === 'ESSAY'
              ? data.essayAttachmentUrl === undefined
                ? existing.essayAttachmentUrl
                : data.essayAttachmentUrl || null
              : null,
          essaySampleAnswer:
            resolvedExamFormat === 'ESSAY'
              ? data.essaySampleAnswer === undefined
                ? existing.essaySampleAnswer
                : data.essaySampleAnswer || null
              : null,
          essayRubric:
            resolvedExamFormat === 'ESSAY'
              ? data.essayRubric === undefined
                ? existing.essayRubric
                : data.essayRubric ?? null
              : null,
          essayMaxScore:
            resolvedExamFormat === 'ESSAY'
              ? data.essayMaxScore ?? existing.essayMaxScore
              : existing.essayMaxScore,
          trueFalseScoringTable: nextScoringTable,
          duration: data.duration ?? existing.duration,
          totalQuestions:
            resolvedExamFormat === 'ESSAY'
              ? 1
              : shouldReplaceQuestions
                ? nextQuestionIds.length
                : existing.totalQuestions,
          shuffleQuestions: data.shuffleQuestions ?? existing.shuffleQuestions,
          shuffleOptions: data.shuffleOptions ?? existing.shuffleOptions,
          shuffleMode: data.shuffleMode ?? existing.shuffleMode,
          showResultMode: data.showResultMode ?? existing.showResultMode,
          showLeaderboard: data.showLeaderboard ?? existing.showLeaderboard,
          maxAttempts: data.maxAttempts ?? existing.maxAttempts,
          examMode: resolvedExamFormat === 'ESSAY' ? 'EXAM' : data.examMode ?? existing.examMode,
          practiceConfig: nextPracticeConfig,
          aiTutorEnabled: data.aiTutorEnabled ?? existing.aiTutorEnabled,
          gamificationEnabled: data.gamificationEnabled ?? existing.gamificationEnabled,
          leaderboardPublic: data.leaderboardPublic ?? existing.leaderboardPublic,
          isPublicLibrary: data.isPublicLibrary ?? existing.isPublicLibrary,
          gradeLevel:
            data.gradeLevel === undefined ? existing.gradeLevel : data.gradeLevel || null,
          schoolYear:
            data.schoolYear === undefined ? existing.schoolYear : data.schoolYear || null,
          textbookPublisher:
            data.textbookPublisher === undefined
              ? existing.textbookPublisher
              : data.textbookPublisher || null,
          sourceAttribution:
            data.sourceAttribution === undefined
              ? existing.sourceAttribution
              : data.sourceAttribution || null,
          openAt: resolvedOpenAt,
          closeAt: resolvedCloseAt,
        })
        .where(eq(exams.id, id))
        .returning();

      await tx.insert(activityLogs).values({
        userId: req.currentUser!.id,
        userEmail: req.currentUser!.email,
        action: 'UPDATE_EXAM',
        detail: `Cập nhật đề ${resolvedExamFormat === 'ESSAY' ? 'tự luận' : 'thi'} "${examRow.title}" (ID #${examRow.id})`,
      });

      const { examPasswordHash: _hidden, ...safeUpdated } = examRow;
      return { ...safeUpdated, hasPassword: Boolean(_hidden) };
    });

    res.json({ exam: updated });
  } catch (error) {
    console.error('Update exam error:', error);
    res.status(500).json({ error: 'Không thể cập nhật đề thi.' });
  }
});

router.delete('/exams/:id', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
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
      res.status(403).json({ error: 'Bạn không có quyền xóa đề thi này.' });
      return;
    }
    await db.delete(exams).where(eq(exams.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete exam error:', error);
    res.status(500).json({ error: 'Không thể xóa đề thi.' });
  }
});

router.patch('/exams/:id/release', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params['id']);
    const [exam] = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }
    if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Không có quyền thao tác.' });
      return;
    }

    const released = Boolean(req.body?.resultsReleased);
    const [updated] = await db
      .update(exams)
      .set({ resultsReleased: released })
      .where(eq(exams.id, id))
      .returning();

    res.json({ exam: updated });
  } catch (error) {
    console.error('Release results error:', error);
    res.status(500).json({ error: 'Không thể cập nhật trạng thái công bố đáp án.' });
  }
});

router.get('/exams/:id', requireAuth, async (req: AuthRequest, res) => {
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
        subjectId: exams.subjectId,
        subjectName: subjects.name,
        teacherId: exams.teacherId,
        teacherName: users.name,
        classId: exams.classId,
        targetClassIds: exams.targetClassIds,
        className: classes.name,
        examCode: exams.examCode,
        accessMode: exams.accessMode,
        examPasswordHash: exams.examPasswordHash,
        proctoringEnabled: exams.proctoringEnabled,
        proctoringConfig: exams.proctoringConfig,
        examFormat: exams.examFormat,
        essayPrompt: exams.essayPrompt,
        essayAttachmentUrl: exams.essayAttachmentUrl,
        essayRubric: exams.essayRubric,
        essayMaxScore: exams.essayMaxScore,
        shuffleMode: exams.shuffleMode,
        trueFalseScoringTable: exams.trueFalseScoringTable,
        duration: exams.duration,
        totalQuestions: exams.totalQuestions,
        shuffleQuestions: exams.shuffleQuestions,
        shuffleOptions: exams.shuffleOptions,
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
      .where(eq(exams.id, id))
      .limit(1);

    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }

    const user = req.currentUser!;
    const requiredClasses = [
      ...(exam.classId ? [exam.classId] : []),
      ...(Array.isArray(exam.targetClassIds) ? exam.targetClassIds : []),
    ];
    if (user.role === 'STUDENT' && requiredClasses.length > 0) {
      const member = await db
        .select()
        .from(classMembers)
        .where(and(inArray(classMembers.classId, requiredClasses), eq(classMembers.userId, user.id)))
        .limit(1);
      if (member.length === 0) {
        res.status(403).json({ error: 'Bạn chưa tham gia lớp học được giao đề thi này.' });
        return;
      }
    }

    const mySubmissions = await db
      .select()
      .from(submissions)
      .where(and(eq(submissions.examId, id), eq(submissions.studentId, user.id)))
      .orderBy(desc(submissions.id));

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
        .where(and(eq(submissions.examId, id), eq(submissions.status, 'SUBMITTED')))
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

    const myPracticeSessions = await db
      .select()
      .from(practiceSessions)
      .where(and(eq(practiceSessions.examId, id), eq(practiceSessions.studentId, user.id)))
      .orderBy(desc(practiceSessions.id));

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
        availability: getExamAvailability(exam),
      },
      mySubmissions,
      myPractice: {
        inProgressSessionId: inProgressPractice?.id ?? null,
        inProgressRound: inProgressPractice?.round ?? null,
        completedRoundsCount: completedPracticeRounds,
        latestSessionId: myPracticeSessions[0]?.id ?? null,
      },
      leaderboard,
    });
  } catch (error) {
    console.error('Get exam detail error:', error);
    res.status(500).json({ error: 'Không thể tải thông tin đề thi.' });
  }
});

router.post('/exams/:id/start', requireAuth, async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    if (!Number.isFinite(examId)) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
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

    const user = req.currentUser!;
    const requiredClasses = [
      ...(exam.classId ? [exam.classId] : []),
      ...(Array.isArray(exam.targetClassIds) ? exam.targetClassIds : []),
    ];
    if (user.role === 'STUDENT' && requiredClasses.length > 0) {
      const member = await db
        .select()
        .from(classMembers)
        .where(and(inArray(classMembers.classId, requiredClasses), eq(classMembers.userId, user.id)))
        .limit(1);
      if (member.length === 0) {
        res.status(403).json({ error: 'Bạn chưa tham gia lớp học của đề thi này.' });
        return;
      }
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

    const existingSubs = await db
      .select()
      .from(submissions)
      .where(and(eq(submissions.examId, examId), eq(submissions.studentId, user.id)))
      .orderBy(desc(submissions.id));

    let activeSub = existingSubs.find((s) => s.status === 'IN_PROGRESS');
    const completedCount = existingSubs.filter((s) => s.status === 'SUBMITTED').length;

    if (!activeSub && completedCount >= exam.maxAttempts) {
      res.status(403).json({ error: `Bạn đã hết số lượt làm bài (${exam.maxAttempts} lượt).` });
      return;
    }

    // Verify exam password if configured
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
      .where(eq(examQuestions.examId, examId))
      .orderBy(examQuestions.order, examQuestions.id);

    const qIds = eqRows.map((q) => q.questionId);
    const { optsByQ, stmtsByQ, pairsByQ, hotspotsByQ } = await loadQuestionRelations(qIds);
    const groupRows = await db
      .select()
      .from(questionGroups)
      .where(eq(questionGroups.examId, examId))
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
          metadata: { reason: 'Phát hiện phiên truy cập từ thiết bị hoặc tab trình duyệt khác.' },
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
          .where(eq(examVariants.examId, examId))
          .orderBy(examVariants.id);
        if (variants.length > 0) {
          const pickedVariant = variants[(completedCount + user.id) % variants.length];
          assignedVariantCode = pickedVariant.code;
          orderedIds = pickedVariant.questionOrder.map((e) => e.questionId);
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
          examId,
          studentId: user.id,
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
      questions: orderedQuestions,
    });
  } catch (error) {
    console.error('Start exam error:', error);
    res.status(500).json({ error: 'Không thể khởi tạo phiên làm bài.' });
  }
});

router.patch('/submissions/:id/autosave', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const subId = Number(req.params['id']);
    if (!Number.isFinite(subId)) {
      res.status(400).json({ error: 'ID bài làm không hợp lệ.' });
      return;
    }

    const [sub] = await db.select().from(submissions).where(eq(submissions.id, subId)).limit(1);
    if (!sub) {
      res.status(404).json({ error: 'Không tìm thấy bài làm.' });
      return;
    }

    const access = await verifySubmissionAccess(req, sub);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    if (sub.status !== 'IN_PROGRESS') {
      res.status(409).json({ error: 'Bài thi đã được nộp trước đó.' });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, sub.examId)).limit(1);
    const pConfig = normalizeProctoringConfig(exam?.proctoringConfig);
    const reqDeviceToken = req.get('x-device-token')?.trim();
    if (
      exam?.proctoringEnabled &&
      pConfig.singleDeviceLock &&
      sub.activeDeviceToken &&
      reqDeviceToken &&
      sub.activeDeviceToken !== reqDeviceToken
    ) {
      await db.insert(proctoringEvents).values({
        submissionId: sub.id,
        type: 'MULTIPLE_DEVICE',
        metadata: { reason: 'Phiên làm bài bị ghi đè từ thiết bị khác khi đồng bộ.' },
      });
      res.status(409).json({
        error: 'Phiên làm bài đang hoạt động trên một thiết bị khác.',
        code: 'MULTIPLE_DEVICE_CONFLICT',
      });
      return;
    }

    const answers =
      req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : sub.answers;
    const flagged = Array.isArray(req.body?.flagged) ? req.body.flagged.map(Number) : sub.flagged;
    const tabSwitchCount =
      typeof req.body?.tabSwitchCount === 'number' && req.body.tabSwitchCount >= sub.tabSwitchCount
        ? Math.floor(req.body.tabSwitchCount)
        : sub.tabSwitchCount;

    const [updated] = await db
      .update(submissions)
      .set({ answers, flagged, tabSwitchCount })
      .where(eq(submissions.id, subId))
      .returning();

    res.json({ submission: updated });
  } catch (error) {
    console.error('Autosave error:', error);
    res.status(500).json({ error: 'Lỗi lưu nháp bài làm.' });
  }
});

router.post('/submissions/:id/submit', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const subId = Number(req.params['id']);
    if (!Number.isFinite(subId)) {
      res.status(400).json({ error: 'ID bài làm không hợp lệ.' });
      return;
    }

    const [sub] = await db.select().from(submissions).where(eq(submissions.id, subId)).limit(1);
    if (!sub) {
      res.status(404).json({ error: 'Không tìm thấy bài làm.' });
      return;
    }

    const access = await verifySubmissionAccess(req, sub);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    if (sub.status === 'SUBMITTED') {
      res.json({ submission: sub });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, sub.examId)).limit(1);

    const answers: Record<string, string[]> =
      req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : sub.answers;
    const flagged = Array.isArray(req.body?.flagged) ? req.body.flagged.map(Number) : sub.flagged;
    const tabSwitchCount =
      typeof req.body?.tabSwitchCount === 'number' && req.body.tabSwitchCount >= sub.tabSwitchCount
        ? Math.floor(req.body.tabSwitchCount)
        : sub.tabSwitchCount;

    const eqRows = await db
      .select({
        questionId: examQuestions.questionId,
        points: examQuestions.points,
        type: questions.type,
        correctAnswer: questions.correctAnswer,
        answerFormat: questions.answerFormat,
        decimalPlaces: questions.decimalPlaces,
        tolerance: questions.tolerance,
        unit: questions.unit,
      })
      .from(examQuestions)
      .innerJoin(questions, eq(examQuestions.questionId, questions.id))
      .where(eq(examQuestions.examId, sub.examId));

    const qIds = eqRows.map((q) => q.questionId);
    const { optsByQ, stmtsByQ, pairsByQ, hotspotsByQ } = await loadQuestionRelations(qIds);

    const gradeable = eqRows.map((q) => ({
      id: q.questionId,
      type: q.type as QuestionType,
      points: q.points,
      options: (optsByQ.get(q.questionId) ?? []).map((o) => ({
        id: o.id,
        content: o.content,
        isCorrect: o.isCorrect,
      })),
      statements: (stmtsByQ.get(q.questionId) ?? []).map((s) => ({
        id: s.id,
        label: s.label,
        content: s.content,
        isCorrectTrue: s.isCorrectTrue,
        explanation: s.explanation,
      })),
      matchingPairs: (pairsByQ.get(q.questionId) ?? []).map((p) => ({
        id: p.id,
        leftItem: p.leftItem,
        rightItem: p.rightItem,
      })),
      hotspots: (hotspotsByQ.get(q.questionId) ?? []).map((h) => ({
        id: h.id,
        x: h.x,
        y: h.y,
        label: h.label,
      })),
      correctAnswer: q.correctAnswer,
      answerFormat: q.answerFormat,
      decimalPlaces: q.decimalPlaces,
      tolerance: q.tolerance,
      unit: q.unit,
    }));

    const graded = gradeSubmission(gradeable, answers, {
      trueFalseScoringTable: exam?.trueFalseScoringTable,
    });
    const now = new Date();

    const [updated] = await db
      .update(submissions)
      .set({
        answers,
        flagged,
        tabSwitchCount,
        score: graded.score,
        maxScore: graded.maxScore,
        correctCount: graded.correctCount,
        totalCount: graded.totalCount,
        submittedAt: now,
        status: 'SUBMITTED',
      })
      .where(eq(submissions.id, subId))
      .returning();

    await db.insert(activityLogs).values({
      userId: req.currentUser?.id ?? null,
      userEmail: req.currentUser?.email ?? `guest#${sub.guestSubmitterId ?? sub.id}`,
      action: 'SUBMIT_EXAM',
      detail: `Nộp bài thi #${sub.examId} đạt ${graded.score}/10 điểm`,
    });

    res.json({ submission: updated });
  } catch (error) {
    console.error('Submit exam error:', error);
    res.status(500).json({ error: 'Không thể nộp bài thi.' });
  }
});

router.get('/submissions/history', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: submissions.id,
        examId: submissions.examId,
        examTitle: exams.title,
        subjectName: subjects.name,
        score: submissions.score,
        maxScore: submissions.maxScore,
        correctCount: submissions.correctCount,
        totalCount: submissions.totalCount,
        startedAt: submissions.startedAt,
        submittedAt: submissions.submittedAt,
        tabSwitchCount: submissions.tabSwitchCount,
        status: submissions.status,
      })
      .from(submissions)
      .innerJoin(exams, eq(submissions.examId, exams.id))
      .innerJoin(subjects, eq(exams.subjectId, subjects.id))
      .where(eq(submissions.studentId, req.currentUser!.id))
      .orderBy(desc(submissions.id));

    res.json({ submissions: rows });
  } catch (error) {
    console.error('History error:', error);
    res.status(500).json({ error: 'Không thể tải lịch sử làm bài.' });
  }
});

router.get('/submissions/:id/result', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const subId = Number(req.params['id']);
    if (!Number.isFinite(subId)) {
      res.status(400).json({ error: 'ID kết quả không hợp lệ.' });
      return;
    }

    const [sub] = await db.select().from(submissions).where(eq(submissions.id, subId)).limit(1);
    if (!sub) {
      res.status(404).json({ error: 'Không tìm thấy bài làm.' });
      return;
    }

    const [exam] = await db
      .select({
        id: exams.id,
        examCode: exams.examCode,
        title: exams.title,
        subjectName: subjects.name,
        teacherId: exams.teacherId,
        duration: exams.duration,
        showResultMode: exams.showResultMode,
        resultsReleased: exams.resultsReleased,
        trueFalseScoringTable: exams.trueFalseScoringTable,
        maxAttempts: exams.maxAttempts,
        closeAt: exams.closeAt,
        openAt: exams.openAt,
      })
      .from(exams)
      .innerJoin(subjects, eq(exams.subjectId, subjects.id))
      .where(eq(exams.id, sub.examId))
      .limit(1);

    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }

    const user = req.currentUser;
    const isOwnerTeacherOrAdmin = Boolean(
      user && (user.role === 'ADMIN' || (user.role === 'TEACHER' && exam.teacherId === user.id)),
    );

    if (!isOwnerTeacherOrAdmin) {
      const access = await verifySubmissionAccess(req, sub);
      if (!access.ok) {
        res.status(access.status).json({ error: access.error });
        return;
      }
    }

    let studentInfo: { id: number; name: string; email: string; className?: string | null } | null = null;
    if (sub.studentId) {
      const [u] = await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(eq(users.id, sub.studentId))
        .limit(1);
      studentInfo = u ?? null;
    } else if (sub.guestSubmitterId) {
      const [g] = await db
        .select()
        .from(guestSubmitters)
        .where(eq(guestSubmitters.id, sub.guestSubmitterId))
        .limit(1);
      if (g) {
        studentInfo = {
          id: g.id,
          name: g.name,
          email: g.className ? `Thí sinh tự do · ${g.className}` : 'Thí sinh tự do',
          className: g.className,
        };
      }
    }

    const reveal = isOwnerTeacherOrAdmin || canRevealAnswers(exam);

    const eqRows = await db
      .select({
        questionId: examQuestions.questionId,
        points: examQuestions.points,
        content: questions.content,
        imageUrl: questions.imageUrl,
        baseImageUrl: questions.baseImageUrl,
        type: questions.type,
        difficulty: questions.difficulty,
        chapter: questions.chapter,
        explanation: questions.explanation,
        correctAnswer: questions.correctAnswer,
        answerFormat: questions.answerFormat,
        decimalPlaces: questions.decimalPlaces,
        tolerance: questions.tolerance,
        unit: questions.unit,
      })
      .from(examQuestions)
      .innerJoin(questions, eq(examQuestions.questionId, questions.id))
      .where(eq(examQuestions.examId, exam.id))
      .orderBy(examQuestions.order, examQuestions.id);

    const qIds = eqRows.map((q) => q.questionId);
    const { optsByQ, stmtsByQ, pairsByQ, hotspotsByQ } = await loadQuestionRelations(qIds);

    const orderList = sub.questionOrder.length ? sub.questionOrder : qIds;
    const qMap = new Map(eqRows.map((q) => [q.questionId, q]));

    const myCompletedAttempts = sub.studentId
      ? await db
          .select({ id: submissions.id })
          .from(submissions)
          .where(
            and(
              eq(submissions.examId, exam.id),
              eq(submissions.studentId, sub.studentId),
              eq(submissions.status, 'SUBMITTED'),
            ),
          )
      : [];

    const reviewQuestions = reveal
      ? orderList
          .map((qId) => qMap.get(qId))
          .filter((q): q is NonNullable<typeof q> => Boolean(q))
          .map((q) => {
            const qOpts = optsByQ.get(q.questionId) ?? [];
            const qStmts = stmtsByQ.get(q.questionId) ?? [];
            const qPairs = pairsByQ.get(q.questionId) ?? [];
            const qSpots = hotspotsByQ.get(q.questionId) ?? [];
            const grade = gradeSubmission(
              [
                {
                  id: q.questionId,
                  type: q.type as QuestionType,
                  points: q.points,
                  options: qOpts.map((o) => ({
                    id: o.id,
                    content: o.content,
                    isCorrect: o.isCorrect,
                  })),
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
                  correctAnswer: q.correctAnswer,
                  answerFormat: q.answerFormat,
                  decimalPlaces: q.decimalPlaces,
                  tolerance: q.tolerance,
                  unit: q.unit,
                },
              ],
              sub.answers,
              { trueFalseScoringTable: exam.trueFalseScoringTable },
            );
            const detail = grade.details[0];
            return {
              id: q.questionId,
              content: q.content,
              imageUrl: q.imageUrl,
              baseImageUrl: q.baseImageUrl,
              type: q.type,
              difficulty: q.difficulty,
              chapter: q.chapter,
              explanation: q.explanation,
              options: qOpts,
              statements: q.type === 'TRUE_FALSE_GROUP' ? qStmts : undefined,
              matchingPairs: q.type === 'MATCHING' ? qPairs : undefined,
              hotspots: q.type === 'IMAGE_HOTSPOT' ? qSpots : undefined,
              correctAnswer: q.type === 'SHORT_ANSWER_NUMBER' ? q.correctAnswer : undefined,
              answerFormat: q.type === 'SHORT_ANSWER_NUMBER' ? q.answerFormat : undefined,
              decimalPlaces: q.type === 'SHORT_ANSWER_NUMBER' ? q.decimalPlaces : undefined,
              tolerance: q.type === 'SHORT_ANSWER_NUMBER' ? q.tolerance : undefined,
              unit: q.type === 'SHORT_ANSWER_NUMBER' ? q.unit : undefined,
              selectedValues: sub.answers[String(q.questionId)] ?? [],
              isCorrect: detail?.isCorrect ?? false,
              earnedPoints: detail?.earnedPoints ?? 0,
              maxPoints: detail?.maxPoints ?? q.points,
              trueFalseCorrectCount: detail?.trueFalseCorrectCount,
              trueFalseTotalCount: detail?.trueFalseTotalCount,
            };
          })
      : [];

    res.json({
      exam: {
        ...exam,
        availability: getExamAvailability(exam),
      },
      student: studentInfo,
      isGuestSubmission: Boolean(sub.guestSubmitterId),
      submission: sub,
      revealAnswers: reveal,
      attemptsUsed: myCompletedAttempts.length,
      canRetry:
        Boolean(user && sub.studentId === user.id) &&
        myCompletedAttempts.length < exam.maxAttempts &&
        getExamAvailability(exam) === 'OPEN',
      questions: reviewQuestions,
    });
  } catch (error) {
    console.error('Get submission result error:', error);
    res.status(500).json({ error: 'Không thể tải kết quả bài thi.' });
  }
});

router.get('/exams/:id/report', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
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
        subjectName: subjects.name,
        className: classes.name,
        teacherId: exams.teacherId,
        examCode: exams.examCode,
        proctoringEnabled: exams.proctoringEnabled,
        examFormat: exams.examFormat,
        trueFalseScoringTable: exams.trueFalseScoringTable,
        duration: exams.duration,
        totalQuestions: exams.totalQuestions,
        showResultMode: exams.showResultMode,
        resultsReleased: exams.resultsReleased,
        examMode: exams.examMode,
        openAt: exams.openAt,
        closeAt: exams.closeAt,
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
      res.status(403).json({ error: 'Bạn không có quyền xem báo cáo đề thi này.' });
      return;
    }

    const subRows = await db
      .select({
        id: submissions.id,
        studentId: submissions.studentId,
        guestSubmitterId: submissions.guestSubmitterId,
        userName: users.name,
        userEmail: users.email,
        guestName: guestSubmitters.name,
        guestClass: guestSubmitters.className,
        answers: submissions.answers,
        score: submissions.score,
        correctCount: submissions.correctCount,
        totalCount: submissions.totalCount,
        startedAt: submissions.startedAt,
        submittedAt: submissions.submittedAt,
        tabSwitchCount: submissions.tabSwitchCount,
        variantCode: submissions.variantCode,
      })
      .from(submissions)
      .leftJoin(users, eq(submissions.studentId, users.id))
      .leftJoin(guestSubmitters, eq(submissions.guestSubmitterId, guestSubmitters.id))
      .where(and(eq(submissions.examId, examId), eq(submissions.status, 'SUBMITTED')))
      .orderBy(desc(submissions.score), submissions.submittedAt);

    const eqRows = await db
      .select({
        questionId: examQuestions.questionId,
        points: examQuestions.points,
        content: questions.content,
        type: questions.type,
        chapter: questions.chapter,
        correctAnswer: questions.correctAnswer,
        answerFormat: questions.answerFormat,
        decimalPlaces: questions.decimalPlaces,
        tolerance: questions.tolerance,
      })
      .from(examQuestions)
      .innerJoin(questions, eq(examQuestions.questionId, questions.id))
      .where(eq(examQuestions.examId, examId))
      .orderBy(examQuestions.order, examQuestions.id);

    const qIds = eqRows.map((q) => q.questionId);
    const { optsByQ, stmtsByQ, pairsByQ, hotspotsByQ } = await loadQuestionRelations(qIds);

    const scores = subRows.map((s) => s.score);
    const averageScore = scores.length
      ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100
      : 0;
    const highestScore = scores.length ? Math.max(...scores) : 0;
    const lowestScore = scores.length ? Math.min(...scores) : 0;

    const questionStats = eqRows.map((q) => {
      const qOpts = optsByQ.get(q.questionId) ?? [];
      const qStmts = stmtsByQ.get(q.questionId) ?? [];
      const qPairs = pairsByQ.get(q.questionId) ?? [];
      const qSpots = hotspotsByQ.get(q.questionId) ?? [];
      let wrongCount = 0;
      for (const sub of subRows) {
        const resGrade = gradeSubmission(
          [
            {
              id: q.questionId,
              type: q.type as QuestionType,
              points: q.points,
              options: qOpts.map((o) => ({
                id: o.id,
                content: o.content,
                isCorrect: o.isCorrect,
              })),
              statements: qStmts.map((s) => ({
                id: s.id,
                label: s.label,
                content: s.content,
                isCorrectTrue: s.isCorrectTrue,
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
              correctAnswer: q.correctAnswer,
              answerFormat: q.answerFormat,
              decimalPlaces: q.decimalPlaces,
              tolerance: q.tolerance,
            },
          ],
          sub.answers,
          { trueFalseScoringTable: exam.trueFalseScoringTable },
        );
        if (!resGrade.details[0]?.isCorrect) {
          wrongCount += 1;
        }
      }
      const wrongRate = subRows.length > 0 ? Math.round((wrongCount / subRows.length) * 100) : 0;
      return {
        questionId: q.questionId,
        content: q.content,
        chapter: q.chapter,
        wrongCount,
        totalAttempts: subRows.length,
        wrongRate,
      };
    });

    questionStats.sort((a, b) => b.wrongRate - a.wrongRate);

    res.json({
      exam,
      summary: {
        totalSubmissions: subRows.length,
        averageScore,
        highestScore,
        lowestScore,
      },
      scoreDistribution: buildScoreDistribution(scores),
      mostMissedQuestions: questionStats.slice(0, 8),
      studentResults: subRows.map((s) => ({
        submissionId: s.id,
        studentId: s.studentId,
        studentName: s.userName || s.guestName || 'Thí sinh tự do',
        studentEmail:
          s.userEmail || (s.guestClass ? `Khách · ${s.guestClass}` : 'Khách tự do'),
        score: s.score,
        correctCount: s.correctCount,
        totalCount: s.totalCount,
        durationSeconds: s.submittedAt
          ? Math.max(1, Math.round((s.submittedAt.getTime() - s.startedAt.getTime()) / 1000))
          : 0,
        tabSwitchCount: s.tabSwitchCount,
        variantCode: s.variantCode,
        submittedAt: s.submittedAt,
      })),
    });
  } catch (error) {
    console.error('Exam report error:', error);
    res.status(500).json({ error: 'Không thể tạo báo cáo đề thi.' });
  }
});

export default router;
