import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/auth-crypto.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import type { UserRole } from '../utils/examLogic.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl: string | null;
  leaderboardAnonymous?: boolean;
}

export interface AuthRequest extends Request {
  currentUser?: AuthenticatedUser;
}

const DEFAULT_ADMIN_EMAIL = 'tn5225490@gmail.com';

export function isConfiguredAdminEmail(email: string): boolean {
  const envEmail = process.env['ADMIN_EMAIL']?.trim().toLowerCase();
  const normalized = email.trim().toLowerCase();
  return normalized === DEFAULT_ADMIN_EMAIL || (Boolean(envEmail) && normalized === envEmail);
}

const JWT_PART_RE = /^[A-Za-z0-9\-_]+$/;

function isJwtFormat(token: string): boolean {
  const parts = token.split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0 && JWT_PART_RE.test(p));
}

const EXPECTED_AUTH_ERROR_CODES = new Set([
  'auth/argument-error',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/invalid-id-token',
  'auth/user-disabled',
  'auth/user-not-found',
]);

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Chưa đăng nhập. Vui lòng đăng nhập để tiếp tục.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token === 'null' || token === 'undefined') {
    res.status(401).json({ error: 'Token xác thực không hợp lệ.' });
    return;
  }

  // 1. Check custom HMAC session token first (contains a single dot: payload.signature)
  const localPayload = verifySessionToken(token);
  if (localPayload) {
    try {
      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.id, localPayload.userId))
        .limit(1);

      if (!dbUser) {
        res.status(401).json({ error: 'Tài khoản không tồn tại.' });
        return;
      }

      req.currentUser = {
        id: dbUser.id,
        uid: dbUser.uid,
        name: dbUser.name,
        email: dbUser.email,
        role: dbUser.role as UserRole,
        avatarUrl: dbUser.avatarUrl,
        leaderboardAnonymous: dbUser.leaderboardAnonymous,
      };
      next();
      return;
    } catch (error) {
      console.error('Database user lookup failed during auth:', error);
      res.status(500).json({ error: 'Lỗi xác thực người dùng.' });
      return;
    }
  }

  // Do not pass invalid/expired 2-part local session tokens or malformed strings into Firebase Admin verifyIdToken
  if (!isJwtFormat(token)) {
    res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
    return;
  }

  // 2. Verify Firebase ID Token (Google Sign-In 3-part JWT)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email ?? '').trim().toLowerCase();
    const displayName = decoded.name?.trim() || email.split('@')[0] || 'Thành viên OnThi247';
    const avatarUrl = decoded.picture ?? null;

    if (!email) {
      res.status(401).json({ error: 'Tài khoản Google không có email hợp lệ.' });
      return;
    }

    const existing = await db
      .select()
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);

    let dbUser = existing[0];
    if (!dbUser) {
      const existingByEmail = await db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (existingByEmail[0]) {
        const [updated] = await db
          .update(users)
          .set({
            uid: decoded.uid,
            avatarUrl: existingByEmail[0].avatarUrl || avatarUrl,
          })
          .where(eq(users.id, existingByEmail[0].id))
          .returning();
        dbUser = updated;
      } else {
        const initialRole: UserRole = isConfiguredAdminEmail(email) ? 'ADMIN' : 'STUDENT';
        const [inserted] = await db
          .insert(users)
          .values({
            uid: decoded.uid,
            name: displayName,
            email,
            role: initialRole,
            avatarUrl,
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: { email, name: displayName, avatarUrl },
          })
          .returning();
        dbUser = inserted;
      }
    }

    req.currentUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      name: dbUser.name,
      email: dbUser.email,
      role: dbUser.role as UserRole,
      avatarUrl: dbUser.avatarUrl,
      leaderboardAnonymous: dbUser.leaderboardAnonymous,
    };
    next();
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (!EXPECTED_AUTH_ERROR_CODES.has(code)) {
      console.error('Auth verification failed:', error);
    }
    res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next();
    return;
  }
  const localPayload = verifySessionToken(token);
  if (localPayload) {
    try {
      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.id, localPayload.userId))
        .limit(1);
      if (dbUser) {
        req.currentUser = {
          id: dbUser.id,
          uid: dbUser.uid,
          name: dbUser.name,
          email: dbUser.email,
          role: dbUser.role as UserRole,
          avatarUrl: dbUser.avatarUrl,
          leaderboardAnonymous: dbUser.leaderboardAnonymous,
        };
      }
    } catch {
      // Ignore optional auth lookup error
    }
  }
  next();
};

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.currentUser) {
      res.status(401).json({ error: 'Yêu cầu đăng nhập.' });
      return;
    }
    if (!allowedRoles.includes(req.currentUser.role)) {
      res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này.' });
      return;
    }
    next();
  };
};
