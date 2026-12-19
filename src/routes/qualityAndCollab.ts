import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  activityLogs,
  aiTutorLogs,
  essaySubmissions,
  examComments,
  examQuestions,
  examReviews,
  exams,
  examVersions,
  guestSubmitters,
  notifications,
  questions,
  questionStats,
  subjects,
  submissions,
  users,
} from '../db/schema.ts';
import { computeTextCosineSimilarity } from '../lib/adaptive.ts';
import { askExplainWhyTutorWithGemini } from '../lib/gemini.ts';
import { loadQuestionRelations } from '../lib/question-loader.ts';
import { optionalAuth, requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';

const router = Router();

// ================= MODULE N: Scoped Explain-Why AI Tutor =================
router.post('/tutor/ask', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      examId: z.coerce.number().int().positive().optional().nullable(),
      questionId: z.coerce.number().int().positive(),
      studentQuestion: z.string().trim().min(2, 'Vui lòng nhập câu hỏi thắc mắc').max(800),
      contextMode: z.enum(['PRACTICE', 'RESULT', 'ADAPTIVE']).default('PRACTICE'),
      history: z
        .array(
          z.object({
            role: z.enum(['student', 'tutor']),
            content: z.string().max(1500),
          }),
        )
        .max(10)
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Yêu cầu hỏi AI không hợp lệ.' });
      return;
    }

    const { examId, questionId, studentQuestion, contextMode, history } = parsed.data;

    if (contextMode !== 'ADAPTIVE' && examId) {
      const [exam] = await db
        .select({ id: exams.id, aiTutorEnabled: exams.aiTutorEnabled, examMode: exams.examMode })
        .from(exams)
        .where(eq(exams.id, examId))
        .limit(1);
      if (!exam) {
        res.status(404).json({ error: 'Không tìm thấy đề thi.' });
        return;
      }
      if (!exam.aiTutorEnabled && exam.examMode === 'EXAM') {
        res.status(403).json({ error: 'Giáo viên đã tắt Gia sư AI cho đề thi này.' });
        return;
      }
      if (!exam.aiTutorEnabled && contextMode === 'RESULT') {
        res.status(403).json({ error: 'Tính năng Gia sư AI chưa được bật cho đề thi này.' });
        return;
      }
    }

    const [qRow] = await db
      .select({
        id: questions.id,
        content: questions.content,
        type: questions.type,
        explanation: questions.explanation,
        correctAnswer: questions.correctAnswer,
        unit: questions.unit,
        subjectName: subjects.name,
      })
      .from(questions)
      .innerJoin(subjects, eq(questions.subjectId, subjects.id))
      .where(eq(questions.id, questionId))
      .limit(1);

    if (!qRow) {
      res.status(404).json({ error: 'Không tìm thấy câu hỏi.' });
      return;
    }

    const rel = await loadQuestionRelations([qRow.id]);
    const opts = rel.optsByQ.get(qRow.id) ?? [];
    const stmts = rel.stmtsByQ.get(qRow.id) ?? [];

    const reply = await askExplainWhyTutorWithGemini({
      questionContent: qRow.content,
      questionType: qRow.type,
      subjectName: qRow.subjectName,
      options: opts.map((o) => ({ content: o.content, isCorrect: o.isCorrect })),
      statements: stmts.map((s) => ({
        label: s.label,
        content: s.content,
        isCorrectTrue: s.isCorrectTrue,
        explanation: s.explanation,
      })),
      numericAnswerText:
        qRow.type === 'SHORT_ANSWER_NUMBER' && qRow.correctAnswer !== null
          ? `${qRow.correctAnswer}${qRow.unit ? ` ${qRow.unit}` : ''}`
          : null,
      baseExplanation: qRow.explanation,
      studentQuestion,
      history,
    });

    await db.insert(aiTutorLogs).values({
      examId: examId ?? null,
      questionId: qRow.id,
      userId: req.currentUser?.id ?? null,
      questionAsked: studentQuestion,
      aiResponse: reply,
      contextMode,
    });

    res.json({ reply });
  } catch (error) {
    console.error('AI tutor error:', error);
    const msg = error instanceof Error ? error.message : 'Gia sư AI tạm thời bận. Vui lòng thử lại.';
    res.status(502).json({ error: msg });
  }
});

router.get('/exams/:id/tutor-logs', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }
    if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Không có quyền xem nhật ký hỏi AI của đề này.' });
      return;
    }

    const logs = await db
      .select({
        id: aiTutorLogs.id,
        questionId: aiTutorLogs.questionId,
        questionContent: questions.content,
        studentName: users.name,
        questionAsked: aiTutorLogs.questionAsked,
        aiResponse: aiTutorLogs.aiResponse,
        contextMode: aiTutorLogs.contextMode,
        createdAt: aiTutorLogs.createdAt,
      })
      .from(aiTutorLogs)
      .innerJoin(questions, eq(aiTutorLogs.questionId, questions.id))
      .leftJoin(users, eq(aiTutorLogs.userId, users.id))
      .where(eq(aiTutorLogs.examId, examId))
      .orderBy(desc(aiTutorLogs.createdAt))
      .limit(200);

    // Aggregate top asked questions
    const freqMap = new Map<number, { questionId: number; content: string; askCount: number }>();
    for (const l of logs) {
      const prev = freqMap.get(l.questionId);
      if (prev) prev.askCount += 1;
      else freqMap.set(l.questionId, { questionId: l.questionId, content: l.questionContent, askCount: 1 });
    }
    const topAsked = Array.from(freqMap.values()).sort((a, b) => b.askCount - a.askCount).slice(0, 10);

    res.json({ logs, topAsked });
  } catch (error) {
    console.error('Fetch tutor logs error:', error);
    res.status(500).json({ error: 'Không thể tải nhật ký hỏi Gia sư AI.' });
  }
});

// ================= MODULE P: Answer Similarity Detection =================
router.get('/exams/:id/similarity-report', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    const threshold = Math.max(50, Math.min(100, Number(req.query['threshold']) || 85));

    const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }
    if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Không có quyền xem báo cáo tương đồng.' });
      return;
    }

    if (exam.examFormat === 'ESSAY') {
      const eSubs = await db
        .select({
          id: essaySubmissions.id,
          ocrText: essaySubmissions.ocrText,
          studentName: users.name,
          guestName: guestSubmitters.name,
          teacherScore: essaySubmissions.teacherScore,
        })
        .from(essaySubmissions)
        .leftJoin(users, eq(essaySubmissions.studentId, users.id))
        .leftJoin(guestSubmitters, eq(essaySubmissions.guestSubmitterId, guestSubmitters.id))
        .where(eq(essaySubmissions.examId, examId));

      const pairs: {
        submissionAId: number;
        submissionBId: number;
        studentA: string;
        studentB: string;
        similarityPercent: number;
        matchedQuestions: number;
        totalComparable: number;
        sameWrongCount: number;
        evidenceQuestionIds: number[];
        note: string;
      }[] = [];

      for (let i = 0; i < eSubs.length; i++) {
        for (let j = i + 1; j < eSubs.length; j++) {
          const a = eSubs[i];
          const b = eSubs[j];
          const sim = computeTextCosineSimilarity(a.ocrText ?? '', b.ocrText ?? '');
          if (sim >= threshold - 10) {
            pairs.push({
              submissionAId: a.id,
              submissionBId: b.id,
              studentA: a.studentName || a.guestName || `Bài #${a.id}`,
              studentB: b.studentName || b.guestName || `Bài #${b.id}`,
              similarityPercent: sim,
              matchedQuestions: 0,
              totalComparable: 1,
              sameWrongCount: 0,
              evidenceQuestionIds: [],
              note: `Tương đồng văn bản OCR (cosine similarity): ${sim}%`,
            });
          }
        }
      }
      pairs.sort((a, b) => b.similarityPercent - a.similarityPercent);
      res.json({ examFormat: 'ESSAY', threshold, totalSubmissions: eSubs.length, suspiciousPairs: pairs });
      return;
    }

    const eqRows = await db
      .select({ questionId: examQuestions.questionId })
      .from(examQuestions)
      .where(eq(examQuestions.examId, examId));
    const qIds = eqRows.map((r) => r.questionId);
    const rel = qIds.length > 0 ? await loadQuestionRelations(qIds) : null;

    // Map questionId -> canonical correct option id set for detecting identical WRONG selections
    const correctKeyByQ = new Map<number, string>();
    if (rel) {
      for (const qId of qIds) {
        const opts = rel.optsByQ.get(qId) ?? [];
        const corr = opts
          .filter((o) => o.isCorrect)
          .map((o) => String(o.id))
          .sort()
          .join('|');
        if (corr) correctKeyByQ.set(qId, corr);
      }
    }

    const subs = await db
      .select({
        id: submissions.id,
        answers: submissions.answers,
        score: submissions.score,
        studentName: users.name,
        guestName: guestSubmitters.name,
      })
      .from(submissions)
      .leftJoin(users, eq(submissions.studentId, users.id))
      .leftJoin(guestSubmitters, eq(submissions.guestSubmitterId, guestSubmitters.id))
      .where(and(eq(submissions.examId, examId), eq(submissions.status, 'SUBMITTED')));

    const pairs: {
      submissionAId: number;
      submissionBId: number;
      studentA: string;
      studentB: string;
      similarityPercent: number;
      matchedQuestions: number;
      totalComparable: number;
      sameWrongCount: number;
      evidenceQuestionIds: number[];
      note: string;
    }[] = [];

    for (let i = 0; i < subs.length; i++) {
      for (let j = i + 1; j < subs.length; j++) {
        const a = subs[i];
        const b = subs[j];
        const ansA = a.answers ?? {};
        const ansB = b.answers ?? {};
        let comparable = 0;
        let sameCount = 0;
        let sameWrongCount = 0;
        const sameWrongQIds: number[] = [];

        for (const qId of qIds) {
          const valA = (ansA[String(qId)] ?? []).slice().sort().join('|');
          const valB = (ansB[String(qId)] ?? []).slice().sort().join('|');
          if (!valA && !valB) continue;
          comparable += 1;
          if (valA && valA === valB) {
            sameCount += 1;
            const correctKey = correctKeyByQ.get(qId);
            if (correctKey && valA !== correctKey) {
              sameWrongCount += 1;
              sameWrongQIds.push(qId);
            }
          }
        }

        if (comparable === 0) continue;
        const similarityPercent = Math.round((sameCount / comparable) * 1000) / 10;
        if (similarityPercent >= threshold || (sameWrongCount >= 3 && similarityPercent >= 65)) {
          pairs.push({
            submissionAId: a.id,
            submissionBId: b.id,
            studentA: a.studentName || a.guestName || `Bài #${a.id}`,
            studentB: b.studentName || b.guestName || `Bài #${b.id}`,
            similarityPercent,
            matchedQuestions: sameCount,
            totalComparable: comparable,
            sameWrongCount,
            evidenceQuestionIds: sameWrongQIds.slice(0, 15),
            note:
              sameWrongCount > 0
                ? `Trùng ${sameCount}/${comparable} đáp án (${sameWrongCount} câu SAI giống hệt).`
                : `Trùng ${sameCount}/${comparable} đáp án.`,
          });
        }
      }
    }

    pairs.sort((a, b) => b.sameWrongCount - a.sameWrongCount || b.similarityPercent - a.similarityPercent);
    res.json({
      examFormat: 'QUIZ',
      threshold,
      totalSubmissions: subs.length,
      suspiciousPairs: pairs,
    });
  } catch (error) {
    console.error('Similarity report error:', error);
    res.status(500).json({ error: 'Không thể phân tích độ tương đồng bài làm.' });
  }
});

// ================= MODULE T: Item Analysis (Question Quality) =================
router.post('/teacher/item-analysis/recalculate', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const minSample = Math.max(2, Math.min(200, Number(req.body?.minSample) || 5));

    const allSubs = await db
      .select({
        examId: submissions.examId,
        answers: submissions.answers,
        score: submissions.score,
      })
      .from(submissions)
      .where(eq(submissions.status, 'SUBMITTED'));

    const allQuestions = await db
      .select({ id: questions.id, difficulty: questions.difficulty })
      .from(questions);
    const qDiffMap = new Map(allQuestions.map((q) => [q.id, q.difficulty]));
    const allQIds = allQuestions.map((q) => q.id);
    const rel = allQIds.length > 0 ? await loadQuestionRelations(allQIds) : null;

    // Group submissions by exam to identify top 27% vs bottom 27% performers
    const subsByExam = new Map<number, typeof allSubs>();
    for (const s of allSubs) {
      const arr = subsByExam.get(s.examId) ?? [];
      arr.push(s);
      subsByExam.set(s.examId, arr);
    }

    const qPerf = new Map<
      number,
      { total: number; correct: number; upperTotal: number; upperCorrect: number; lowerTotal: number; lowerCorrect: number }
    >();

    for (const [, examSubs] of subsByExam.entries()) {
      const sorted = [...examSubs].sort((a, b) => b.score - a.score);
      const groupSize = Math.max(1, Math.round(sorted.length * 0.27));
      const upperSet = new Set(sorted.slice(0, groupSize));
      const lowerSet = new Set(sorted.slice(Math.max(groupSize, sorted.length - groupSize)));

      for (const sub of sorted) {
        for (const [qIdStr, selected] of Object.entries(sub.answers ?? {})) {
          const qId = Number(qIdStr);
          if (!Number.isInteger(qId) || !rel) continue;
          const opts = rel.optsByQ.get(qId) ?? [];
          if (opts.length === 0) continue;
          const correctSet = opts
            .filter((o) => o.isCorrect)
            .map((o) => String(o.id))
            .sort()
            .join('|');
          const pickedSet = (selected ?? []).slice().sort().join('|');
          const isRight = Boolean(correctSet) && pickedSet === correctSet;

          const stat = qPerf.get(qId) ?? {
            total: 0,
            correct: 0,
            upperTotal: 0,
            upperCorrect: 0,
            lowerTotal: 0,
            lowerCorrect: 0,
          };
          stat.total += 1;
          if (isRight) stat.correct += 1;
          if (upperSet.has(sub)) {
            stat.upperTotal += 1;
            if (isRight) stat.upperCorrect += 1;
          }
          if (lowerSet.has(sub)) {
            stat.lowerTotal += 1;
            if (isRight) stat.lowerCorrect += 1;
          }
          qPerf.set(qId, stat);
        }
      }
    }

    let updatedCount = 0;
    for (const [qId, stat] of qPerf.entries()) {
      const correctRate = Math.round((stat.correct / stat.total) * 1000) / 10;
      const upperRate = stat.upperTotal > 0 ? stat.upperCorrect / stat.upperTotal : 0;
      const lowerRate = stat.lowerTotal > 0 ? stat.lowerCorrect / stat.lowerTotal : 0;
      const disc = Math.round((upperRate - lowerRate) * 100) / 100;

      let qualityFlag: 'GOOD' | 'REVIEW' | 'INSUFFICIENT_DATA' = 'INSUFFICIENT_DATA';
      let warningNote: string | null = null;
      const declared = qDiffMap.get(qId);

      if (stat.total >= minSample) {
        if (disc < 0.1) {
          qualityFlag = 'REVIEW';
          warningNote = `Độ phân biệt thấp (${disc}) — nhóm học sinh giỏi và yếu trả lời gần nhau hoặc ngược.`;
        } else if (declared === 'EASY' && correctRate < 40) {
          qualityFlag = 'REVIEW';
          warningNote = `Gắn nhãn "Dễ" nhưng chỉ ${correctRate}% trả lời đúng.`;
        } else if (declared === 'HARD' && correctRate > 85) {
          qualityFlag = 'REVIEW';
          warningNote = `Gắn nhãn "Khó" nhưng tới ${correctRate}% trả lời đúng.`;
        } else {
          qualityFlag = 'GOOD';
        }
      }

      await db
        .insert(questionStats)
        .values({
          questionId: qId,
          timesUsed: stat.total,
          correctRate,
          discriminationIndex: disc,
          qualityFlag,
          warningNote,
          lastCalculated: new Date(),
        })
        .onConflictDoUpdate({
          target: questionStats.questionId,
          set: {
            timesUsed: stat.total,
            correctRate,
            discriminationIndex: disc,
            qualityFlag,
            warningNote,
            lastCalculated: new Date(),
          },
        });
      updatedCount += 1;
    }

    res.json({ ok: true, updatedCount });
  } catch (error) {
    console.error('Item analysis recalc error:', error);
    res.status(500).json({ error: 'Không thể phân tích chất lượng câu hỏi.' });
  }
});

router.get('/teacher/item-analysis', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const rows = await db
      .select({
        questionId: questions.id,
        content: questions.content,
        difficulty: questions.difficulty,
        subjectName: subjects.name,
        chapter: questions.chapter,
        timesUsed: questionStats.timesUsed,
        correctRate: questionStats.correctRate,
        discriminationIndex: questionStats.discriminationIndex,
        qualityFlag: questionStats.qualityFlag,
        warningNote: questionStats.warningNote,
        lastCalculated: questionStats.lastCalculated,
      })
      .from(questions)
      .innerJoin(subjects, eq(questions.subjectId, subjects.id))
      .leftJoin(questionStats, eq(questionStats.questionId, questions.id))
      .where(user.role === 'ADMIN' ? undefined : eq(questions.createdBy, user.id))
      .orderBy(desc(questionStats.timesUsed));

    res.json({ items: rows });
  } catch (error) {
    console.error('Fetch item analysis error:', error);
    res.status(500).json({ error: 'Không thể tải báo cáo chất lượng câu hỏi.' });
  }
});

// ================= MODULE S: Teacher Collaboration (Reviews, Comments, Versions) =================
router.get('/exams/:id/collaboration', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }

    const [reviews, comments, versions] = await Promise.all([
      db
        .select({
          id: examReviews.id,
          status: examReviews.status,
          comment: examReviews.comment,
          reviewedAt: examReviews.reviewedAt,
          reviewerName: users.name,
        })
        .from(examReviews)
        .innerJoin(users, eq(examReviews.reviewerId, users.id))
        .where(eq(examReviews.examId, examId))
        .orderBy(desc(examReviews.reviewedAt)),
      db
        .select({
          id: examComments.id,
          questionId: examComments.questionId,
          content: examComments.content,
          resolved: examComments.resolved,
          createdAt: examComments.createdAt,
          authorName: users.name,
        })
        .from(examComments)
        .innerJoin(users, eq(examComments.authorId, users.id))
        .where(eq(examComments.examId, examId))
        .orderBy(desc(examComments.createdAt)),
      db
        .select({
          id: examVersions.id,
          version: examVersions.version,
          summary: examVersions.summary,
          createdAt: examVersions.createdAt,
          editedByName: users.name,
        })
        .from(examVersions)
        .leftJoin(users, eq(examVersions.editedById, users.id))
        .where(eq(examVersions.examId, examId))
        .orderBy(desc(examVersions.version)),
    ]);

    res.json({
      approvalStatus: exam.approvalStatus,
      version: exam.version,
      reviews,
      comments,
      versions,
    });
  } catch (error) {
    console.error('Fetch exam collaboration error:', error);
    res.status(500).json({ error: 'Không thể tải lịch sử cộng tác đề thi.' });
  }
});

router.post('/exams/:id/comments', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    const schema = z.object({
      questionId: z.coerce.number().int().positive().optional().nullable(),
      content: z.string().trim().min(2, 'Nội dung bình luận quá ngắn').max(1500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Bình luận không hợp lệ.' });
      return;
    }

    const [created] = await db
      .insert(examComments)
      .values({
        examId,
        questionId: parsed.data.questionId ?? null,
        authorId: req.currentUser!.id,
        content: parsed.data.content,
      })
      .returning();

    res.status(201).json({ comment: { ...created, authorName: req.currentUser!.name } });
  } catch (error) {
    console.error('Create exam comment error:', error);
    res.status(500).json({ error: 'Không thể gửi bình luận.' });
  }
});

router.patch('/exams/:id/comments/:commentId/resolve', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const commentId = Number(req.params['commentId']);
    const resolved = Boolean(req.body?.resolved);
    await db
      .update(examComments)
      .set({ resolved })
      .where(eq(examComments.id, commentId));
    res.json({ ok: true, resolved });
  } catch (error) {
    console.error('Resolve comment error:', error);
    res.status(500).json({ error: 'Không thể cập nhật trạng thái bình luận.' });
  }
});

router.post('/exams/:id/reviews', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    const schema = z.object({
      status: z.enum(['APPROVED', 'REJECTED', 'NEEDS_CHANGES']),
      comment: z.string().trim().max(1500).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dữ liệu duyệt đề không hợp lệ.' });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }

    const [review] = await db
      .insert(examReviews)
      .values({
        examId,
        reviewerId: req.currentUser!.id,
        status: parsed.data.status,
        comment: parsed.data.comment || null,
      })
      .returning();

    const mappedStatus =
      parsed.data.status === 'APPROVED'
        ? 'APPROVED'
        : parsed.data.status === 'REJECTED'
          ? 'REJECTED'
          : 'DRAFT';

    await db
      .update(exams)
      .set({
        approvalStatus: mappedStatus,
        approvedById: parsed.data.status === 'APPROVED' ? req.currentUser!.id : exam.approvedById,
        approvalNote: parsed.data.comment || exam.approvalNote,
      })
      .where(eq(exams.id, examId));

    // Notify exam owner
    await db.insert(notifications).values({
      userId: exam.teacherId,
      type: 'EXAM_REVIEW',
      title: `Kết quả duyệt đề "${exam.title}"`,
      body:
        parsed.data.status === 'APPROVED'
          ? `${req.currentUser!.name} đã duyệt đề thi.`
          : parsed.data.status === 'NEEDS_CHANGES'
            ? `${req.currentUser!.name} yêu cầu chỉnh sửa đề thi: ${parsed.data.comment || 'Xem chi tiết.'}`
            : `${req.currentUser!.name} đã từ chối đề thi: ${parsed.data.comment || ''}`,
      linkUrl: `/teacher/exams/${examId}/edit`,
    });

    await db.insert(activityLogs).values({
      userId: req.currentUser!.id,
      userEmail: req.currentUser!.email,
      action: 'REVIEW_EXAM',
      detail: `Duyệt đề "${exam.title}" -> ${parsed.data.status}`,
    });

    res.status(201).json({ review: { ...review, reviewerName: req.currentUser!.name }, approvalStatus: mappedStatus });
  } catch (error) {
    console.error('Review exam error:', error);
    res.status(500).json({ error: 'Không thể lưu kết quả duyệt đề.' });
  }
});

router.post('/exams/:id/versions', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }
    const eqRows = await db.select().from(examQuestions).where(eq(examQuestions.examId, examId));
    const nextVer = (exam.version ?? 1) + 1;

    await db.transaction(async (tx) => {
      await tx.insert(examVersions).values({
        examId,
        version: nextVer,
        editedById: req.currentUser!.id,
        summary: String(req.body?.summary || `Lưu phiên bản v${nextVer}`).slice(0, 200),
        snapshot: {
          title: exam.title,
          description: exam.description,
          duration: exam.duration,
          maxAttempts: exam.maxAttempts,
          questionIds: eqRows.sort((a, b) => a.order - b.order).map((r) => r.questionId),
        },
      });
      await tx.update(exams).set({ version: nextVer }).where(eq(exams.id, examId));
    });

    res.status(201).json({ ok: true, version: nextVer });
  } catch (error) {
    console.error('Save exam version error:', error);
    res.status(500).json({ error: 'Không thể lưu mốc phiên bản đề thi.' });
  }
});

router.post('/exams/:id/versions/:versionId/restore', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    const versionId = Number(req.params['versionId']);
    const [ver] = await db
      .select()
      .from(examVersions)
      .where(and(eq(examVersions.id, versionId), eq(examVersions.examId, examId)))
      .limit(1);
    if (!ver) {
      res.status(404).json({ error: 'Không tìm thấy phiên bản này.' });
      return;
    }

    const snap = ver.snapshot as {
      title?: string;
      description?: string | null;
      duration?: number;
      maxAttempts?: number;
      questionIds?: number[];
    };

    await db.transaction(async (tx) => {
      await tx
        .update(exams)
        .set({
          ...(snap.title ? { title: snap.title } : {}),
          ...(snap.description !== undefined ? { description: snap.description } : {}),
          ...(snap.duration ? { duration: snap.duration } : {}),
          ...(snap.maxAttempts ? { maxAttempts: snap.maxAttempts } : {}),
          ...(Array.isArray(snap.questionIds) ? { totalQuestions: snap.questionIds.length } : {}),
        })
        .where(eq(exams.id, examId));

      if (Array.isArray(snap.questionIds) && snap.questionIds.length > 0) {
        const found = await tx
          .select({ id: questions.id })
          .from(questions)
          .where(inArray(questions.id, snap.questionIds));
        const validSet = new Set(found.map((f) => f.id));
        const validIds = snap.questionIds.filter((qId) => validSet.has(qId));
        await tx.delete(examQuestions).where(eq(examQuestions.examId, examId));
        if (validIds.length > 0) {
          await tx.insert(examQuestions).values(
            validIds.map((qId, idx) => ({ examId, questionId: qId, order: idx, points: 1 })),
          );
        }
      }
    });

    await db.insert(activityLogs).values({
      userId: req.currentUser!.id,
      userEmail: req.currentUser!.email,
      action: 'RESTORE_EXAM_VERSION',
      detail: `Khôi phục đề #${examId} về phiên bản v${ver.version}`,
    });

    res.json({ ok: true, restoredVersion: ver.version });
  } catch (error) {
    console.error('Restore exam version error:', error);
    res.status(500).json({ error: 'Không thể khôi phục phiên bản đề thi.' });
  }
});

export default router;
