import crypto from 'node:crypto';
import { Router } from 'express';
import { and, count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { activityLogs, notifications, users } from '../db/schema.ts';
import { hashPassword, signSessionToken, verifyPassword } from '../lib/auth-crypto.ts';
import { isConfiguredAdminEmail, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import type { UserRole } from '../utils/examLogic.ts';

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(80),
  email: z.string().trim().email('Email không hợp lệ').max(120),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự').max(100),
  role: z.enum(['STUDENT', 'TEACHER', 'PARENT']).default('STUDENT'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Email không hợp lệ'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu'),
});

const profileUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(80),
  avatarUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (val) => !val || val.startsWith('https://') || val.startsWith('http://') || val.startsWith('/uploads/'),
      'URL ảnh đại diện không hợp lệ',
    )
    .optional()
    .nullable(),
});

router.post('/register', async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'Email này đã được đăng ký.' });
      return;
    }

    const uid = `local:${crypto.randomUUID()}`;
    const role = isConfiguredAdminEmail(email) ? 'ADMIN' : parsed.data.role;
    const passwordHash = hashPassword(parsed.data.password);

    const [created] = await db
      .insert(users)
      .values({
        uid,
        name: parsed.data.name,
        email,
        passwordHash,
        role,
      })
      .returning();

    await db.insert(activityLogs).values({
      userId: created.id,
      userEmail: created.email,
      action: 'REGISTER',
      detail: `Đăng ký tài khoản mới với vai trò ${created.role}`,
    });

    const token = signSessionToken({
      userId: created.id,
      uid: created.uid,
      email: created.email,
      role: created.role as UserRole,
    });

    res.status(201).json({
      token,
      user: {
        id: created.id,
        uid: created.uid,
        name: created.name,
        email: created.email,
        role: created.role,
        avatarUrl: created.avatarUrl,
      },
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Không thể tạo tài khoản. Vui lòng thử lại.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Thông tin đăng nhập không hợp lệ.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Email hoặc mật khẩu không chính xác.' });
      return;
    }

    await db.insert(activityLogs).values({
      userId: user.id,
      userEmail: user.email,
      action: 'LOGIN',
      detail: 'Đăng nhập bằng email và mật khẩu',
    });

    const token = signSessionToken({
      userId: user.id,
      uid: user.uid,
      email: user.email,
      role: user.role as UserRole,
    });

    res.json({
      token,
      user: {
        id: user.id,
        uid: user.uid,
        name: user.name,
        email: user.email,
        role: user.role,
        avatarUrl: user.avatarUrl,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Lỗi đăng nhập. Vui lòng thử lại.' });
  }
});

router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.currentUser });
});

router.patch('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        name: parsed.data.name,
        avatarUrl: parsed.data.avatarUrl ?? null,
      })
      .where(eq(users.id, req.currentUser!.id))
      .returning();

    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        avatarUrl: updated.avatarUrl,
      },
    });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({ error: 'Không thể cập nhật hồ sơ.' });
  }
});

router.get('/admin-status', requireAuth, async (_req, res) => {
  try {
    const [row] = await db
      .select({ value: count() })
      .from(users)
      .where(eq(users.role, 'ADMIN'));
    res.json({ hasAdmin: (row?.value ?? 0) > 0 });
  } catch {
    res.status(500).json({ error: 'Không thể kiểm tra trạng thái quản trị.' });
  }
});

router.post('/claim-admin', requireAuth, async (req: AuthRequest, res) => {
  try {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    const configuredPasscode = process.env['ADMIN_PASSCODE']?.trim();
    const [row] = await db
      .select({ value: count() })
      .from(users)
      .where(eq(users.role, 'ADMIN'));

    const hasAdmin = (row?.value ?? 0) > 0;
    if (configuredPasscode) {
      if (!passcode || passcode !== configuredPasscode) {
        res.status(403).json({ error: 'Mã xác thực quản trị không chính xác.' });
        return;
      }
    } else if (hasAdmin) {
      res.status(403).json({ error: 'Hệ thống đã có tài khoản quản trị viên.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ role: 'ADMIN' })
      .where(eq(users.id, req.currentUser!.id))
      .returning();

    await db.insert(activityLogs).values({
      userId: updated.id,
      userEmail: updated.email,
      action: 'CLAIM_ADMIN',
      detail: 'Kích hoạt quyền Quản trị viên hệ thống',
    });

    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        avatarUrl: updated.avatarUrl,
      },
    });
  } catch (error) {
    console.error('Claim admin error:', error);
    res.status(500).json({ error: 'Không thể cấp quyền quản trị.' });
  }
});

router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.currentUser!.id))
      .orderBy(desc(notifications.id))
      .limit(30);
    const unreadCount = rows.filter((r) => !r.isRead).length;
    res.json({ notifications: rows, unreadCount });
  } catch (error) {
    console.error('Fetch notifications error:', error);
    res.status(500).json({ error: 'Không thể tải thông báo.' });
  }
});

router.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID thông báo không hợp lệ.' });
      return;
    }
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.currentUser!.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Không thể đánh dấu đã đọc.' });
  }
});

router.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.currentUser!.id));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Không thể cập nhật thông báo.' });
  }
});

export default router;

