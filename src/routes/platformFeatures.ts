import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  activityLogs,
  classes,
  classMembers,
  exams,
  notifications,
  proctoringDisputeHolds,
  proctoringEvents,
  questions,
  studentBadges,
  studentGamification,
  studentMastery,
  subjects,
  submissions,
  users,
} from '../db/schema.ts';
import { buildExamIcsContent, escapeGift, escapeXml } from '../lib/adaptive.ts';
import { loadQuestionRelations } from '../lib/question-loader.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';

const router = Router();

// ================= MODULE Q: Notifications, Reminders & ICS Calendar =================
router.get('/exams/:id/calendar.ics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const examId = Number(req.params['id']);
    const [exam] = await db.select().from(exams).where(eq(exams.id, examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi.' });
      return;
    }

    const startAt = exam.openAt ? new Date(exam.openAt) : new Date(Date.now() + 3600 * 1000);
    const endAt = exam.closeAt
      ? new Date(exam.closeAt)
      : new Date(startAt.getTime() + (exam.duration || 45) * 60 * 1000);

    const ics = buildExamIcsContent({
      examId: exam.id,
      title: `[OnThi247] ${exam.title}`,
      description: exam.description,
      startAt,
      endAt,
      url: exam.examCode ? `/exam/${exam.examCode}/intro` : `/exam/${exam.id}/intro`,
    });

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="onthi247-exam-${exam.id}.ics"`);
    res.send(ics);
  } catch (error) {
    console.error('ICS export error:', error);
    res.status(500).json({ error: 'Không thể xuất lịch .ics.' });
  }
});

router.post('/notifications/broadcast', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      classId: z.coerce.number().int().positive().optional().nullable(),
      targetUserId: z.coerce.number().int().positive().optional().nullable(),
      title: z.string().trim().min(2, 'Tiêu đề thông báo tối thiểu 2 ký tự').max(180),
      body: z.string().trim().min(2, 'Nội dung thông báo tối thiểu 2 ký tự').max(1000),
      linkUrl: z.string().trim().max(300).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu thông báo không hợp lệ.' });
      return;
    }

    const { classId, targetUserId, title, body, linkUrl } = parsed.data;
    const safeLink =
      linkUrl && (linkUrl.startsWith('/') || linkUrl.startsWith('https://')) ? linkUrl : null;

    let recipients: number[] = [];
    if (targetUserId) {
      recipients = [targetUserId];
    } else if (classId) {
      const [cls] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
      if (!cls) {
        res.status(404).json({ error: 'Không tìm thấy lớp học.' });
        return;
      }
      if (req.currentUser!.role !== 'ADMIN' && cls.teacherId !== req.currentUser!.id) {
        res.status(403).json({ error: 'Bạn không có quyền gửi thông báo tới lớp này.' });
        return;
      }
      const members = await db
        .select({ userId: classMembers.userId })
        .from(classMembers)
        .where(eq(classMembers.classId, classId));
      recipients = members.map((m) => m.userId);
    } else {
      res.status(400).json({ error: 'Vui lòng chọn lớp học hoặc học sinh nhận thông báo.' });
      return;
    }

    if (recipients.length === 0) {
      res.json({ ok: true, sentCount: 0 });
      return;
    }

    await db.insert(notifications).values(
      recipients.map((userId) => ({
        userId,
        type: 'TEACHER_BROADCAST',
        title,
        body,
        linkUrl: safeLink,
      })),
    );

    res.status(201).json({ ok: true, sentCount: recipients.length });
  } catch (error) {
    console.error('Broadcast notification error:', error);
    res.status(500).json({ error: 'Không thể gửi thông báo.' });
  }
});

router.post('/notifications/generate-deadline-reminders', requireAuth, requireRole('TEACHER', 'ADMIN'), async (_req: AuthRequest, res) => {
  try {
    const now = Date.now();
    const soonExams = await db.select().from(exams);
    let createdCount = 0;

    for (const ex of soonExams) {
      if (!ex.closeAt || !ex.classId) continue;
      const msLeft = new Date(ex.closeAt).getTime() - now;
      let type: 'DEADLINE_1H' | 'DEADLINE_24H' | null = null;
      if (msLeft > 0 && msLeft <= 60 * 60 * 1000) type = 'DEADLINE_1H';
      else if (msLeft > 60 * 60 * 1000 && msLeft <= 24 * 60 * 60 * 1000) type = 'DEADLINE_24H';
      if (!type) continue;

      const members = await db
        .select({ userId: classMembers.userId })
        .from(classMembers)
        .where(eq(classMembers.classId, ex.classId));

      for (const m of members) {
        const title =
          type === 'DEADLINE_1H'
            ? `Sắp đóng đề trong 1 giờ: ${ex.title}`
            : `Nhắc hạn nộp (còn dưới 24h): ${ex.title}`;
        const existingNotif = await db
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.userId, m.userId),
              eq(notifications.type, type),
              eq(notifications.title, title),
            ),
          )
          .limit(1);
        if (existingNotif.length > 0) continue;

        await db.insert(notifications).values({
          userId: m.userId,
          type,
          title,
          body: `Đề thi "${ex.title}" sẽ đóng lúc ${new Date(ex.closeAt).toLocaleString('vi-VN')}. Hãy hoàn thành đúng hạn nhé.`,
          linkUrl: ex.examCode ? `/exam/${ex.examCode}/intro` : `/exam/${ex.id}/intro`,
        });
        createdCount += 1;
      }
    }

    res.json({ ok: true, createdCount });
  } catch (error) {
    console.error('Deadline reminder error:', error);
    res.status(500).json({ error: 'Không thể tạo thông báo nhắc hạn.' });
  }
});

// ================= MODULE R: Accessibility Preferences =================
router.get('/auth/accessibility', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [u] = await db
      .select({ accessibilityPrefs: users.accessibilityPrefs })
      .from(users)
      .where(eq(users.id, req.currentUser!.id))
      .limit(1);
    res.json({
      prefs: u?.accessibilityPrefs ?? {
        fontScale: 1,
        dyslexiaFont: false,
        highContrast: false,
        ttsRate: 1,
      },
    });
  } catch (error) {
    console.error('Fetch accessibility prefs error:', error);
    res.status(500).json({ error: 'Không thể tải cài đặt trợ năng.' });
  }
});

router.patch('/auth/accessibility', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      fontScale: z.coerce.number().min(0.85).max(1.5).default(1),
      dyslexiaFont: z.boolean().default(false),
      highContrast: z.boolean().default(false),
      ttsRate: z.coerce.number().min(0.6).max(1.5).default(1),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Cài đặt trợ năng không hợp lệ.' });
      return;
    }

    await db
      .update(users)
      .set({ accessibilityPrefs: parsed.data })
      .where(eq(users.id, req.currentUser!.id));
    res.json({ ok: true, prefs: parsed.data });
  } catch (error) {
    console.error('Save accessibility prefs error:', error);
    res.status(500).json({ error: 'Không thể lưu cài đặt trợ năng.' });
  }
});

// ================= MODULE U: Open Export (GIFT / QTI) & Teacher Backup =================
router.get('/questions/export/gift', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const subjectId = req.query['subjectId'] ? Number(req.query['subjectId']) : null;
    const rows = await db
      .select()
      .from(questions)
      .where(
        and(
          user.role === 'ADMIN' ? undefined : eq(questions.createdBy, user.id),
          subjectId && Number.isFinite(subjectId) ? eq(questions.subjectId, subjectId) : undefined,
        ),
      )
      .orderBy(questions.id);

    const rel = await loadQuestionRelations(rows.map((r) => r.id));
    const blocks: string[] = [];

    for (const q of rows) {
      const title = `::Q${q.id}::`;
      if (q.type === 'TRUE_FALSE') {
        const opts = rel.optsByQ.get(q.id) ?? [];
        const trueOpt = opts.find((o) => o.isCorrect);
        const isTrue = trueOpt?.content.toLowerCase().includes('đúng') ?? true;
        blocks.push(`${title} ${escapeGift(q.content)} {${isTrue ? 'TRUE' : 'FALSE'}}`);
      } else if (q.type === 'SHORT_ANSWER_NUMBER' && q.correctAnswer !== null) {
        blocks.push(
          `${title} ${escapeGift(q.content)} {#${q.correctAnswer}:${q.tolerance ?? 0}}`,
        );
      } else {
        const opts = rel.optsByQ.get(q.id) ?? [];
        if (opts.length === 0) continue;
        const answers = opts
          .map((o) => `  ${o.isCorrect ? '=' : '~'}${escapeGift(o.content)}`)
          .join('\n');
        blocks.push(`${title} ${escapeGift(q.content)} {\n${answers}\n}`);
      }
    }

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="onthi247-questions.gift.txt"');
    res.send(blocks.join('\n\n'));
  } catch (error) {
    console.error('GIFT export error:', error);
    res.status(500).json({ error: 'Không thể xuất định dạng GIFT.' });
  }
});

router.get('/questions/export/qti', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const subjectId = req.query['subjectId'] ? Number(req.query['subjectId']) : null;
    const rows = await db
      .select()
      .from(questions)
      .where(
        and(
          user.role === 'ADMIN' ? undefined : eq(questions.createdBy, user.id),
          subjectId && Number.isFinite(subjectId) ? eq(questions.subjectId, subjectId) : undefined,
        ),
      )
      .orderBy(questions.id);

    const rel = await loadQuestionRelations(rows.map((r) => r.id));

    const itemsXml = rows
      .map((q) => {
        const opts = rel.optsByQ.get(q.id) ?? [];
        if (opts.length === 0) return '';
        const labelsXml = opts
          .map(
            (o) =>
              `<response_label ident="opt_${o.id}"><material><mattext texttype="text/plain">${escapeXml(o.content)}</mattext></material></response_label>`,
          )
          .join('');
        const correctOpt = opts.find((o) => o.isCorrect);
        const correctIdent = correctOpt ? `opt_${correctOpt.id}` : '';
        return `<item ident="q_${q.id}" title="Question ${q.id}">
  <presentation>
    <material><mattext texttype="text/plain">${escapeXml(q.content)}</mattext></material>
    <response_lid ident="resp_${q.id}" rcardinality="${q.type === 'MULTI_CHOICE' ? 'Multiple' : 'Single'}">
      <render_choice>${labelsXml}</render_choice>
    </response_lid>
  </presentation>
  <resprocessing>
    <outcomes><decvar maxvalue="1" minvalue="0" varname="SCORE" vartype="Decimal"/></outcomes>
    <respcondition continue="No">
      <conditionvar><varequal respident="resp_${q.id}">${escapeXml(correctIdent)}</varequal></conditionvar>
      <setvar action="Set" varname="SCORE">1</setvar>
    </respcondition>
  </resprocessing>
</item>`;
      })
      .filter(Boolean)
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<questestinterop>
  <assessment ident="onthi247_export" title="OnThi247 Question Bank">
    <section ident="root_section">
${itemsXml}
    </section>
  </assessment>
</questestinterop>`;

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="onthi247-questions.qti.xml"');
    res.send(xml);
  } catch (error) {
    console.error('QTI export error:', error);
    res.status(500).json({ error: 'Không thể xuất định dạng QTI.' });
  }
});

router.get('/teacher/backup', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const [myQuestions, myExams, myClasses] = await Promise.all([
      db
        .select()
        .from(questions)
        .where(user.role === 'ADMIN' ? undefined : eq(questions.createdBy, user.id)),
      db
        .select({
          id: exams.id,
          title: exams.title,
          description: exams.description,
          subjectId: exams.subjectId,
          classId: exams.classId,
          examCode: exams.examCode,
          examFormat: exams.examFormat,
          examMode: exams.examMode,
          duration: exams.duration,
          totalQuestions: exams.totalQuestions,
          openAt: exams.openAt,
          closeAt: exams.closeAt,
          createdAt: exams.createdAt,
        })
        .from(exams)
        .where(user.role === 'ADMIN' ? undefined : eq(exams.teacherId, user.id)),
      db
        .select()
        .from(classes)
        .where(user.role === 'ADMIN' ? undefined : eq(classes.teacherId, user.id)),
    ]);

    const examIds = myExams.map((e) => e.id);
    const examSubs = examIds.length
      ? await db.select().from(submissions).where(inArray(submissions.examId, examIds))
      : [];

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="onthi247-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          exportedBy: user.email,
          questions: myQuestions,
          exams: myExams,
          classes: myClasses,
          submissions: examSubs,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    console.error('Teacher backup error:', error);
    res.status(500).json({ error: 'Không thể sao lưu dữ liệu.' });
  }
});

// ================= MODULE V: Privacy, Consent, Data Export, Deletion Request & 90-day Cleanup =================
router.get('/privacy/my-data', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.currentUser!.id;
    const [[profile], mySubs, myMastery, myGam, myBadges, myNotifs] = await Promise.all([
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          isMinor: users.isMinor,
          cameraConsentAcceptedAt: users.cameraConsentAcceptedAt,
          deletionRequestedAt: users.deletionRequestedAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
      db.select().from(submissions).where(eq(submissions.studentId, userId)),
      db.select().from(studentMastery).where(eq(studentMastery.studentId, userId)),
      db.select().from(studentGamification).where(eq(studentGamification.studentId, userId)),
      db.select().from(studentBadges).where(eq(studentBadges.studentId, userId)),
      db.select().from(notifications).where(eq(notifications.userId, userId)),
    ]);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="onthi247-personal-data-${userId}.json"`);
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          profile,
          submissions: mySubs,
          mastery: myMastery,
          gamification: myGam[0] ?? null,
          badges: myBadges,
          notifications: myNotifs,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    console.error('Export personal data error:', error);
    res.status(500).json({ error: 'Không thể xuất dữ liệu cá nhân.' });
  }
});

router.patch('/privacy/consent', requireAuth, async (req: AuthRequest, res) => {
  try {
    const isMinor = Boolean(req.body?.isMinor);
    const acceptCamera = Boolean(req.body?.acceptCameraConsent);
    const [updated] = await db
      .update(users)
      .set({
        isMinor,
        cameraConsentAcceptedAt: acceptCamera ? new Date() : null,
      })
      .where(eq(users.id, req.currentUser!.id))
      .returning({
        isMinor: users.isMinor,
        cameraConsentAcceptedAt: users.cameraConsentAcceptedAt,
      });

    await db.insert(activityLogs).values({
      userId: req.currentUser!.id,
      userEmail: req.currentUser!.email,
      action: 'PRIVACY_CONSENT',
      detail: `Cập nhật xác nhận bảo mật (dưới 18 tuổi: ${isMinor ? 'Có' : 'Không'}, đồng ý camera: ${acceptCamera ? 'Có' : 'Chưa'})`,
    });

    res.json({ ok: true, consent: updated });
  } catch (error) {
    console.error('Privacy consent error:', error);
    res.status(500).json({ error: 'Không thể lưu xác nhận đồng ý.' });
  }
});

router.post('/privacy/request-deletion', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(users)
      .set({ deletionRequestedAt: new Date() })
      .where(eq(users.id, req.currentUser!.id));

    await db.insert(activityLogs).values({
      userId: req.currentUser!.id,
      userEmail: req.currentUser!.email,
      action: 'ACCOUNT_DELETION_REQUEST',
      detail: `Người dùng yêu cầu xóa tài khoản và dữ liệu cá nhân.`,
    });

    res.json({ ok: true, message: 'Yêu cầu xóa tài khoản đã được ghi nhận và sẽ được quản trị viên xử lý.' });
  } catch (error) {
    console.error('Deletion request error:', error);
    res.status(500).json({ error: 'Không thể gửi yêu cầu xóa tài khoản.' });
  }
});

router.post('/admin/privacy/cleanup-snapshots', requireAuth, requireRole('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const retentionDays = Math.max(1, Math.min(365, Number(req.body?.retentionDays) || 90));
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

    const activeHolds = await db
      .select({ submissionId: proctoringDisputeHolds.submissionId })
      .from(proctoringDisputeHolds)
      .where(eq(proctoringDisputeHolds.active, true));
    const heldSet = new Set(activeHolds.map((h) => h.submissionId));

    const oldEvents = await db
      .select({
        id: proctoringEvents.id,
        submissionId: proctoringEvents.submissionId,
        snapshotUrl: proctoringEvents.snapshotUrl,
      })
      .from(proctoringEvents)
      .where(and(lt(proctoringEvents.timestamp, cutoff), sql`${proctoringEvents.snapshotUrl} IS NOT NULL`));

    const uploadsRoot = path.resolve(process.cwd(), 'uploads');
    let deletedCount = 0;

    for (const ev of oldEvents) {
      if (heldSet.has(ev.submissionId)) continue;
      if (ev.snapshotUrl && ev.snapshotUrl.startsWith('/uploads/')) {
        const relPath = ev.snapshotUrl.replace(/^\/uploads\//, '');
        const resolved = path.resolve(uploadsRoot, relPath);
        if (resolved.startsWith(uploadsRoot + path.sep) && fs.existsSync(resolved)) {
          fs.unlinkSync(resolved);
        }
      }
      await db
        .update(proctoringEvents)
        .set({ snapshotUrl: null })
        .where(eq(proctoringEvents.id, ev.id));
      deletedCount += 1;
    }

    await db.insert(activityLogs).values({
      userId: req.currentUser!.id,
      userEmail: req.currentUser!.email,
      action: 'CLEANUP_PROCTORING_SNAPSHOTS',
      detail: `Tự động xóa ${deletedCount} ảnh giám sát cũ hơn ${retentionDays} ngày (giữ lại bài đang khiếu nại).`,
    });

    res.json({ ok: true, deletedCount, retentionDays });
  } catch (error) {
    console.error('Cleanup snapshots error:', error);
    res.status(500).json({ error: 'Không thể dọn dẹp ảnh giám sát cũ.' });
  }
});

router.get('/admin/audit-logs', requireAuth, requireRole('ADMIN'), async (_req: AuthRequest, res) => {
  try {
    const logs = await db
      .select()
      .from(activityLogs)
      .orderBy(desc(activityLogs.createdAt))
      .limit(200);
    res.json({ logs });
  } catch (error) {
    console.error('Fetch audit logs error:', error);
    res.status(500).json({ error: 'Không thể tải nhật ký hệ thống.' });
  }
});

router.get('/subjects/public-list', requireAuth, async (_req: AuthRequest, res) => {
  const rows = await db.select().from(subjects).orderBy(subjects.id);
  res.json({ subjects: rows });
});

export default router;
