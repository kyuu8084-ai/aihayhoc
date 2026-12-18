import { Router } from 'express';
import { count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { activityLogs, classes, exams, questions, submissions, users } from '../db/schema.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';

const router = Router();

const roleUpdateSchema = z.object({
  role: z.enum(['ADMIN', 'TEACHER', 'STUDENT', 'PARENT']),
});

router.get('/admin/overview', requireAuth, requireRole('ADMIN'), async (_req, res) => {
  try {
    const [userList, logs, qCount, eCount, cCount, sCount] = await Promise.all([
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.id)),
      db.select().from(activityLogs).orderBy(desc(activityLogs.id)).limit(50),
      db.select({ value: count() }).from(questions),
      db.select({ value: count() }).from(exams),
      db.select({ value: count() }).from(classes),
      db.select({ value: count() }).from(submissions),
    ]);

    res.json({
      stats: {
        totalUsers: userList.length,
        totalQuestions: qCount[0]?.value ?? 0,
        totalExams: eCount[0]?.value ?? 0,
        totalClasses: cCount[0]?.value ?? 0,
        totalSubmissions: sCount[0]?.value ?? 0,
      },
      users: userList,
      logs,
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    res.status(500).json({ error: 'Không thể tải dữ liệu quản trị.' });
  }
});

router.patch('/admin/users/:id/role', requireAuth, requireRole('ADMIN'), async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params['id']);
    if (!Number.isFinite(targetId)) {
      res.status(400).json({ error: 'ID người dùng không hợp lệ.' });
      return;
    }

    const parsed = roleUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Vai trò không hợp lệ.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ role: parsed.data.role })
      .where(eq(users.id, targetId))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Không tìm thấy người dùng.' });
      return;
    }

    await db.insert(activityLogs).values({
      userId: req.currentUser!.id,
      userEmail: req.currentUser!.email,
      action: 'UPDATE_ROLE',
      detail: `Đổi vai trò ${updated.email} thành ${parsed.data.role}`,
    });

    res.json({
      user: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        role: updated.role,
      },
    });
  } catch (error) {
    console.error('Update role error:', error);
    res.status(500).json({ error: 'Không thể cập nhật vai trò.' });
  }
});

export default router;
