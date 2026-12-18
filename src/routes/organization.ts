import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  classes,
  classMembers,
  exams,
  notifications,
  organizationMembers,
  organizations,
  subjects,
  submissions,
  users,
} from '../db/schema.ts';
import { hashPassword } from '../lib/auth-crypto.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';

const router = Router();

async function getUserOrgMembership(userId: number) {
  const [membership] = await db
    .select({
      id: organizationMembers.id,
      orgId: organizationMembers.orgId,
      orgRole: organizationMembers.orgRole,
      gradeLevel: organizationMembers.gradeLevel,
      department: organizationMembers.department,
      orgName: organizations.name,
      orgCode: organizations.code,
    })
    .from(organizationMembers)
    .innerJoin(organizations, eq(organizationMembers.orgId, organizations.id))
    .where(eq(organizationMembers.userId, userId))
    .limit(1);
  return membership ?? null;
}

async function resolveAccessibleOrg(req: AuthRequest) {
  const user = req.currentUser!;
  if (user.role === 'ADMIN') {
    const requestedOrgId = req.query['orgId'] ? Number(req.query['orgId']) : null;
    const [org] = requestedOrgId
      ? await db.select().from(organizations).where(eq(organizations.id, requestedOrgId)).limit(1)
      : await db.select().from(organizations).orderBy(organizations.id).limit(1);
    return org ? { org, orgRole: 'ORG_ADMIN' as const } : null;
  }
  const membership = await getUserOrgMembership(user.id);
  if (!membership) return null;
  if (membership.orgRole !== 'ORG_ADMIN' && membership.orgRole !== 'SUBJECT_LEAD') {
    return null;
  }
  return {
    org: {
      id: membership.orgId,
      name: membership.orgName,
      code: membership.orgCode,
      createdAt: new Date(),
    },
    orgRole: membership.orgRole as 'ORG_ADMIN' | 'SUBJECT_LEAD',
  };
}

router.get('/organization/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveAccessibleOrg(req);
    if (!ctx) {
      res.status(403).json({
        error: 'Bạn cần quyền Quản trị trường học (ORG_ADMIN) hoặc Tổ trưởng bộ môn (SUBJECT_LEAD).',
      });
      return;
    }

    const memberRows = await db
      .select({
        id: organizationMembers.id,
        orgId: organizationMembers.orgId,
        userId: organizationMembers.userId,
        name: users.name,
        email: users.email,
        systemRole: users.role,
        orgRole: organizationMembers.orgRole,
        gradeLevel: organizationMembers.gradeLevel,
        department: organizationMembers.department,
        joinedAt: organizationMembers.joinedAt,
      })
      .from(organizationMembers)
      .innerJoin(users, eq(organizationMembers.userId, users.id))
      .where(eq(organizationMembers.orgId, ctx.org.id))
      .orderBy(desc(organizationMembers.id));

    const teacherUserIds = memberRows
      .filter((m) => m.systemRole === 'TEACHER' || m.systemRole === 'ADMIN')
      .map((m) => m.userId);

    const orgClasses = teacherUserIds.length
      ? await db
          .select({
            id: classes.id,
            name: classes.name,
            code: classes.code,
            teacherId: classes.teacherId,
            teacherName: users.name,
          })
          .from(classes)
          .innerJoin(users, eq(classes.teacherId, users.id))
          .where(inArray(classes.teacherId, teacherUserIds))
      : [];

    const orgExams = await db
      .select({
        id: exams.id,
        title: exams.title,
        subjectName: subjects.name,
        teacherId: exams.teacherId,
        teacherName: users.name,
        classId: exams.classId,
        targetClassIds: exams.targetClassIds,
        approvalStatus: exams.approvalStatus,
        approvalNote: exams.approvalNote,
        examFormat: exams.examFormat,
        createdAt: exams.createdAt,
      })
      .from(exams)
      .innerJoin(subjects, eq(exams.subjectId, subjects.id))
      .innerJoin(users, eq(exams.teacherId, users.id))
      .where(eq(exams.organizationId, ctx.org.id))
      .orderBy(desc(exams.id));

    // Cross-class comparative average scores
    const classIds = orgClasses.map((c) => c.id);
    const classMembersRows = classIds.length
      ? await db
          .select({
            classId: classMembers.classId,
            userId: classMembers.userId,
          })
          .from(classMembers)
          .where(inArray(classMembers.classId, classIds))
      : [];

    const studentIds = Array.from(new Set(classMembersRows.map((cm) => cm.userId)));
    const allSubs = studentIds.length
      ? await db
          .select({
            studentId: submissions.studentId,
            score: submissions.score,
            submittedAt: submissions.submittedAt,
          })
          .from(submissions)
          .where(and(inArray(submissions.studentId, studentIds), eq(submissions.status, 'SUBMITTED')))
      : [];

    const classComparison = orgClasses.map((cls) => {
      const stuSet = new Set(
        classMembersRows.filter((cm) => cm.classId === cls.id).map((cm) => cm.userId),
      );
      const clsSubs = allSubs.filter((s) => s.studentId && stuSet.has(s.studentId));
      const avgScore =
        clsSubs.length > 0
          ? Math.round((clsSubs.reduce((acc, s) => acc + s.score, 0) / clsSubs.length) * 100) /
            100
          : 0;
      return {
        classId: cls.id,
        className: cls.name,
        code: cls.code,
        teacherName: cls.teacherName,
        studentCount: stuSet.size,
        submissionCount: clsSubs.length,
        averageScore: avgScore,
      };
    });

    // Build 7-day usage trend (real counts from submissions + exams)
    const now = new Date();
    const usageTrend: { day: string; submissions: number }[] = [];
    for (let d = 6; d >= 0; d--) {
      const dayDate = new Date(now.getTime() - d * 24 * 60 * 60 * 1000);
      const key = dayDate.toISOString().slice(0, 10);
      const label = `${dayDate.getDate()}/${dayDate.getMonth() + 1}`;
      const count = allSubs.filter(
        (s) => s.submittedAt && new Date(s.submittedAt).toISOString().slice(0, 10) === key,
      ).length;
      usageTrend.push({ day: label, submissions: count });
    }

    res.json({
      organization: ctx.org,
      currentOrgRole: ctx.orgRole,
      summary: {
        totalMembers: memberRows.length,
        teacherCount: memberRows.filter((m) => m.orgRole !== 'STUDENT').length,
        studentCount: memberRows.filter((m) => m.orgRole === 'STUDENT').length,
        classCount: orgClasses.length,
        pendingApprovals: orgExams.filter((e) => e.approvalStatus === 'PENDING_APPROVAL').length,
      },
      members: memberRows,
      classes: orgClasses,
      classComparison,
      usageTrend,
      approvalQueue: orgExams,
    });
  } catch (error) {
    console.error('Get organization overview error:', error);
    res.status(500).json({ error: 'Không thể tải dữ liệu trường học / tổ chức.' });
  }
});

router.post(
  '/organization',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
      if (name.length < 3 || code.length < 3) {
        res.status(400).json({ error: 'Tên và mã trường học cần ít nhất 3 ký tự.' });
        return;
      }
      const [created] = await db.insert(organizations).values({ name, code }).returning();
      res.status(201).json({ organization: created });
    } catch (error) {
      console.error('Create organization error:', error);
      res.status(500).json({ error: 'Không thể tạo tổ chức.' });
    }
  },
);

const addOrgMemberSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  orgRole: z.enum(['ORG_ADMIN', 'SUBJECT_LEAD', 'TEACHER', 'STUDENT']),
  gradeLevel: z.string().trim().max(40).optional().nullable(),
  department: z.string().trim().max(80).optional().nullable(),
  classId: z.coerce.number().int().positive().optional().nullable(),
});

router.post('/organization/members', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveAccessibleOrg(req);
    if (!ctx || ctx.orgRole !== 'ORG_ADMIN') {
      res.status(403).json({ error: 'Chỉ quản trị tổ chức mới có quyền thêm thành viên.' });
      return;
    }

    const parsed = addOrgMemberSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Thông tin không hợp lệ.' });
      return;
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const systemRole = parsed.data.orgRole === 'STUDENT' ? 'STUDENT' : 'TEACHER';

    let [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!userRow) {
      const [inserted] = await db
        .insert(users)
        .values({
          uid: `org:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: parsed.data.name,
          email: normalizedEmail,
          passwordHash: hashPassword('OnThi247@2026'),
          role: systemRole,
        })
        .returning();
      userRow = inserted;
    }

    const [member] = await db
      .insert(organizationMembers)
      .values({
        orgId: ctx.org.id,
        userId: userRow.id,
        orgRole: parsed.data.orgRole,
        gradeLevel: parsed.data.gradeLevel ?? null,
        department: parsed.data.department ?? null,
      })
      .onConflictDoUpdate({
        target: [organizationMembers.orgId, organizationMembers.userId],
        set: {
          orgRole: parsed.data.orgRole,
          gradeLevel: parsed.data.gradeLevel ?? null,
          department: parsed.data.department ?? null,
        },
      })
      .returning();

    if (parsed.data.classId && systemRole === 'STUDENT') {
      await db
        .insert(classMembers)
        .values({ classId: parsed.data.classId, userId: userRow.id })
        .onConflictDoNothing();
    }

    res.status(201).json({ member });
  } catch (error) {
    console.error('Add org member error:', error);
    res.status(500).json({ error: 'Không thể thêm thành viên vào trường học.' });
  }
});

const bulkImportSchema = z.object({
  members: z.array(addOrgMemberSchema).min(1).max(300),
});

router.post('/organization/members/bulk', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveAccessibleOrg(req);
    if (!ctx || ctx.orgRole !== 'ORG_ADMIN') {
      res.status(403).json({ error: 'Chỉ quản trị tổ chức mới có quyền nhập hàng loạt.' });
      return;
    }

    const parsed = bulkImportSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Danh sách thành viên nhập từ Excel không hợp lệ.' });
      return;
    }

    let importedCount = 0;
    for (const item of parsed.data.members) {
      const email = item.email.toLowerCase();
      const sysRole = item.orgRole === 'STUDENT' ? 'STUDENT' : 'TEACHER';
      let [userRow] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!userRow) {
        const [created] = await db
          .insert(users)
          .values({
            uid: `org:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: item.name,
            email,
            passwordHash: hashPassword('OnThi247@2026'),
            role: sysRole,
          })
          .returning();
        userRow = created;
      }

      await db
        .insert(organizationMembers)
        .values({
          orgId: ctx.org.id,
          userId: userRow.id,
          orgRole: item.orgRole,
          gradeLevel: item.gradeLevel ?? null,
          department: item.department ?? null,
        })
        .onConflictDoUpdate({
          target: [organizationMembers.orgId, organizationMembers.userId],
          set: {
            orgRole: item.orgRole,
            gradeLevel: item.gradeLevel ?? null,
            department: item.department ?? null,
          },
        });
      importedCount += 1;
    }

    res.status(201).json({ importedCount });
  } catch (error) {
    console.error('Bulk import org members error:', error);
    res.status(500).json({ error: 'Không thể nhập danh sách thành viên hàng loạt.' });
  }
});

router.delete('/organization/members/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveAccessibleOrg(req);
    if (!ctx || ctx.orgRole !== 'ORG_ADMIN') {
      res.status(403).json({ error: 'Chỉ quản trị tổ chức mới có quyền xóa thành viên.' });
      return;
    }
    const id = Number(req.params['id']);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID thành viên không hợp lệ.' });
      return;
    }
    await db
      .delete(organizationMembers)
      .where(and(eq(organizationMembers.id, id), eq(organizationMembers.orgId, ctx.org.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Remove org member error:', error);
    res.status(500).json({ error: 'Không thể xóa thành viên khỏi trường học.' });
  }
});

router.patch('/organization/exams/:id/approval', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveAccessibleOrg(req);
    if (!ctx) {
      res.status(403).json({ error: 'Không có quyền duyệt đề thi của trường học.' });
      return;
    }
    const examId = Number(req.params['id']);
    const status = req.body?.status === 'REJECTED' ? 'REJECTED' : 'APPROVED';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : null;

    if (!Number.isFinite(examId)) {
      res.status(400).json({ error: 'ID đề thi không hợp lệ.' });
      return;
    }

    const [exam] = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.organizationId, ctx.org.id)))
      .limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Không tìm thấy đề thi thuộc trường học.' });
      return;
    }

    const [updated] = await db
      .update(exams)
      .set({
        approvalStatus: status,
        approvedById: req.currentUser!.id,
        approvalNote: note,
      })
      .where(eq(exams.id, examId))
      .returning();

    await db.insert(notifications).values({
      userId: exam.teacherId,
      title: `Đề thi "${exam.title}" ${status === 'APPROVED' ? 'đã được duyệt' : 'cần chỉnh sửa'}`,
      body: note || (status === 'APPROVED' ? 'Tổ trưởng bộ môn đã phê duyệt đề thi.' : 'Đề thi bị từ chối duyệt.'),
      linkUrl: '/teacher/exams',
    });

    res.json({ exam: updated });
  } catch (error) {
    console.error('Approve exam error:', error);
    res.status(500).json({ error: 'Không thể cập nhật trạng thái duyệt đề.' });
  }
});

export default router;
