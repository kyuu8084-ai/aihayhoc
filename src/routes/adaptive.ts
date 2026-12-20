import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  adaptivePracticeSessions,
  classes,
  classMembers,
  examQuestions,
  exams,
  questionSkills,
  questions,
  skillTags,
  studentBadges,
  studentGamification,
  studentMastery,
  subjects,
  users,
} from '../db/schema.ts';
import { awardPracticeGamification, updateStudentMasteryForQuestion } from '../lib/adaptive.ts';
import { loadQuestionRelations, sanitizeMatchingAndHotspotForAttempt } from '../lib/question-loader.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import {
  checkSingleQuestionAttempt,
  DEFAULT_TRUE_FALSE_SCORING_TABLE,
  shuffleArray,
  type QuestionType,
} from '../utils/examLogic.ts';

const router = Router();

// ---------------- Skill Tags (Module M) ----------------
router.get('/skill-tags', requireAuth, async (req: AuthRequest, res) => {
  try {
    const subjectId = req.query['subjectId'] ? Number(req.query['subjectId']) : null;
    const rows = await db
      .select({
        id: skillTags.id,
        name: skillTags.name,
        subjectId: skillTags.subjectId,
        subjectName: subjects.name,
        description: skillTags.description,
      })
      .from(skillTags)
      .innerJoin(subjects, eq(skillTags.subjectId, subjects.id))
      .where(subjectId && Number.isFinite(subjectId) ? eq(skillTags.subjectId, subjectId) : undefined)
      .orderBy(skillTags.subjectId, skillTags.name);

    res.json({ skillTags: rows });
  } catch (error) {
    console.error('Fetch skill tags error:', error);
    res.status(500).json({ error: 'Không thể tải danh sách đơn vị kiến thức.' });
  }
});

router.post('/skill-tags', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().trim().min(2, 'Tên đơn vị kiến thức tối thiểu 2 ký tự').max(120),
      subjectId: z.coerce.number().int().positive(),
      description: z.string().trim().max(400).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' });
      return;
    }

    const [created] = await db
      .insert(skillTags)
      .values({
        name: parsed.data.name,
        subjectId: parsed.data.subjectId,
        description: parsed.data.description || null,
      })
      .onConflictDoNothing()
      .returning();

    if (!created) {
      res.status(409).json({ error: 'Đơn vị kiến thức này đã tồn tại trong môn học.' });
      return;
    }
    res.status(201).json({ skillTag: created });
  } catch (error) {
    console.error('Create skill tag error:', error);
    res.status(500).json({ error: 'Không thể tạo đơn vị kiến thức.' });
  }
});

router.put('/questions/:id/skills', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const questionId = Number(req.params['id']);
    if (!Number.isInteger(questionId) || questionId <= 0) {
      res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
      return;
    }
    const schema = z.object({
      skillTagIds: z.array(z.coerce.number().int().positive()).max(10),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Danh sách đơn vị kiến thức không hợp lệ.' });
      return;
    }

    const [q] = await db.select({ id: questions.id, createdBy: questions.createdBy }).from(questions).where(eq(questions.id, questionId)).limit(1);
    if (!q) {
      res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
      return;
    }
    if (req.currentUser!.role !== 'ADMIN' && q.createdBy !== req.currentUser!.id) {
      res.status(403).json({ error: 'Không có quyền gắn nhãn câu hỏi này.' });
      return;
    }

    const uniqueIds = Array.from(new Set(parsed.data.skillTagIds));
    await db.transaction(async (tx) => {
      await tx.delete(questionSkills).where(eq(questionSkills.questionId, questionId));
      if (uniqueIds.length > 0) {
        await tx
          .insert(questionSkills)
          .values(uniqueIds.map((skillTagId) => ({ questionId, skillTagId })))
          .onConflictDoNothing();
      }
    });

    res.json({ ok: true, skillTagIds: uniqueIds });
  } catch (error) {
    console.error('Update question skills error:', error);
    res.status(500).json({ error: 'Không thể cập nhật đơn vị kiến thức cho câu hỏi.' });
  }
});

// ---------------- Student Knowledge Map & Gamification (Modules M & O) ----------------
router.get('/student/progress-map', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const subjectId = req.query['subjectId'] ? Number(req.query['subjectId']) : null;

    const allSkills = await db
      .select({
        id: skillTags.id,
        name: skillTags.name,
        subjectId: skillTags.subjectId,
        subjectName: subjects.name,
        description: skillTags.description,
      })
      .from(skillTags)
      .innerJoin(subjects, eq(skillTags.subjectId, subjects.id))
      .where(subjectId && Number.isFinite(subjectId) ? eq(skillTags.subjectId, subjectId) : undefined)
      .orderBy(skillTags.subjectId, skillTags.name);

    const masteryRows = await db
      .select()
      .from(studentMastery)
      .where(eq(studentMastery.studentId, userId));
    const masteryMap = new Map(masteryRows.map((m) => [m.skillTagId, m]));

    // Also include question counts per skill
    const qsRows = await db.select({ skillTagId: questionSkills.skillTagId }).from(questionSkills);
    const qCountMap = new Map<number, number>();
    for (const r of qsRows) {
      qCountMap.set(r.skillTagId, (qCountMap.get(r.skillTagId) ?? 0) + 1);
    }

    const skills = allSkills.map((s) => {
      const m = masteryMap.get(s.id);
      const score = m ? Math.round(m.masteryScore * 10) / 10 : null;
      const level =
        score === null ? 'UNSEEN' : score < 50 ? 'WEAK' : score < 75 ? 'MEDIUM' : 'STRONG';
      return {
        ...s,
        masteryScore: score,
        attemptsCount: m?.attemptsCount ?? 0,
        correctCount: m?.correctCount ?? 0,
        lastUpdated: m?.lastUpdated ?? null,
        questionCount: qCountMap.get(s.id) ?? 0,
        level,
      };
    });

    // Gamification summary (Practice only)
    const [gam] = await db
      .select()
      .from(studentGamification)
      .where(eq(studentGamification.studentId, userId))
      .limit(1);
    const badges = await db
      .select()
      .from(studentBadges)
      .where(eq(studentBadges.studentId, userId))
      .orderBy(desc(studentBadges.unlockedAt));

    const recentSessions = await db
      .select()
      .from(adaptivePracticeSessions)
      .where(eq(adaptivePracticeSessions.studentId, userId))
      .orderBy(desc(adaptivePracticeSessions.id))
      .limit(5);

    const testedSkills = skills.filter((s) => s.masteryScore !== null);
    const avgMastery =
      testedSkills.length > 0
        ? Math.round(
            (testedSkills.reduce((acc, s) => acc + (s.masteryScore ?? 0), 0) /
              testedSkills.length) *
              10,
          ) / 10
        : 0;

    res.json({
      summary: {
        totalSkills: skills.length,
        testedSkills: testedSkills.length,
        weakCount: skills.filter((s) => s.level === 'WEAK').length,
        mediumCount: skills.filter((s) => s.level === 'MEDIUM').length,
        strongCount: skills.filter((s) => s.level === 'STRONG').length,
        averageMastery: avgMastery,
      },
      skills,
      gamification: {
        xp: gam?.xp ?? 0,
        currentStreak: gam?.currentStreak ?? 0,
        longestStreak: gam?.longestStreak ?? 0,
        questionsAnswered: gam?.questionsAnswered ?? 0,
        lastActiveDate: gam?.lastActiveDate ?? null,
        leaderboardAnonymous: req.currentUser!.leaderboardAnonymous ?? false,
        badges,
      },
      recentAdaptiveSessions: recentSessions.map((s) => ({
        id: s.id,
        subjectId: s.subjectId,
        totalQuestions: s.questionIds.length,
        answeredCount: Object.keys(s.attempts ?? {}).length,
        status: s.status,
        createdAt: s.createdAt,
      })),
    });
  } catch (error) {
    console.error('Progress map error:', error);
    res.status(500).json({ error: 'Không thể tải bản đồ năng lực.' });
  }
});

// ---------------- Adaptive Weakness-Focused Practice Generator (Module M.2) ----------------
router.post('/adaptive/start', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      subjectId: z.coerce.number().int().positive().optional().nullable(),
      count: z.coerce.number().int().min(3).max(30).default(10),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Cấu hình đề luyện thích ứng không hợp lệ.' });
      return;
    }

    const userId = req.currentUser!.id;
    const { subjectId, count } = parsed.data;

    // Fetch student mastery to prioritize weakest skills first
    const masteryRows = await db
      .select()
      .from(studentMastery)
      .where(eq(studentMastery.studentId, userId));
    const masteryBySkill = new Map(masteryRows.map((m) => [m.skillTagId, m.masteryScore]));

    const supportedTypes = [
      'SINGLE_CHOICE',
      'MULTI_CHOICE',
      'TRUE_FALSE',
      'TRUE_FALSE_GROUP',
      'SHORT_ANSWER_NUMBER',
    ];
    const candidateQuestions = await db
      .select({
        id: questions.id,
        subjectId: questions.subjectId,
        difficulty: questions.difficulty,
        chapter: questions.chapter,
      })
      .from(questions)
      .where(
        subjectId
          ? and(eq(questions.subjectId, subjectId), inArray(questions.type, supportedTypes))
          : inArray(questions.type, supportedTypes),
      );

    if (candidateQuestions.length === 0) {
      res.status(400).json({ error: 'Chưa có câu hỏi phù hợp trong ngân hàng để tạo bài luyện.' });
      return;
    }

    const qIds = candidateQuestions.map((q) => q.id);
    const links = qIds.length
      ? await db.select().from(questionSkills).where(inArray(questionSkills.questionId, qIds))
      : [];
    const skillsByQuestion = new Map<number, number[]>();
    for (const link of links) {
      const arr = skillsByQuestion.get(link.questionId) ?? [];
      arr.push(link.skillTagId);
      skillsByQuestion.set(link.questionId, arr);
    }

    // Score each question: lower mastery => higher priority (add tiny jitter for variety)
    const ranked = candidateQuestions.map((q) => {
      const qSkills = skillsByQuestion.get(q.id) ?? [];
      const minMastery =
        qSkills.length > 0
          ? Math.min(...qSkills.map((sid) => masteryBySkill.get(sid) ?? 45))
          : 55;
      return { id: q.id, priority: minMastery + Math.random() * 8 };
    });
    ranked.sort((a, b) => a.priority - b.priority);
    const pickedIds = ranked.slice(0, Math.min(count, ranked.length)).map((r) => r.id);

    const [sessionRow] = await db
      .insert(adaptivePracticeSessions)
      .values({
        studentId: userId,
        subjectId: subjectId ?? null,
        questionIds: pickedIds,
        attempts: {},
        status: 'IN_PROGRESS',
      })
      .returning();

    res.status(201).json({ session: sessionRow });
  } catch (error) {
    console.error('Start adaptive practice error:', error);
    res.status(500).json({ error: 'Không thể khởi tạo bài luyện tập thích ứng.' });
  }
});

router.get('/adaptive/sessions/:sessionId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params['sessionId']);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      res.status(400).json({ error: 'ID phiên luyện tập không hợp lệ.' });
      return;
    }

    const [sessionRow] = await db
      .select()
      .from(adaptivePracticeSessions)
      .where(eq(adaptivePracticeSessions.id, sessionId))
      .limit(1);
    if (!sessionRow) {
      res.status(404).json({ error: 'Không tìm thấy phiên luyện tập.' });
      return;
    }
    if (sessionRow.studentId !== req.currentUser!.id && req.currentUser!.role !== 'ADMIN') {
      res.status(403).json({ error: 'Bạn không có quyền xem phiên luyện tập này.' });
      return;
    }

    const qRows = sessionRow.questionIds.length
      ? await db.select().from(questions).where(inArray(questions.id, sessionRow.questionIds))
      : [];
    const rel = await loadQuestionRelations(sessionRow.questionIds);
    const qMap = new Map(qRows.map((q) => [q.id, q]));

    const orderedQuestions = sessionRow.questionIds
      .map((qId) => {
        const q = qMap.get(qId);
        if (!q) return null;
        const attempt = sessionRow.attempts?.[String(qId)] ?? null;
        const safeExtra = sanitizeMatchingAndHotspotForAttempt({
          type: q.type,
          pairs: rel.pairsByQ.get(q.id) ?? [],
          spots: rel.hotspotsByQ.get(q.id) ?? [],
          revealAnswers: Boolean(attempt?.isCorrect),
        });
        return {
          id: q.id,
          content: q.content,
          type: q.type,
          difficulty: q.difficulty,
          chapter: q.chapter,
          hint: q.hint,
          explanation: attempt?.isCorrect ? q.explanation : null,
          imageUrl: q.imageUrl,
          baseImageUrl: q.baseImageUrl,
          correctAnswer: attempt?.isCorrect && q.type === 'SHORT_ANSWER_NUMBER' ? q.correctAnswer : undefined,
          unit: q.type === 'SHORT_ANSWER_NUMBER' ? q.unit : undefined,
          options: (rel.optsByQ.get(q.id) ?? []).map((o) => ({
            id: o.id,
            content: o.content,
            ...(attempt?.isCorrect ? { isCorrect: o.isCorrect } : {}),
          })),
          statements: (rel.stmtsByQ.get(q.id) ?? []).map((s) => ({
            id: s.id,
            label: s.label,
            content: s.content,
            ...(attempt?.isCorrect ? { isCorrectTrue: s.isCorrectTrue, explanation: s.explanation } : {}),
          })),
          ...safeExtra,
          attempt,
        };
      })
      .filter(Boolean);

    res.json({ session: sessionRow, questions: orderedQuestions });
  } catch (error) {
    console.error('Get adaptive session error:', error);
    res.status(500).json({ error: 'Không thể tải phiên luyện tập thích ứng.' });
  }
});

router.post('/adaptive/sessions/:sessionId/check', requireAuth, async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params['sessionId']);
    const schema = z.object({
      questionId: z.coerce.number().int().positive(),
      selectedValues: z.array(z.string()).max(30),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(sessionId) || sessionId <= 0) {
      res.status(400).json({ error: 'Dữ liệu kiểm tra đáp án không hợp lệ.' });
      return;
    }

    const [sessionRow] = await db
      .select()
      .from(adaptivePracticeSessions)
      .where(eq(adaptivePracticeSessions.id, sessionId))
      .limit(1);
    if (!sessionRow) {
      res.status(404).json({ error: 'Không tìm thấy phiên luyện tập.' });
      return;
    }
    if (sessionRow.studentId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Không có quyền thao tác phiên này.' });
      return;
    }

    const qId = parsed.data.questionId;
    if (!sessionRow.questionIds.includes(qId)) {
      res.status(400).json({ error: 'Câu hỏi không thuộc phiên luyện này.' });
      return;
    }

    const [q] = await db.select().from(questions).where(eq(questions.id, qId)).limit(1);
    if (!q) {
      res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
      return;
    }

    const rel = await loadQuestionRelations([qId]);
    const outcome = checkSingleQuestionAttempt(
      {
        id: q.id,
        type: q.type as QuestionType,
        points: 1,
        correctAnswer: q.correctAnswer,
        answerFormat: q.answerFormat,
        decimalPlaces: q.decimalPlaces,
        tolerance: q.tolerance,
        unit: q.unit,
        options: (rel.optsByQ.get(q.id) ?? []).map((o) => ({ id: o.id, content: o.content, isCorrect: o.isCorrect })),
        statements: (rel.stmtsByQ.get(q.id) ?? []).map((s) => ({
          id: s.id,
          label: s.label,
          content: s.content,
          isCorrectTrue: s.isCorrectTrue,
          explanation: s.explanation,
        })),
        matchingPairs: (rel.pairsByQ.get(q.id) ?? []).map((p) => ({
          id: p.id,
          leftItem: p.leftItem,
          rightItem: p.rightItem,
        })),
        hotspots: (rel.hotspotsByQ.get(q.id) ?? []).map((h) => ({
          id: h.id,
          x: h.x,
          y: h.y,
          label: h.label,
        })),
      },
      parsed.data.selectedValues,
      { trueFalseScoringTable: DEFAULT_TRUE_FALSE_SCORING_TABLE },
    );

    const prevEntry = sessionRow.attempts?.[String(qId)];
    const wrongAttempts = (prevEntry?.wrongAttempts ?? 0) + (outcome.isCorrect ? 0 : 1);
    const nextAttempts = {
      ...(sessionRow.attempts ?? {}),
      [String(qId)]: {
        selectedValues: parsed.data.selectedValues,
        isCorrect: outcome.isCorrect || Boolean(prevEntry?.isCorrect),
        wrongAttempts,
        answeredAt: new Date().toISOString(),
      },
    };

    const allCorrect = sessionRow.questionIds.every(
      (idItem) => nextAttempts[String(idItem)]?.isCorrect,
    );

    await db
      .update(adaptivePracticeSessions)
      .set({
        attempts: nextAttempts,
        status: allCorrect ? 'COMPLETED' : 'IN_PROGRESS',
        completedAt: allCorrect ? new Date() : null,
      })
      .where(eq(adaptivePracticeSessions.id, sessionId));

    // Update mastery & award practice XP/streak/badges
    await updateStudentMasteryForQuestion({
      studentId: sessionRow.studentId,
      questionId: qId,
      isCorrect: outcome.isCorrect,
      wrongAttempts,
    });

    const gamification = outcome.isCorrect
      ? await awardPracticeGamification({
          studentId: sessionRow.studentId,
          wrongAttempts,
          roundCompleted: allCorrect,
        })
      : null;

    res.json({
      isCorrect: outcome.isCorrect,
      wrongAttempts,
      completed: allCorrect,
      explanation: outcome.isCorrect ? q.explanation : null,
      hint: !outcome.isCorrect && wrongAttempts >= 2 ? q.hint : null,
      gamification,
    });
  } catch (error) {
    console.error('Adaptive check error:', error);
    res.status(500).json({ error: 'Không thể chấm câu hỏi luyện tập.' });
  }
});

// ---------------- Class Skill Overview Heatmap (Module M.3) & Leaderboard (Module O) ----------------
router.get('/teacher/classes/:id/skill-overview', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.params['id']);
    if (!Number.isInteger(classId) || classId <= 0) {
      res.status(400).json({ error: 'ID lớp học không hợp lệ.' });
      return;
    }

    const [cls] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
    if (!cls) {
      res.status(404).json({ error: 'Không tìm thấy lớp học.' });
      return;
    }
    if (req.currentUser!.role !== 'ADMIN' && cls.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Bạn không có quyền xem dữ liệu lớp này.' });
      return;
    }

    const members = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
      })
      .from(classMembers)
      .innerJoin(users, eq(classMembers.userId, users.id))
      .where(eq(classMembers.classId, classId));

    const allSkills = await db
      .select({
        id: skillTags.id,
        name: skillTags.name,
        subjectName: subjects.name,
      })
      .from(skillTags)
      .innerJoin(subjects, eq(skillTags.subjectId, subjects.id))
      .orderBy(skillTags.subjectId, skillTags.name);

    const memberIds = members.map((m) => m.id);
    const masteryRows = memberIds.length
      ? await db.select().from(studentMastery).where(inArray(studentMastery.studentId, memberIds))
      : [];

    // Filter skills that have at least one mastery record or keep first 16 skills
    const activeSkillIds = new Set(masteryRows.map((m) => m.skillTagId));
    const displaySkills =
      activeSkillIds.size > 0
        ? allSkills.filter((s) => activeSkillIds.has(s.id))
        : allSkills.slice(0, 12);

    const lookup = new Map<string, number>();
    for (const m of masteryRows) {
      lookup.set(`${m.studentId}:${m.skillTagId}`, Math.round(m.masteryScore * 10) / 10);
    }

    const matrix = members.map((member) => {
      const scores: Record<number, number | null> = {};
      let sum = 0;
      let count = 0;
      for (const s of displaySkills) {
        const val = lookup.get(`${member.id}:${s.id}`) ?? null;
        scores[s.id] = val;
        if (val !== null) {
          sum += val;
          count += 1;
        }
      }
      return {
        studentId: member.id,
        studentName: member.name,
        studentEmail: member.email,
        averageMastery: count > 0 ? Math.round((sum / count) * 10) / 10 : null,
        scores,
      };
    });

    const skillAverages = displaySkills.map((s) => {
      const vals = matrix.map((row) => row.scores[s.id]).filter((v): v is number => v !== null);
      const avg = vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
      return { ...s, classAverage: avg, assessedCount: vals.length };
    });

    res.json({
      classItem: {
        id: cls.id,
        name: cls.name,
        code: cls.code,
        gamificationEnabled: cls.gamificationEnabled,
        leaderboardEnabled: cls.leaderboardEnabled,
        parentCameraConsentRequired: cls.parentCameraConsentRequired,
        parentCameraConsentGranted: cls.parentCameraConsentGranted,
      },
      skills: skillAverages,
      matrix,
    });
  } catch (error) {
    console.error('Class skill overview error:', error);
    res.status(500).json({ error: 'Không thể tải bản đồ năng lực của lớp.' });
  }
});

router.get('/classes/:id/leaderboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.params['id']);
    if (!Number.isInteger(classId) || classId <= 0) {
      res.status(400).json({ error: 'ID lớp học không hợp lệ.' });
      return;
    }
    const [cls] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
    if (!cls) {
      res.status(404).json({ error: 'Không tìm thấy lớp học.' });
      return;
    }
    if (!cls.gamificationEnabled || !cls.leaderboardEnabled) {
      res.json({ enabled: false, entries: [] });
      return;
    }

    const user = req.currentUser!;
    if (user.role === 'STUDENT') {
      const [member] = await db
        .select()
        .from(classMembers)
        .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, user.id)))
        .limit(1);
      if (!member) {
        res.status(403).json({ error: 'Bạn chưa tham gia lớp học này.' });
        return;
      }
    } else if (user.role === 'TEACHER' && cls.teacherId !== user.id) {
      res.status(403).json({ error: 'Không có quyền xem bảng xếp hạng lớp này.' });
      return;
    }

    const rows = await db
      .select({
        studentId: users.id,
        name: users.name,
        anonymous: users.leaderboardAnonymous,
        xp: studentGamification.xp,
        currentStreak: studentGamification.currentStreak,
        questionsAnswered: studentGamification.questionsAnswered,
      })
      .from(classMembers)
      .innerJoin(users, eq(classMembers.userId, users.id))
      .leftJoin(studentGamification, eq(studentGamification.studentId, users.id))
      .where(eq(classMembers.classId, classId));

    const sorted = rows
      .sort((a, b) => (b.xp ?? 0) - (a.xp ?? 0))
      .map((r, idx) => ({
        rank: idx + 1,
        studentId: r.studentId,
        displayName:
          r.anonymous && r.studentId !== user.id && user.role === 'STUDENT'
            ? `Học sinh ẩn danh #${idx + 1}`
            : r.name,
        isMe: r.studentId === user.id,
        xp: r.xp ?? 0,
        currentStreak: r.currentStreak ?? 0,
        questionsAnswered: r.questionsAnswered ?? 0,
      }));

    res.json({ enabled: true, entries: sorted });
  } catch (error) {
    console.error('Class leaderboard error:', error);
    res.status(500).json({ error: 'Không thể tải bảng xếp hạng lớp.' });
  }
});

router.patch('/classes/:id/settings', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.params['id']);
    const schema = z.object({
      gamificationEnabled: z.boolean().optional(),
      leaderboardEnabled: z.boolean().optional(),
      parentCameraConsentRequired: z.boolean().optional(),
      parentCameraConsentGranted: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success || !Number.isInteger(classId) || classId <= 0) {
      res.status(400).json({ error: 'Cấu hình lớp học không hợp lệ.' });
      return;
    }

    const [cls] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
    if (!cls) {
      res.status(404).json({ error: 'Không tìm thấy lớp học.' });
      return;
    }
    if (req.currentUser!.role !== 'ADMIN' && cls.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Bạn không có quyền chỉnh sửa lớp này.' });
      return;
    }

    const [updated] = await db
      .update(classes)
      .set({
        gamificationEnabled: parsed.data.gamificationEnabled ?? cls.gamificationEnabled,
        leaderboardEnabled: parsed.data.leaderboardEnabled ?? cls.leaderboardEnabled,
        parentCameraConsentRequired:
          parsed.data.parentCameraConsentRequired ?? cls.parentCameraConsentRequired,
        parentCameraConsentGranted:
          parsed.data.parentCameraConsentGranted ?? cls.parentCameraConsentGranted,
      })
      .where(eq(classes.id, classId))
      .returning();

    res.json({ classItem: updated });
  } catch (error) {
    console.error('Update class settings error:', error);
    res.status(500).json({ error: 'Không thể lưu cấu hình lớp học.' });
  }
});

router.patch('/student/gamification/privacy', requireAuth, async (req: AuthRequest, res) => {
  try {
    const leaderboardAnonymous = Boolean(req.body?.leaderboardAnonymous);
    await db
      .update(users)
      .set({ leaderboardAnonymous })
      .where(eq(users.id, req.currentUser!.id));
    res.json({ ok: true, leaderboardAnonymous });
  } catch (error) {
    console.error('Update leaderboard privacy error:', error);
    res.status(500).json({ error: 'Không thể cập nhật cài đặt ẩn danh.' });
  }
});

export default router;
