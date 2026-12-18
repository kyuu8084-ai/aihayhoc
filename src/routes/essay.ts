import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  classMembers,
  essaySubmissions,
  exams,
  guestSubmitters,
  notifications,
  parentLinks,
  subjects,
  users,
} from '../db/schema.ts';
import { gradeHandwrittenEssayWithGemini } from '../lib/gemini.ts';
import { optionalAuth, requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { getExamAvailability } from '../utils/examLogic.ts';

const router = Router();

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const ESSAYS_DIR = path.resolve(UPLOADS_DIR, 'essays');
const ESSAYS_ANNOTATED_DIR = path.resolve(ESSAYS_DIR, 'annotated');

function ensureEssayDirs(): void {
  if (!fs.existsSync(ESSAYS_DIR)) {
    fs.mkdirSync(ESSAYS_DIR, { recursive: true });
  }
  if (!fs.existsSync(ESSAYS_ANNOTATED_DIR)) {
    fs.mkdirSync(ESSAYS_ANNOTATED_DIR, { recursive: true });
  }
}

function saveBase64ImageSafely(
  dataUrl: string,
  targetDir: string,
  publicPrefix: string,
  maxBytes = 5 * 1024 * 1024,
): string | null {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > maxBytes) return null;
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const resolved = path.resolve(targetDir, fileName);
  if (!resolved.startsWith(targetDir + path.sep)) return null;
  fs.writeFileSync(resolved, buffer);
  return `${publicPrefix}/${fileName}`;
}

function loadEssayImageBufferSafely(urlPath: string): { mimeType: string; base64Data: string } | null {
  const cleanRel = urlPath.replace(/^\/+/, '');
  const resolved = path.resolve(process.cwd(), cleanRel);
  if (!resolved.startsWith(ESSAYS_DIR + path.sep) && !resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) return null;
  const ext = path.extname(resolved).toLowerCase();
  const mimeType =
    ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  const buf = fs.readFileSync(resolved);
  return { mimeType, base64Data: buf.toString('base64') };
}

router.post('/uploads/essay-page', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const guestToken = req.get('x-guest-token')?.trim();
    if (!req.currentUser && !guestToken) {
      res.status(401).json({ error: 'Yêu cầu đăng nhập hoặc mã phiên thi để tải bài tự luận.' });
      return;
    }
    if (!req.currentUser && guestToken) {
      const [guest] = await db
        .select({ id: guestSubmitters.id })
        .from(guestSubmitters)
        .where(eq(guestSubmitters.guestToken, guestToken))
        .limit(1);
      if (!guest) {
        res.status(403).json({ error: 'Phiên thí sinh không hợp lệ.' });
        return;
      }
    }

    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    if (!dataUrl) {
      res.status(400).json({ error: 'Thiếu dữ liệu ảnh.' });
      return;
    }

    ensureEssayDirs();
    const url = saveBase64ImageSafely(dataUrl, ESSAYS_DIR, '/uploads/essays', 5 * 1024 * 1024);
    if (!url) {
      res.status(400).json({ error: 'Ảnh không hợp lệ hoặc vượt quá 5MB (PNG/JPG/WEBP).' });
      return;
    }
    res.status(201).json({ url });
  } catch (error) {
    console.error('Upload essay page error:', error);
    res.status(500).json({ error: 'Không thể tải trang bài làm lên.' });
  }
});

const submitEssaySchema = z.object({
  pageImages: z
    .array(z.string().trim().min(1))
    .min(1, 'Cần ít nhất 1 ảnh bài làm tự luận')
    .max(15, 'Tối đa 15 trang ảnh mỗi bài nộp'),
});

router.post('/exams/:id/essay/submit', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    if (!Number.isFinite(examId)) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }

    const parsed = submitEssaySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dữ liệu bài nộp không hợp lệ.' });
      return;
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    if (!exam || exam.examFormat !== 'ESSAY') {
      res.status(404).json({ error: 'Không tìm thấy đề thi tự luận.' });
      return;
    }

    const availability = getExamAvailability(exam);
    if (availability === 'UPCOMING') {
      res.status(403).json({ error: 'Đề thi chưa mở để nộp bài.' });
      return;
    }
    if (availability === 'CLOSED') {
      res.status(403).json({ error: 'Đề thi đã hết hạn nộp bài.' });
      return;
    }

    const sanitizedUrls = parsed.data.pageImages.filter(
      (u) => u.startsWith('/uploads/essays/') && !u.includes('..'),
    );
    if (sanitizedUrls.length === 0) {
      res.status(400).json({ error: 'Đường dẫn ảnh bài làm không hợp lệ.' });
      return;
    }

    let studentId: number | null = null;
    let guestSubmitterId: number | null = null;

    if (req.currentUser) {
      studentId = req.currentUser.id;
      const requiredClasses = [
        ...(exam.classId ? [exam.classId] : []),
        ...(Array.isArray(exam.targetClassIds) ? exam.targetClassIds : []),
      ];
      if (req.currentUser.role === 'STUDENT' && requiredClasses.length > 0) {
        const [member] = await db
          .select()
          .from(classMembers)
          .where(
            and(
              inArray(classMembers.classId, requiredClasses),
              eq(classMembers.userId, req.currentUser.id),
            ),
          )
          .limit(1);
        if (!member) {
          res.status(403).json({ error: 'Bạn chưa tham gia lớp học của đề thi này.' });
          return;
        }
      }
    } else {
      const guestToken = req.get('x-guest-token')?.trim();
      if (!guestToken || exam.accessMode !== 'PUBLIC') {
        res.status(401).json({ error: 'Vui lòng đăng nhập để nộp bài tự luận.' });
        return;
      }
      const [guest] = await db
        .select()
        .from(guestSubmitters)
        .where(and(eq(guestSubmitters.guestToken, guestToken), eq(guestSubmitters.examId, examId)))
        .limit(1);
      if (!guest) {
        res.status(403).json({ error: 'Không tìm thấy thông tin thí sinh.' });
        return;
      }
      guestSubmitterId = guest.id;
    }

    const [created] = await db
      .insert(essaySubmissions)
      .values({
        examId,
        studentId,
        guestSubmitterId,
        pageImages: sanitizedUrls,
        status: 'PENDING_REVIEW',
      })
      .returning();

    res.status(201).json({ essaySubmission: created });
  } catch (error) {
    console.error('Submit essay error:', error);
    res.status(500).json({ error: 'Không thể nộp bài tự luận.' });
  }
});

router.get('/exams/:id/essay/my-submission', optionalAuth, async (req: AuthRequest, res) => {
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
        description: exams.description,
        subjectName: subjects.name,
        examFormat: exams.examFormat,
        essayPrompt: exams.essayPrompt,
        essayAttachmentUrl: exams.essayAttachmentUrl,
        essayRubric: exams.essayRubric,
        essayMaxScore: exams.essayMaxScore,
        openAt: exams.openAt,
        closeAt: exams.closeAt,
      })
      .from(exams)
      .innerJoin(subjects, eq(exams.subjectId, subjects.id))
      .where(eq(exams.id, examId))
      .limit(1);

    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }

    let latestSubmission: typeof essaySubmissions.$inferSelect | null = null;
    if (req.currentUser) {
      const [row] = await db
        .select()
        .from(essaySubmissions)
        .where(
          and(
            eq(essaySubmissions.examId, examId),
            eq(essaySubmissions.studentId, req.currentUser.id),
          ),
        )
        .orderBy(desc(essaySubmissions.id))
        .limit(1);
      latestSubmission = row ?? null;
    } else {
      const guestToken = req.get('x-guest-token')?.trim();
      if (guestToken) {
        const [guest] = await db
          .select()
          .from(guestSubmitters)
          .where(and(eq(guestSubmitters.guestToken, guestToken), eq(guestSubmitters.examId, examId)))
          .limit(1);
        if (guest) {
          const [row] = await db
            .select()
            .from(essaySubmissions)
            .where(
              and(
                eq(essaySubmissions.examId, examId),
                eq(essaySubmissions.guestSubmitterId, guest.id),
              ),
            )
            .orderBy(desc(essaySubmissions.id))
            .limit(1);
          latestSubmission = row ?? null;
        }
      }
    }

    res.json({
      exam: {
        ...exam,
        availability: getExamAvailability(exam),
      },
      essaySubmission: latestSubmission,
    });
  } catch (error) {
    console.error('Get my essay submission error:', error);
    res.status(500).json({ error: 'Không thể tải bài tự luận.' });
  }
});

router.get(
  '/exams/:id/essay-submissions',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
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
      if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Bạn không có quyền chấm bài cho đề thi này.' });
        return;
      }

      const rows = await db
        .select({
          id: essaySubmissions.id,
          examId: essaySubmissions.examId,
          studentId: essaySubmissions.studentId,
          guestSubmitterId: essaySubmissions.guestSubmitterId,
          studentName: users.name,
          studentEmail: users.email,
          guestName: guestSubmitters.name,
          guestClass: guestSubmitters.className,
          pageImages: essaySubmissions.pageImages,
          ocrText: essaySubmissions.ocrText,
          aiSuggestedScore: essaySubmissions.aiSuggestedScore,
          aiSuggestedFeedback: essaySubmissions.aiSuggestedFeedback,
          aiRubricBreakdown: essaySubmissions.aiRubricBreakdown,
          teacherScore: essaySubmissions.teacherScore,
          teacherFeedback: essaySubmissions.teacherFeedback,
          teacherRubricScores: essaySubmissions.teacherRubricScores,
          annotatedImages: essaySubmissions.annotatedImages,
          status: essaySubmissions.status,
          submittedAt: essaySubmissions.submittedAt,
          gradedAt: essaySubmissions.gradedAt,
        })
        .from(essaySubmissions)
        .leftJoin(users, eq(essaySubmissions.studentId, users.id))
        .leftJoin(guestSubmitters, eq(essaySubmissions.guestSubmitterId, guestSubmitters.id))
        .where(eq(essaySubmissions.examId, examId))
        .orderBy(desc(essaySubmissions.id));

      res.json({
        exam: {
          id: exam.id,
          title: exam.title,
          essayPrompt: exam.essayPrompt,
          essayAttachmentUrl: exam.essayAttachmentUrl,
          essaySampleAnswer: exam.essaySampleAnswer,
          essayRubric: exam.essayRubric ?? [],
          essayMaxScore: exam.essayMaxScore,
        },
        submissions: rows.map((r) => ({
          ...r,
          displayName: r.studentName || r.guestName || 'Thí sinh tự do',
          displaySubtitle:
            r.studentEmail || (r.guestClass ? `Khách · ${r.guestClass}` : 'Khách tự do'),
        })),
      });
    } catch (error) {
      console.error('List essay submissions error:', error);
      res.status(500).json({ error: 'Không thể tải danh sách bài tự luận.' });
    }
  },
);

router.post(
  '/essay-submissions/:id/ai-grade',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const subId = Number(req.params['id']);
      if (!Number.isFinite(subId)) {
        res.status(400).json({ error: 'ID bài nộp không hợp lệ.' });
        return;
      }

      const [sub] = await db
        .select()
        .from(essaySubmissions)
        .where(eq(essaySubmissions.id, subId))
        .limit(1);
      if (!sub) {
        res.status(404).json({ error: 'Không tìm thấy bài nộp tự luận.' });
        return;
      }

      const [exam] = await db.select().from(exams).where(eq(exams.id, sub.examId)).limit(1);
      if (!exam) {
        res.status(404).json({ error: 'Không tìm thấy đề thi.' });
        return;
      }
      if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Bạn không có quyền chấm bài thi này.' });
        return;
      }

      const imageBuffers = sub.pageImages
        .map((url) => loadEssayImageBufferSafely(url))
        .filter((img): img is NonNullable<typeof img> => Boolean(img));

      if (imageBuffers.length === 0) {
        res.status(400).json({ error: 'Không tìm thấy ảnh hợp lệ trên máy chủ để AI nhận diện.' });
        return;
      }

      await db
        .update(essaySubmissions)
        .set({ status: 'AI_PROCESSING' })
        .where(eq(essaySubmissions.id, subId));

      const aiResult = await gradeHandwrittenEssayWithGemini({
        images: imageBuffers,
        essayPrompt: exam.essayPrompt || exam.title,
        sampleAnswer: exam.essaySampleAnswer,
        rubric: exam.essayRubric ?? [],
        maxScore: exam.essayMaxScore || 10,
      });

      const [updated] = await db
        .update(essaySubmissions)
        .set({
          ocrText: aiResult.ocrText,
          aiSuggestedScore: aiResult.suggestedScore,
          aiSuggestedFeedback: aiResult.suggestedFeedback,
          aiRubricBreakdown: aiResult.rubricBreakdown,
          status: sub.teacherScore !== null ? 'GRADED' : 'PENDING_REVIEW',
        })
        .where(eq(essaySubmissions.id, subId))
        .returning();

      res.json({ essaySubmission: updated });
    } catch (error) {
      console.error('AI essay grading error:', error);
      await db
        .update(essaySubmissions)
        .set({ status: 'PENDING_REVIEW' })
        .where(eq(essaySubmissions.id, Number(req.params['id'])));
      res.status(500).json({
        error:
          error instanceof Error ? error.message : 'Không thể chạy AI OCR chấm bài tự luận.',
      });
    }
  },
);

const gradeEssaySchema = z.object({
  teacherScore: z.coerce.number().min(0).max(100),
  teacherFeedback: z.string().trim().max(4000).optional().nullable(),
  teacherRubricScores: z.record(z.string(), z.coerce.number().min(0).max(100)).optional().nullable(),
  annotatedPageDataUrls: z.record(z.string(), z.string()).optional().nullable(),
  publish: z.boolean().default(true),
});

router.patch(
  '/essay-submissions/:id/grade',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const subId = Number(req.params['id']);
      if (!Number.isFinite(subId)) {
        res.status(400).json({ error: 'ID bài nộp không hợp lệ.' });
        return;
      }

      const parsed = gradeEssaySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Điểm hoặc nhận xét không hợp lệ.' });
        return;
      }

      const [sub] = await db
        .select()
        .from(essaySubmissions)
        .where(eq(essaySubmissions.id, subId))
        .limit(1);
      if (!sub) {
        res.status(404).json({ error: 'Không tìm thấy bài nộp.' });
        return;
      }

      const [exam] = await db.select().from(exams).where(eq(exams.id, sub.examId)).limit(1);
      if (!exam) {
        res.status(404).json({ error: 'Không tìm thấy đề thi.' });
        return;
      }
      if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Bạn không có quyền chấm bài thi này.' });
        return;
      }

      const nextAnnotated: Record<string, string> = { ...(sub.annotatedImages ?? {}) };
      if (parsed.data.annotatedPageDataUrls) {
        ensureEssayDirs();
        for (const [pageIdx, dataUrl] of Object.entries(parsed.data.annotatedPageDataUrls)) {
          if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
            const saved = saveBase64ImageSafely(
              dataUrl,
              ESSAYS_ANNOTATED_DIR,
              '/uploads/essays/annotated',
              5 * 1024 * 1024,
            );
            if (saved) nextAnnotated[pageIdx] = saved;
          }
        }
      }

      const boundedScore = Math.max(
        0,
        Math.min(exam.essayMaxScore || 10, parsed.data.teacherScore),
      );
      const isPublished = parsed.data.publish;

      const [updated] = await db
        .update(essaySubmissions)
        .set({
          teacherScore: boundedScore,
          teacherFeedback: parsed.data.teacherFeedback ?? null,
          teacherRubricScores: parsed.data.teacherRubricScores ?? null,
          annotatedImages: Object.keys(nextAnnotated).length > 0 ? nextAnnotated : null,
          status: isPublished ? 'GRADED' : 'PENDING_REVIEW',
          gradedAt: isPublished ? new Date() : sub.gradedAt,
        })
        .where(eq(essaySubmissions.id, subId))
        .returning();

      // Notify student & approved parents when teacher publishes essay grade
      if (isPublished && sub.studentId) {
        const [studentRow] = await db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(eq(users.id, sub.studentId))
          .limit(1);

        const notifRows: (typeof notifications.$inferInsert)[] = [
          {
            userId: sub.studentId,
            title: `Đã có điểm bài tự luận: ${exam.title}`,
            body: `Giáo viên đã chấm và công bố điểm ${boundedScore}/${exam.essayMaxScore || 10}.`,
            linkUrl: `/exam/${exam.id}/essay`,
          },
        ];

        const approvedParents = await db
          .select({ parentId: parentLinks.parentId })
          .from(parentLinks)
          .where(
            and(
              eq(parentLinks.studentId, sub.studentId),
              eq(parentLinks.status, 'APPROVED'),
            ),
          );

        for (const p of approvedParents) {
          if (p.parentId) {
            notifRows.push({
              userId: p.parentId,
              title: `${studentRow?.name || 'Con của bạn'} vừa có điểm tự luận`,
              body: `Bài "${exam.title}" đạt ${boundedScore}/${exam.essayMaxScore || 10} điểm.`,
              linkUrl: `/parent/dashboard?studentId=${sub.studentId}`,
            });
          }
        }

        await db.insert(notifications).values(notifRows);
      }

      res.json({ essaySubmission: updated });
    } catch (error) {
      console.error('Grade essay error:', error);
      res.status(500).json({ error: 'Không thể lưu điểm bài tự luận.' });
    }
  },
);

export default router;
