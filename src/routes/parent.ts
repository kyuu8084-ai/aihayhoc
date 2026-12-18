import { Router } from 'express';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  classMembers,
  essaySubmissions,
  exams,
  notifications,
  parentLinks,
  subjects,
  submissions,
  users,
} from '../db/schema.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { generateExamCode, getExamAvailability } from '../utils/examLogic.ts';

const router = Router();

// Student creates or gets active parent invite code
router.post('/student/parent-invite', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;
    const [existingOpen] = await db
      .select()
      .from(parentLinks)
      .where(and(eq(parentLinks.studentId, user.id), isNull(parentLinks.parentId)))
      .orderBy(desc(parentLinks.id))
      .limit(1);

    if (existingOpen?.inviteCode) {
      res.json({ inviteCode: existingOpen.inviteCode, link: existingOpen });
      return;
    }

    const code = `PH-${generateExamCode(6)}`;
    const [created] = await db
      .insert(parentLinks)
      .values({
        studentId: user.id,
        inviteCode: code,
        status: 'PENDING',
      })
      .returning();

    res.status(201).json({ inviteCode: created.inviteCode, link: created });
  } catch (error) {
    console.error('Create parent invite error:', error);
    res.status(500).json({ error: 'Không thể tạo mã mời phụ huynh.' });
  }
});

router.get('/student/parent-links', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: parentLinks.id,
        parentId: parentLinks.parentId,
        parentName: users.name,
        parentEmail: users.email,
        inviteCode: parentLinks.inviteCode,
        status: parentLinks.status,
        createdAt: parentLinks.createdAt,
      })
      .from(parentLinks)
      .leftJoin(users, eq(parentLinks.parentId, users.id))
      .where(eq(parentLinks.studentId, req.currentUser!.id))
      .orderBy(desc(parentLinks.id));

    res.json({ links: rows });
  } catch (error) {
    console.error('List student parent links error:', error);
    res.status(500).json({ error: 'Không thể tải danh sách liên kết phụ huynh.' });
  }
});

router.patch('/student/parent-links/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID liên kết không hợp lệ.' });
      return;
    }
    const action = req.body?.action === 'REJECT' ? 'REJECT' : 'APPROVE';

    const [link] = await db.select().from(parentLinks).where(eq(parentLinks.id, id)).limit(1);
    if (!link || link.studentId !== req.currentUser!.id) {
      res.status(404).json({ error: 'Không tìm thấy yêu cầu liên kết.' });
      return;
    }

    if (action === 'REJECT') {
      await db.delete(parentLinks).where(eq(parentLinks.id, id));
      res.json({ ok: true, action: 'REJECTED' });
      return;
    }

    const [updated] = await db
      .update(parentLinks)
      .set({ status: 'APPROVED' })
      .where(eq(parentLinks.id, id))
      .returning();

    if (updated.parentId) {
      await db.insert(notifications).values({
        userId: updated.parentId,
        title: `${req.currentUser!.name} đã chấp nhận liên kết phụ huynh`,
        body: 'Bạn hiện có thể theo dõi điểm số và tiến độ học tập của học sinh.',
        linkUrl: `/parent/dashboard?studentId=${req.currentUser!.id}`,
      });
    }

    res.json({ link: updated });
  } catch (error) {
    console.error('Update parent link error:', error);
    res.status(500).json({ error: 'Không thể cập nhật liên kết phụ huynh.' });
  }
});

const linkRequestSchema = z.object({
  inviteCode: z.string().trim().max(32).optional(),
  studentEmail: z.string().trim().email('Email học sinh không hợp lệ').optional(),
});

router.post(
  '/parent/link-request',
  requireAuth,
  requireRole('PARENT', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const parsed = linkRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dữ liệu không hợp lệ.' });
        return;
      }

      const parentUser = req.currentUser!;
      const code = parsed.data.inviteCode?.trim().toUpperCase();
      const studentEmail = parsed.data.studentEmail?.trim().toLowerCase();

      if (code) {
        const [inviteRow] = await db
          .select()
          .from(parentLinks)
          .where(eq(parentLinks.inviteCode, code))
          .limit(1);
        if (!inviteRow) {
          res.status(404).json({ error: 'Mã mời phụ huynh không tồn tại.' });
          return;
        }
        if (inviteRow.parentId && inviteRow.parentId !== parentUser.id) {
          res.status(409).json({ error: 'Mã mời này đã được sử dụng.' });
          return;
        }
        const [approved] = await db
          .update(parentLinks)
          .set({
            parentId: parentUser.id,
            status: 'APPROVED',
          })
          .where(eq(parentLinks.id, inviteRow.id))
          .returning();
        res.json({ link: approved, status: 'APPROVED' });
        return;
      }

      if (!studentEmail) {
        res.status(400).json({ error: 'Vui lòng nhập mã mời hoặc email của học sinh.' });
        return;
      }

      const [student] = await db
        .select()
        .from(users)
        .where(and(eq(users.email, studentEmail), eq(users.role, 'STUDENT')))
        .limit(1);

      if (!student) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản học sinh với email này.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(parentLinks)
        .where(
          and(eq(parentLinks.parentId, parentUser.id), eq(parentLinks.studentId, student.id)),
        )
        .limit(1);
      if (existing) {
        res.json({ link: existing, status: existing.status });
        return;
      }

      const [created] = await db
        .insert(parentLinks)
        .values({
          parentId: parentUser.id,
          studentId: student.id,
          status: 'PENDING',
        })
        .returning();

      await db.insert(notifications).values({
        userId: student.id,
        title: `Yêu cầu liên kết phụ huynh từ ${parentUser.name}`,
        body: `Phụ huynh (${parentUser.email}) muốn liên kết để theo dõi kết quả học tập của bạn. Mở Hồ sơ để xác nhận.`,
        linkUrl: '/profile',
      });

      res.status(201).json({ link: created, status: 'PENDING' });
    } catch (error) {
      console.error('Parent link request error:', error);
      res.status(500).json({ error: 'Không thể gửi yêu cầu liên kết.' });
    }
  },
);

router.get(
  '/parent/overview',
  requireAuth,
  requireRole('PARENT', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const parentUser = req.currentUser!;
      const links = await db
        .select({
          linkId: parentLinks.id,
          studentId: parentLinks.studentId,
          studentName: users.name,
          studentEmail: users.email,
          status: parentLinks.status,
          createdAt: parentLinks.createdAt,
        })
        .from(parentLinks)
        .innerJoin(users, eq(parentLinks.studentId, users.id))
        .where(eq(parentLinks.parentId, parentUser.id))
        .orderBy(desc(parentLinks.id));

      const approvedLinks = links.filter((l) => l.status === 'APPROVED');
      const pendingLinks = links.filter((l) => l.status === 'PENDING');

      const requestedChildId = req.query['studentId'] ? Number(req.query['studentId']) : null;
      const selectedChild =
        approvedLinks.find((c) => c.studentId === requestedChildId) ?? approvedLinks[0] ?? null;

      const notifRows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, parentUser.id))
        .orderBy(desc(notifications.createdAt))
        .limit(20);

      if (!selectedChild) {
        res.json({
          children: approvedLinks,
          pendingRequests: pendingLinks,
          selectedChild: null,
          summary: null,
          scoreHistory: [],
          recentScores: [],
          upcomingDeadlines: [],
          notifications: notifRows,
        });
        return;
      }

      const childId = selectedChild.studentId;

      // Completed quiz submissions ONLY (never IN_PROGRESS or unreleased answers)
      const quizSubs = await db
        .select({
          id: submissions.id,
          examId: submissions.examId,
          examTitle: exams.title,
          subjectName: subjects.name,
          score: submissions.score,
          maxScore: submissions.maxScore,
          correctCount: submissions.correctCount,
          totalCount: submissions.totalCount,
          submittedAt: submissions.submittedAt,
        })
        .from(submissions)
        .innerJoin(exams, eq(submissions.examId, exams.id))
        .innerJoin(subjects, eq(exams.subjectId, subjects.id))
        .where(and(eq(submissions.studentId, childId), eq(submissions.status, 'SUBMITTED')))
        .orderBy(desc(submissions.submittedAt));

      // Graded essay submissions ONLY
      const gradedEssays = await db
        .select({
          id: essaySubmissions.id,
          examId: essaySubmissions.examId,
          examTitle: exams.title,
          subjectName: subjects.name,
          score: essaySubmissions.teacherScore,
          maxScore: exams.essayMaxScore,
          submittedAt: essaySubmissions.gradedAt,
        })
        .from(essaySubmissions)
        .innerJoin(exams, eq(essaySubmissions.examId, exams.id))
        .innerJoin(subjects, eq(exams.subjectId, subjects.id))
        .where(and(eq(essaySubmissions.studentId, childId), eq(essaySubmissions.status, 'GRADED')))
        .orderBy(desc(essaySubmissions.gradedAt));

      const combinedScores = [
        ...quizSubs.map((q) => ({
          id: `quiz-${q.id}`,
          type: 'QUIZ' as const,
          examId: q.examId,
          examTitle: q.examTitle,
          subjectName: q.subjectName,
          score: q.score,
          maxScore: q.maxScore,
          date: q.submittedAt,
        })),
        ...gradedEssays.map((e) => ({
          id: `essay-${e.id}`,
          type: 'ESSAY' as const,
          examId: e.examId,
          examTitle: e.examTitle,
          subjectName: e.subjectName,
          score: e.score ?? 0,
          maxScore: e.maxScore || 10,
          date: e.submittedAt,
        })),
      ].sort((a, b) => new Date(b.date ?? 0).getTime() - new Date(a.date ?? 0).getTime());

      const averageScore =
        combinedScores.length > 0
          ? Math.round(
              (combinedScores.reduce((acc, s) => acc + (s.score / (s.maxScore || 10)) * 10, 0) /
                combinedScores.length) *
                100,
            ) / 100
          : null;

      // Upcoming deadlines for classes the child is enrolled in
      const childClasses = await db
        .select({ classId: classMembers.classId })
        .from(classMembers)
        .where(eq(classMembers.userId, childId));
      const classIds = childClasses.map((c) => c.classId);

      const candidateExams = await db
        .select({
          id: exams.id,
          title: exams.title,
          subjectName: subjects.name,
          classId: exams.classId,
          targetClassIds: exams.targetClassIds,
          examFormat: exams.examFormat,
          openAt: exams.openAt,
          closeAt: exams.closeAt,
        })
        .from(exams)
        .innerJoin(subjects, eq(exams.subjectId, subjects.id))
        .where(
          classIds.length > 0
            ? or(isNull(exams.classId), inArray(exams.classId, classIds))
            : isNull(exams.classId),
        );

      const submittedExamIds = new Set([
        ...quizSubs.map((q) => q.examId),
        ...gradedEssays.map((e) => e.examId),
      ]);

      const upcomingDeadlines = candidateExams
        .filter((ex) => {
          const av = getExamAvailability(ex);
          if (av === 'CLOSED') return false;
          const matchesTarget =
            !ex.targetClassIds ||
            ex.targetClassIds.length === 0 ||
            ex.targetClassIds.some((cid) => classIds.includes(cid));
          return matchesTarget;
        })
        .map((ex) => ({
          ...ex,
          availability: getExamAvailability(ex),
          completed: submittedExamIds.has(ex.id),
        }))
        .slice(0, 8);

      const scoreHistory = [...combinedScores]
        .slice(0, 10)
        .reverse()
        .map((item, idx) => ({
          label: `#${idx + 1}`,
          title: item.examTitle,
          score: Math.round((item.score / (item.maxScore || 10)) * 100) / 10,
          date: item.date,
        }));

      res.json({
        children: approvedLinks,
        pendingRequests: pendingLinks,
        selectedChild,
        summary: {
          totalCompletedExams: combinedScores.length,
          averageScore,
          pendingDeadlines: upcomingDeadlines.filter((d) => !d.completed).length,
          unreadNotifications: notifRows.filter((n) => !n.isRead).length,
        },
        scoreHistory,
        recentScores: combinedScores.slice(0, 15),
        upcomingDeadlines,
        notifications: notifRows,
      });
    } catch (error) {
      console.error('Parent overview error:', error);
      res.status(500).json({ error: 'Không thể tải bảng theo dõi phụ huynh.' });
    }
  },
);

export default router;
