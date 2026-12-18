import { Router } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { activityLogs, classes, classMembers, exams, users } from '../db/schema.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { generateClassCode } from '../utils/examLogic.ts';

const router = Router();

const createClassSchema = z.object({
  name: z.string().trim().min(2, 'Tên lớp tối thiểu 2 ký tự').max(120),
  description: z.string().trim().max(400).optional().nullable(),
});

router.get('/classes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.currentUser!;

    if (user.role === 'TEACHER' || user.role === 'ADMIN') {
      const classRows = await db
        .select({
          id: classes.id,
          name: classes.name,
          description: classes.description,
          code: classes.code,
          teacherId: classes.teacherId,
          teacherName: users.name,
          createdAt: classes.createdAt,
        })
        .from(classes)
        .innerJoin(users, eq(classes.teacherId, users.id))
        .where(user.role === 'ADMIN' ? undefined : eq(classes.teacherId, user.id))
        .orderBy(desc(classes.id));

      const classIds = classRows.map((c) => c.id);
      const memberCounts = classIds.length
        ? await db
            .select({
              classId: classMembers.classId,
              count: sql<number>`count(*)::int`,
            })
            .from(classMembers)
            .where(inArray(classMembers.classId, classIds))
            .groupBy(classMembers.classId)
        : [];

      const examCounts = classIds.length
        ? await db
            .select({
              classId: exams.classId,
              count: sql<number>`count(*)::int`,
            })
            .from(exams)
            .where(inArray(exams.classId, classIds))
            .groupBy(exams.classId)
        : [];

      const memberCountMap = new Map(memberCounts.map((m) => [m.classId, m.count]));
      const examCountMap = new Map(examCounts.map((e) => [e.classId!, e.count]));

      res.json({
        classes: classRows.map((c) => ({
          ...c,
          memberCount: memberCountMap.get(c.id) ?? 0,
          examCount: examCountMap.get(c.id) ?? 0,
        })),
      });
      return;
    }

    // Student: joined classes
    const joined = await db
      .select({
        id: classes.id,
        name: classes.name,
        description: classes.description,
        code: classes.code,
        teacherId: classes.teacherId,
        teacherName: users.name,
        joinedAt: classMembers.joinedAt,
      })
      .from(classMembers)
      .innerJoin(classes, eq(classMembers.classId, classes.id))
      .innerJoin(users, eq(classes.teacherId, users.id))
      .where(eq(classMembers.userId, user.id))
      .orderBy(desc(classMembers.joinedAt));

    res.json({ classes: joined });
  } catch (error) {
    console.error('Fetch classes error:', error);
    res.status(500).json({ error: 'Không thể tải danh sách lớp học.' });
  }
});

router.post('/classes', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const parsed = createClassSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Thông tin lớp học không hợp lệ.' });
      return;
    }

    let code = generateClassCode(6);
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await db.select().from(classes).where(eq(classes.code, code)).limit(1);
      if (existing.length === 0) break;
      code = generateClassCode(6);
    }

    const [created] = await db
      .insert(classes)
      .values({
        name: parsed.data.name,
        description: parsed.data.description || null,
        code,
        teacherId: req.currentUser!.id,
      })
      .returning();

    await db.insert(activityLogs).values({
      userId: req.currentUser!.id,
      userEmail: req.currentUser!.email,
      action: 'CREATE_CLASS',
      detail: `Tạo lớp "${created.name}" (${created.code})`,
    });

    res.status(201).json({ classItem: created });
  } catch (error) {
    console.error('Create class error:', error);
    res.status(500).json({ error: 'Không thể tạo lớp học.' });
  }
});

router.post('/classes/join', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    if (!rawCode) {
      res.status(400).json({ error: 'Vui lòng nhập mã lớp.' });
      return;
    }

    const [targetClass] = await db.select().from(classes).where(eq(classes.code, rawCode)).limit(1);
    if (!targetClass) {
      res.status(404).json({ error: `Không tìm thấy lớp học với mã "${rawCode}".` });
      return;
    }

    const existing = await db
      .select()
      .from(classMembers)
      .where(and(eq(classMembers.classId, targetClass.id), eq(classMembers.userId, req.currentUser!.id)))
      .limit(1);

    if (existing.length > 0) {
      res.json({ classItem: targetClass, alreadyJoined: true });
      return;
    }

    await db.insert(classMembers).values({
      classId: targetClass.id,
      userId: req.currentUser!.id,
    });

    await db.insert(activityLogs).values({
      userId: req.currentUser!.id,
      userEmail: req.currentUser!.email,
      action: 'JOIN_CLASS',
      detail: `Tham gia lớp "${targetClass.name}" (${targetClass.code})`,
    });

    res.status(201).json({ classItem: targetClass, alreadyJoined: false });
  } catch (error) {
    console.error('Join class error:', error);
    res.status(500).json({ error: 'Không thể tham gia lớp học.' });
  }
});

router.get('/classes/:id/members', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.params['id']);
    if (!Number.isFinite(classId)) {
      res.status(400).json({ error: 'ID lớp không hợp lệ.' });
      return;
    }

    const [targetClass] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
    if (!targetClass) {
      res.status(404).json({ error: 'Không tìm thấy lớp học.' });
      return;
    }

    if (req.currentUser!.role !== 'ADMIN' && targetClass.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Bạn không có quyền xem danh sách lớp này.' });
      return;
    }

    const members = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        joinedAt: classMembers.joinedAt,
      })
      .from(classMembers)
      .innerJoin(users, eq(classMembers.userId, users.id))
      .where(eq(classMembers.classId, classId))
      .orderBy(desc(classMembers.joinedAt));

    res.json({ classItem: targetClass, members });
  } catch (error) {
    console.error('Fetch members error:', error);
    res.status(500).json({ error: 'Không thể tải danh sách học sinh.' });
  }
});

router.post('/classes/:id/invite', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.params['id']);
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!Number.isFinite(classId) || !email) {
      res.status(400).json({ error: 'Thiếu thông tin lớp học hoặc email học sinh.' });
      return;
    }

    const [targetClass] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
    if (!targetClass) {
      res.status(404).json({ error: 'Không tìm thấy lớp học.' });
      return;
    }

    if (req.currentUser!.role !== 'ADMIN' && targetClass.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Bạn không có quyền mời học sinh vào lớp này.' });
      return;
    }

    const [student] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!student) {
      res.status(404).json({ error: `Chưa có tài khoản đăng ký với email "${email}".` });
      return;
    }

    await db
      .insert(classMembers)
      .values({ classId, userId: student.id })
      .onConflictDoNothing();

    res.status(201).json({ member: { id: student.id, name: student.name, email: student.email } });
  } catch (error) {
    console.error('Invite student error:', error);
    res.status(500).json({ error: 'Không thể thêm học sinh vào lớp.' });
  }
});

router.delete('/classes/:id/members/:userId', requireAuth, requireRole('TEACHER', 'ADMIN'), async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.params['id']);
    const userId = Number(req.params['userId']);
    if (!Number.isFinite(classId) || !Number.isFinite(userId)) {
      res.status(400).json({ error: 'Tham số không hợp lệ.' });
      return;
    }

    const [targetClass] = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
    if (!targetClass) {
      res.status(404).json({ error: 'Không tìm thấy lớp học.' });
      return;
    }

    if (req.currentUser!.role !== 'ADMIN' && targetClass.teacherId !== req.currentUser!.id) {
      res.status(403).json({ error: 'Không có quyền thực hiện.' });
      return;
    }

    await db
      .delete(classMembers)
      .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)));

    res.json({ ok: true });
  } catch (error) {
    console.error('Remove member error:', error);
    res.status(500).json({ error: 'Không thể xóa học sinh khỏi lớp.' });
  }
});

export default router;
