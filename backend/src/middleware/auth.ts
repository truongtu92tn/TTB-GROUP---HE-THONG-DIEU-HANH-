import type { NextFunction, Request, Response } from 'express';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { AppConfig } from '../config/index.js';
import { timingSafeEqualStr } from '../shared/crypto.js';
import { AppError, forbidden, unauthorized } from '../shared/errors.js';
import { enrichUserFromPersonnel } from '../modules/records/recordsService.js';

export interface AuthUser {
  id: string;
  name: string;
  role: string;
  dept: string;
  position: string;
  must_change: number;
}

export interface AuthSession {
  token: string;
  uid: string;
  csrf: string;
  expires: number;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      authSession?: AuthSession;
      traceId?: string;
    }
  }
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
}

export function checkOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      const reqHost = req.get('x-forwarded-host') || req.get('host') || '';
      if (originHost !== reqHost) {
        next(forbidden('Nguồn yêu cầu không hợp lệ.', 'NGUON_KHONG_HOP_LE'));
        return;
      }
    } catch {
      next(forbidden('Nguồn yêu cầu không hợp lệ.', 'NGUON_KHONG_HOP_LE'));
      return;
    }
  }
  next();
}

export async function loadSessionUser(
  c: PoolConnection,
  token: string,
): Promise<{ user: AuthUser; session: AuthSession } | null> {
  if (!token) return null;
  const nowSec = Date.now() / 1000;
  const [sRows] = await c.execute<RowDataPacket[]>(
    'SELECT token, uid, csrf, expires FROM sessions WHERE token = ? AND expires > ?',
    [token, nowSec],
  );
  if (sRows.length === 0) return null;
  const session = sRows[0] as AuthSession;

  const [uRows] = await c.execute<RowDataPacket[]>(
    'SELECT id, name, role, dept, position, must_change FROM users WHERE id = ? AND active = 1',
    [session.uid],
  );
  if (uRows.length === 0) return null;
  const enriched = await enrichUserFromPersonnel(c, uRows[0] as AuthUser);
  return { user: enriched as AuthUser, session };
}

export function requireAuth(pool: Pool, requireCsrfOnPost = true) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = String(req.cookies?.ttb_session || '');
      const c = await pool.getConnection();
      let resolved: { user: AuthUser; session: AuthSession } | null = null;
      try {
        resolved = await loadSessionUser(c, token);
      } finally {
        c.release();
      }
      if (!resolved) {
        next(unauthorized('Cần đăng nhập.', 'CHUA_XAC_THUC'));
        return;
      }
      if (requireCsrfOnPost && req.method === 'POST') {
        const csrfHeader = String(req.get('x-csrf-token') || '');
        if (!timingSafeEqualStr(csrfHeader, resolved.session.csrf)) {
          next(forbidden('Phiên thao tác không hợp lệ. Tải lại trang.', 'CSRF_KHONG_HOP_LE'));
          return;
        }
      }
      req.authUser = resolved.user;
      req.authSession = resolved.session;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function buildSessionCookieOptions(req: Request, cfg: AppConfig, maxAgeMs: number) {
  const isHttps =
    cfg.forceHttpsCookie ||
    req.secure ||
    String(req.get('x-forwarded-proto') || '').toLowerCase() === 'https';
  return {
    httpOnly: true,
    sameSite: 'strict' as const,
    path: cfg.basePath || '/',
    maxAge: maxAgeMs,
    secure: isHttps,
  };
}

export function errorMiddleware(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const traceId = req.traceId || '';
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: err.message,
      code: err.code,
      traceId,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  const anyErr = err as { type?: string; status?: number; code?: string; message?: string };
  if (anyErr?.type === 'entity.too.large') {
    res.status(400).json({ error: 'Yêu cầu quá lớn hoặc rỗng.', code: 'DU_LIEU_QUA_LON', traceId });
    return;
  }
  if (anyErr?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Dữ liệu JSON không hợp lệ.', code: 'JSON_KHONG_HOP_LE', traceId });
    return;
  }
  console.error(`[ERROR] traceId=${traceId}`, err);
  res.status(500).json({
    error: 'Không lưu được. Quản trị cần kiểm tra nhật ký máy chủ.',
    code: 'LOI_HE_THONG',
    traceId,
  });
}
