import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  examQuestions,
  exams,
  examVariants,
  guestSubmitters,
  proctoringEvents,
  questions,
  submissions,
  users,
} from '../db/schema.ts';
import { loadQuestionRelations } from '../lib/question-loader.ts';
import { optionalAuth, requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import {
  computeTrustScore,
  generateExamVariantsPayload,
  isViolationEvent,
  normalizeProctoringConfig,
} from '../utils/examLogic.ts';

const router = Router();

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const PROCTORING_DIR = path.resolve(UPLOADS_DIR, 'proctoring');

function ensureProctoringDir(): void {
  if (!fs.existsSync(PROCTORING_DIR)) {
    fs.mkdirSync(PROCTORING_DIR, { recursive: true });
  }
}

async function verifySubmissionAccessForProctoring(
  req: AuthRequest,
  sub: typeof submissions.$inferSelect,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const user = req.currentUser;
  if (user && sub.studentId === user.id) {
    return { ok: true };
  }
  if (sub.guestSubmitterId) {
    const guestToken = req.get('x-guest-token')?.trim();
    if (!guestToken) {
      return { ok: false, status: 401, error: 'Thiếu mã xác thực phiên làm bài.' };
    }
    const [guest] = await db
      .select()
      .from(guestSubmitters)
      .where(eq(guestSubmitters.id, sub.guestSubmitterId))
      .limit(1);
    if (!guest || guest.guestToken !== guestToken) {
      return { ok: false, status: 403, error: 'Không có quyền truy cập phiên giám sát.' };
    }
    return { ok: true };
  }
  if (!user) {
    return { ok: false, status: 401, error: 'Yêu cầu đăng nhập.' };
  }
  return { ok: false, status: 403, error: 'Không có quyền truy cập bài làm này.' };
}

const generateVariantsSchema = z.object({
  count: z.coerce.number().int().min(1).max(20).default(4),
  startCode: z.coerce.number().int().min(100).max(999).default(101),
});

router.get(
  '/exams/:id/variants',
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
        res.status(403).json({ error: 'Không có quyền xem mã đề của đề thi này.' });
        return;
      }

      const variants = await db
        .select()
        .from(examVariants)
        .where(eq(examVariants.examId, examId))
        .orderBy(examVariants.code, examVariants.id);

      const eqRows = await db
        .select({
          questionId: examQuestions.questionId,
          order: examQuestions.order,
          points: examQuestions.points,
          section: examQuestions.section,
          content: questions.content,
          type: questions.type,
          difficulty: questions.difficulty,
        })
        .from(examQuestions)
        .innerJoin(questions, eq(examQuestions.questionId, questions.id))
        .where(eq(examQuestions.examId, examId))
        .orderBy(examQuestions.order, examQuestions.id);

      const { optsByQ, stmtsByQ, pairsByQ, hotspotsByQ } = await loadQuestionRelations(
        eqRows.map((q) => q.questionId),
      );
      const qMap = new Map(
        eqRows.map((q) => [
          q.questionId,
          {
            ...q,
            options: optsByQ.get(q.questionId) ?? [],
            statements: stmtsByQ.get(q.questionId) ?? [],
            matchingPairs: pairsByQ.get(q.questionId) ?? [],
            hotspots: hotspotsByQ.get(q.questionId) ?? [],
          },
        ]),
      );

      res.json({
        exam: {
          id: exam.id,
          title: exam.title,
          duration: exam.duration,
          shuffleMode: exam.shuffleMode,
          totalQuestions: eqRows.length,
        },
        variants: variants.map((v) => ({
          id: v.id,
          code: v.code,
          createdAt: v.createdAt,
          questions: v.questionOrder
            .map((entry, idx) => {
              const q = qMap.get(entry.questionId);
              if (!q) return null;
              const optMap = new Map(q.options.map((o) => [o.id, o]));
              const orderedOpts =
                entry.optionOrder.length > 0
                  ? entry.optionOrder
                      .map((id) => optMap.get(id))
                      .filter((o): o is NonNullable<typeof o> => Boolean(o))
                  : q.options;
              return {
                index: idx + 1,
                questionId: q.questionId,
                content: q.content,
                type: q.type,
                difficulty: q.difficulty,
                section: q.section,
                points: q.points,
                options: orderedOpts,
                statements: q.statements,
                matchingPairs: q.matchingPairs,
                hotspots: q.hotspots,
              };
            })
            .filter(Boolean),
        })),
      });
    } catch (error) {
      console.error('List variants error:', error);
      res.status(500).json({ error: 'Không thể tải danh sách mã đề.' });
    }
  },
);

router.post(
  '/exams/:id/variants',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const examId = Number(req.params['id']);
      if (!Number.isFinite(examId)) {
        res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
        return;
      }

      const parsed = generateVariantsSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Tham số không hợp lệ.' });
        return;
      }

      const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
      if (!exam) {
        res.status(404).json({ error: 'Không tìm thấy đề thi.' });
        return;
      }
      if (req.currentUser!.role !== 'ADMIN' && exam.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Không có quyền sinh mã đề cho đề thi này.' });
        return;
      }

      const eqRows = await db
        .select({
          questionId: examQuestions.questionId,
          order: examQuestions.order,
          section: examQuestions.section,
          groupId: examQuestions.groupId,
          type: questions.type,
        })
        .from(examQuestions)
        .innerJoin(questions, eq(examQuestions.questionId, questions.id))
        .where(eq(examQuestions.examId, examId))
        .orderBy(examQuestions.order, examQuestions.id);

      if (eqRows.length === 0) {
        res.status(400).json({ error: 'Đề thi chưa có câu hỏi để trộn mã đề.' });
        return;
      }

      const { optsByQ } = await loadQuestionRelations(eqRows.map((q) => q.questionId));
      const items = eqRows.map((q) => ({
        questionId: q.questionId,
        order: q.order,
        section: q.section,
        groupId: q.groupId,
        optionIds:
          q.type === 'SINGLE_CHOICE' || q.type === 'MULTI_CHOICE'
            ? (optsByQ.get(q.questionId) ?? []).map((o) => o.id)
            : [],
      }));

      const generated = generateExamVariantsPayload(items, {
        count: parsed.data.count,
        startCode: parsed.data.startCode,
        shuffleQuestions: true,
        shuffleOptions: exam.shuffleOptions,
        shuffleMode: exam.shuffleMode === 'FIXED_VARIANTS' ? 'FULL' : exam.shuffleMode,
      });

      await db.delete(examVariants).where(eq(examVariants.examId, examId));
      const inserted = await db
        .insert(examVariants)
        .values(
          generated.map((g) => ({
            examId,
            code: g.code,
            questionOrder: g.questionOrder,
          })),
        )
        .returning();

      if (exam.shuffleMode !== 'FIXED_VARIANTS') {
        await db.update(exams).set({ shuffleMode: 'FIXED_VARIANTS' }).where(eq(exams.id, examId));
      }

      res.status(201).json({ variants: inserted });
    } catch (error) {
      console.error('Generate variants error:', error);
      res.status(500).json({ error: 'Không thể tạo bộ mã đề cố định.' });
    }
  },
);

const proctoringEventSchema = z.object({
  type: z.enum([
    'TAB_SWITCH',
    'FULLSCREEN_EXIT',
    'COPY_ATTEMPT',
    'MULTIPLE_DEVICE',
    'CAMERA_SNAPSHOT',
    'FACE_NOT_DETECTED',
    'MIC_ANOMALY',
  ]),
  snapshotDataUrl: z.string().max(1_500_000).optional().nullable(),
  metadata: z.record(z.string(), z.unknown()).optional().nullable(),
});

router.post('/submissions/:id/proctoring-events', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const subId = Number(req.params['id']);
    if (!Number.isFinite(subId)) {
      res.status(400).json({ error: 'ID bài làm không hợp lệ.' });
      return;
    }

    const parsed = proctoringEventSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Dữ liệu sự kiện giám sát không hợp lệ.' });
      return;
    }

    const [sub] = await db.select().from(submissions).where(eq(submissions.id, subId)).limit(1);
    if (!sub) {
      res.status(404).json({ error: 'Không tìm thấy bài làm.' });
      return;
    }

    const access = await verifySubmissionAccessForProctoring(req, sub);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    let snapshotUrl: string | null = null;
    if (parsed.data.snapshotDataUrl) {
      const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(
        parsed.data.snapshotDataUrl,
      );
      if (match) {
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
        const buffer = Buffer.from(match[2], 'base64');
        if (buffer.length <= 1024 * 1024) {
          ensureProctoringDir();
          const fileName = `sub-${sub.id}-${crypto.randomUUID()}.${ext}`;
          const resolved = path.resolve(PROCTORING_DIR, fileName);
          if (resolved.startsWith(PROCTORING_DIR + path.sep)) {
            fs.writeFileSync(resolved, buffer);
            snapshotUrl = `/uploads/proctoring/${fileName}`;
          }
        }
      }
    }

    const [ev] = await db
      .insert(proctoringEvents)
      .values({
        submissionId: sub.id,
        type: parsed.data.type,
        snapshotUrl,
        metadata: parsed.data.metadata ?? null,
      })
      .returning();

    const isViol = isViolationEvent(parsed.data.type);
    const nextTabCount =
      parsed.data.type === 'TAB_SWITCH' ? sub.tabSwitchCount + 1 : sub.tabSwitchCount;
    const nextViolCount = isViol
      ? sub.proctoringViolationCount + 1
      : sub.proctoringViolationCount;

    if (isViol) {
      await db
        .update(submissions)
        .set({
          tabSwitchCount: nextTabCount,
          proctoringViolationCount: nextViolCount,
        })
        .where(eq(submissions.id, sub.id));
    }

    const [exam] = await db.select().from(exams).where(eq(exams.id, sub.examId)).limit(1);
    const cfg = normalizeProctoringConfig(exam?.proctoringConfig);
    const allEvents = await db
      .select({ type: proctoringEvents.type })
      .from(proctoringEvents)
      .where(eq(proctoringEvents.submissionId, sub.id));

    const trustScore = computeTrustScore(allEvents);
    let actionSuggested: 'NONE' | 'WARN' | 'AUTO_SUBMIT' = 'NONE';
    if (exam?.proctoringEnabled && isViol) {
      if (cfg.violationAction === 'AUTO_SUBMIT' && nextViolCount >= cfg.maxViolationsBeforeSubmit) {
        actionSuggested = 'AUTO_SUBMIT';
      } else if (cfg.violationAction === 'WARN' || cfg.violationAction === 'AUTO_SUBMIT') {
        actionSuggested = 'WARN';
      }
    }

    res.status(201).json({
      event: ev,
      violationCount: nextViolCount,
      tabSwitchCount: nextTabCount,
      trustScore,
      actionSuggested,
    });
  } catch (error) {
    console.error('Log proctoring event error:', error);
    res.status(500).json({ error: 'Không thể ghi nhận sự kiện giám sát.' });
  }
});

router.get(
  '/exams/:id/proctoring-report',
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
        res.status(403).json({ error: 'Bạn không có quyền xem báo cáo giám sát đề thi này.' });
        return;
      }

      const subRows = await db
        .select({
          id: submissions.id,
          studentId: submissions.studentId,
          guestName: guestSubmitters.name,
          guestClass: guestSubmitters.className,
          userName: users.name,
          userEmail: users.email,
          score: submissions.score,
          status: submissions.status,
          tabSwitchCount: submissions.tabSwitchCount,
          proctoringViolationCount: submissions.proctoringViolationCount,
          startedAt: submissions.startedAt,
          submittedAt: submissions.submittedAt,
        })
        .from(submissions)
        .leftJoin(users, eq(submissions.studentId, users.id))
        .leftJoin(guestSubmitters, eq(submissions.guestSubmitterId, guestSubmitters.id))
        .where(eq(submissions.examId, examId))
        .orderBy(desc(submissions.id));

      const subIds = subRows.map((s) => s.id);
      const events = subIds.length
        ? await db
            .select()
            .from(proctoringEvents)
            .where(inArray(proctoringEvents.submissionId, subIds))
            .orderBy(desc(proctoringEvents.timestamp), desc(proctoringEvents.id))
        : [];

      const eventsBySub = new Map<number, (typeof proctoringEvents.$inferSelect)[]>();
      for (const ev of events) {
        const list = eventsBySub.get(ev.submissionId) ?? [];
        list.push(ev);
        eventsBySub.set(ev.submissionId, list);
      }

      const sessions = subRows.map((s) => {
        const subEvents = eventsBySub.get(s.id) ?? [];
        const trustScore = computeTrustScore(subEvents);
        const violationCount = Math.max(
          s.proctoringViolationCount,
          subEvents.filter((e) => isViolationEvent(e.type)).length,
        );
        const snapshotCount = subEvents.filter((e) => e.snapshotUrl).length;
        const abnormal = trustScore < 85 || violationCount >= 2;
        return {
          submissionId: s.id,
          studentName: s.userName || s.guestName || 'Thí sinh tự do',
          studentEmail: s.userEmail || (s.guestClass ? `Khách · ${s.guestClass}` : 'Khách tự do'),
          score: s.score,
          status: s.status,
          tabSwitchCount: s.tabSwitchCount,
          violationCount,
          snapshotCount,
          trustScore,
          abnormal,
          startedAt: s.startedAt,
          submittedAt: s.submittedAt,
          events: subEvents,
        };
      });

      const abnormalCount = sessions.filter((s) => s.abnormal).length;
      const avgTrustScore =
        sessions.length > 0
          ? Math.round(sessions.reduce((acc, s) => acc + s.trustScore, 0) / sessions.length)
          : 100;

      res.json({
        exam: {
          id: exam.id,
          title: exam.title,
          proctoringEnabled: exam.proctoringEnabled,
          proctoringConfig: normalizeProctoringConfig(exam.proctoringConfig),
        },
        summary: {
          totalSessions: sessions.length,
          abnormalCount,
          avgTrustScore,
          totalEvents: events.length,
        },
        sessions,
      });
    } catch (error) {
      console.error('Proctoring report error:', error);
      res.status(500).json({ error: 'Không thể tải báo cáo giám sát.' });
    }
  },
);

export default router;
