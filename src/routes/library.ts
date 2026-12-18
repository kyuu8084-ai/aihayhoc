import { Router } from 'express';
import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  examQuestions,
  exams,
  hotspots,
  matchingPairs,
  options,
  questions,
  subjects,
  trueFalseStatements,
  users,
} from '../db/schema.ts';
import { loadQuestionRelations } from '../lib/question-loader.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { DEFAULT_PRACTICE_CONFIG, DEFAULT_TRUE_FALSE_SCORING_TABLE } from '../utils/examLogic.ts';
import { generateUniqueExamCode } from './shareExam.ts';

const router = Router();

router.get(
  '/library',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const subjectId = req.query['subjectId'] ? Number(req.query['subjectId']) : null;
      const gradeLevel =
        typeof req.query['gradeLevel'] === 'string' ? req.query['gradeLevel'].trim() : '';
      const schoolYear =
        typeof req.query['schoolYear'] === 'string' ? req.query['schoolYear'].trim() : '';
      const textbookPublisher =
        typeof req.query['textbookPublisher'] === 'string'
          ? req.query['textbookPublisher'].trim()
          : '';
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';

      const qFilters = [eq(questions.isPublicLibrary, true)];
      if (subjectId && Number.isFinite(subjectId)) qFilters.push(eq(questions.subjectId, subjectId));
      if (gradeLevel) qFilters.push(eq(questions.gradeLevel, gradeLevel));
      if (schoolYear) qFilters.push(eq(questions.schoolYear, schoolYear));
      if (textbookPublisher) qFilters.push(eq(questions.textbookPublisher, textbookPublisher));
      if (q) {
        qFilters.push(
          or(
            ilike(questions.content, `%${q}%`),
            ilike(questions.chapter, `%${q}%`),
            ilike(questions.sourceAttribution, `%${q}%`),
          )!,
        );
      }

      const publicQuestions = await db
        .select({
          id: questions.id,
          subjectId: questions.subjectId,
          subjectName: subjects.name,
          content: questions.content,
          type: questions.type,
          difficulty: questions.difficulty,
          chapter: questions.chapter,
          gradeLevel: questions.gradeLevel,
          schoolYear: questions.schoolYear,
          textbookPublisher: questions.textbookPublisher,
          sourceAttribution: questions.sourceAttribution,
          authorName: users.name,
          createdAt: questions.createdAt,
        })
        .from(questions)
        .innerJoin(subjects, eq(questions.subjectId, subjects.id))
        .innerJoin(users, eq(questions.createdBy, users.id))
        .where(and(...qFilters))
        .orderBy(desc(questions.id))
        .limit(120);

      const rels = await loadQuestionRelations(publicQuestions.map((row) => row.id));

      const eFilters = [eq(exams.isPublicLibrary, true)];
      if (subjectId && Number.isFinite(subjectId)) eFilters.push(eq(exams.subjectId, subjectId));
      if (gradeLevel) eFilters.push(eq(exams.gradeLevel, gradeLevel));
      if (schoolYear) eFilters.push(eq(exams.schoolYear, schoolYear));
      if (textbookPublisher) eFilters.push(eq(exams.textbookPublisher, textbookPublisher));
      if (q) {
        eFilters.push(
          or(
            ilike(exams.title, `%${q}%`),
            ilike(exams.description, `%${q}%`),
            ilike(exams.sourceAttribution, `%${q}%`),
          )!,
        );
      }

      const publicExams = await db
        .select({
          id: exams.id,
          title: exams.title,
          description: exams.description,
          subjectId: exams.subjectId,
          subjectName: subjects.name,
          duration: exams.duration,
          totalQuestions: exams.totalQuestions,
          examFormat: exams.examFormat,
          examMode: exams.examMode,
          gradeLevel: exams.gradeLevel,
          schoolYear: exams.schoolYear,
          textbookPublisher: exams.textbookPublisher,
          sourceAttribution: exams.sourceAttribution,
          authorName: users.name,
          createdAt: exams.createdAt,
        })
        .from(exams)
        .innerJoin(subjects, eq(exams.subjectId, subjects.id))
        .innerJoin(users, eq(exams.teacherId, users.id))
        .where(and(...eFilters))
        .orderBy(desc(exams.id))
        .limit(60);

      res.json({
        questions: publicQuestions.map((item) => ({
          ...item,
          options: rels.optsByQ.get(item.id) ?? [],
          statements: rels.stmtsByQ.get(item.id) ?? [],
          matchingPairs: rels.pairsByQ.get(item.id) ?? [],
          hotspots: rels.hotspotsByQ.get(item.id) ?? [],
        })),
        exams: publicExams,
      });
    } catch (error) {
      console.error('Get library error:', error);
      res.status(500).json({ error: 'Không thể tải thư viện học liệu cộng đồng.' });
    }
  },
);

async function cloneQuestionRecord(
  sourceQuestionId: number,
  targetUserId: number,
): Promise<typeof questions.$inferSelect | null> {
  const [src] = await db
    .select()
    .from(questions)
    .where(eq(questions.id, sourceQuestionId))
    .limit(1);
  if (!src) return null;

  const [author] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, src.createdBy))
    .limit(1);

  const rels = await loadQuestionRelations([src.id]);
  const [cloned] = await db
    .insert(questions)
    .values({
      subjectId: src.subjectId,
      content: src.content,
      imageUrl: src.imageUrl,
      baseImageUrl: src.baseImageUrl,
      type: src.type,
      difficulty: src.difficulty,
      chapter: src.chapter,
      hint: src.hint,
      explanation: src.explanation,
      correctAnswer: src.correctAnswer,
      answerFormat: src.answerFormat,
      decimalPlaces: src.decimalPlaces,
      tolerance: src.tolerance,
      unit: src.unit,
      isPublicLibrary: false,
      gradeLevel: src.gradeLevel,
      schoolYear: src.schoolYear,
      textbookPublisher: src.textbookPublisher,
      sourceAttribution: src.sourceAttribution || `Sao chép từ ${author?.name || 'Thư viện cộng đồng'}`,
      createdBy: targetUserId,
    })
    .returning();

  const srcOpts = rels.optsByQ.get(src.id) ?? [];
  if (srcOpts.length > 0) {
    await db.insert(options).values(
      srcOpts.map((o) => ({
        questionId: cloned.id,
        content: o.content,
        isCorrect: o.isCorrect,
        order: o.order,
      })),
    );
  }
  const srcStmts = rels.stmtsByQ.get(src.id) ?? [];
  if (srcStmts.length > 0) {
    await db.insert(trueFalseStatements).values(
      srcStmts.map((s) => ({
        questionId: cloned.id,
        label: s.label,
        content: s.content,
        isCorrectTrue: s.isCorrectTrue,
        explanation: s.explanation,
        order: s.order,
      })),
    );
  }
  const srcPairs = rels.pairsByQ.get(src.id) ?? [];
  if (srcPairs.length > 0) {
    await db.insert(matchingPairs).values(
      srcPairs.map((p) => ({
        questionId: cloned.id,
        leftItem: p.leftItem,
        rightItem: p.rightItem,
        order: p.order,
      })),
    );
  }
  const srcSpots = rels.hotspotsByQ.get(src.id) ?? [];
  if (srcSpots.length > 0) {
    await db.insert(hotspots).values(
      srcSpots.map((h) => ({
        questionId: cloned.id,
        x: h.x,
        y: h.y,
        label: h.label,
        order: h.order,
      })),
    );
  }

  return cloned;
}

router.post(
  '/library/questions/:id/clone',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'ID câu hỏi không hợp lệ.' });
        return;
      }

      const [src] = await db.select().from(questions).where(eq(questions.id, id)).limit(1);
      if (!src || !src.isPublicLibrary) {
        res.status(404).json({ error: 'Câu hỏi không tồn tại trong thư viện chia sẻ.' });
        return;
      }

      const cloned = await cloneQuestionRecord(id, req.currentUser!.id);
      res.status(201).json({ question: cloned });
    } catch (error) {
      console.error('Clone question error:', error);
      res.status(500).json({ error: 'Không thể sao chép câu hỏi.' });
    }
  },
);

router.post(
  '/library/exams/:id/clone',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
        return;
      }

      const [srcExam] = await db.select().from(exams).where(eq(exams.id, id)).limit(1);
      if (!srcExam || !srcExam.isPublicLibrary) {
        res.status(404).json({ error: 'Đề thi không tồn tại trong thư viện chia sẻ.' });
        return;
      }

      const [author] = await db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, srcExam.teacherId))
        .limit(1);

      const srcEq = await db
        .select()
        .from(examQuestions)
        .where(eq(examQuestions.examId, id))
        .orderBy(examQuestions.order, examQuestions.id);

      const clonedIds: { questionId: number; order: number; points: number; section: string | null }[] =
        [];
      for (const item of srcEq) {
        const clonedQ = await cloneQuestionRecord(item.questionId, req.currentUser!.id);
        if (clonedQ) {
          clonedIds.push({
            questionId: clonedQ.id,
            order: item.order,
            points: item.points,
            section: item.section,
          });
        }
      }

      const examCode = await generateUniqueExamCode();
      const [createdExam] = await db
        .insert(exams)
        .values({
          title: `${srcExam.title} (Bản sao)`,
          description: srcExam.description,
          subjectId: srcExam.subjectId,
          teacherId: req.currentUser!.id,
          examCode,
          accessMode: 'LOGIN_REQUIRED',
          linkActive: true,
          examFormat: srcExam.examFormat,
          essayPrompt: srcExam.essayPrompt,
          essaySampleAnswer: srcExam.essaySampleAnswer,
          essayRubric: srcExam.essayRubric,
          essayMaxScore: srcExam.essayMaxScore,
          trueFalseScoringTable:
            srcExam.trueFalseScoringTable ?? DEFAULT_TRUE_FALSE_SCORING_TABLE,
          duration: srcExam.duration,
          totalQuestions: clonedIds.length,
          shuffleQuestions: srcExam.shuffleQuestions,
          shuffleOptions: srcExam.shuffleOptions,
          shuffleMode: srcExam.shuffleMode,
          showResultMode: srcExam.showResultMode,
          showLeaderboard: srcExam.showLeaderboard,
          maxAttempts: srcExam.maxAttempts,
          examMode: srcExam.examMode,
          practiceConfig: srcExam.practiceConfig ?? DEFAULT_PRACTICE_CONFIG,
          isPublicLibrary: false,
          gradeLevel: srcExam.gradeLevel,
          schoolYear: srcExam.schoolYear,
          textbookPublisher: srcExam.textbookPublisher,
          sourceAttribution:
            srcExam.sourceAttribution ||
            `Sao chép từ ${author?.name || 'Thư viện cộng đồng'}`,
        })
        .returning();

      if (clonedIds.length > 0) {
        await db.insert(examQuestions).values(
          clonedIds.map((c) => ({
            examId: createdExam.id,
            questionId: c.questionId,
            order: c.order,
            points: c.points,
            section: c.section,
          })),
        );
      }

      res.status(201).json({ exam: createdExam });
    } catch (error) {
      console.error('Clone exam error:', error);
      res.status(500).json({ error: 'Không thể sao chép đề thi.' });
    }
  },
);

export default router;
