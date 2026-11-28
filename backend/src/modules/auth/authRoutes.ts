import { Router } from 'express';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AppConfig } from '../../config/index.js';
import { withConn, withTx, writeAudit } from '../../db/mysql.js';
import { buildSessionCookieOptions, requireAuth } from '../../middleware/auth.js';
import { digestPassword, randomHex, randomToken, timingSafeEqualStr } from '../../shared/crypto.js';
import { badRequest, unauthorized } from '../../shared/errors.js';
import { buildAppState, saveRecordTx } from '../records/recordsService.js';

export function createAuthRouter(pool: Pool, cfg: AppConfig): Router {
  const router = Router();
  const auth = requireAuth(pool);

  router.get('/version', (_req, res) => {
    res.json({
      version: 'TTB-20261128-NODEJS-MYSQL-REACT-V19',
      app: 'TTB Group',
    });
  });

  router.post('/login', async (req, res, next) => {
    try {
      const username = String(req.body?.username || '');
      const password = String(req.body?.password || '');

      const result = await withTx(pool, async (c) => {
        const [rows] = await c.execute<RowDataPacket[]>(
          'SELECT id, salt, pw FROM users WHERE id = ? AND active = 1',
          [username],
        );
        if (rows.length === 0) return null;
        const user = rows[0];
        const calc = digestPassword(password, String(user.salt));
        if (!timingSafeEqualStr(String(user.pw), calc)) return null;

        const token = randomToken(32);
        const csrf = randomToken(24);
        const expires = Date.now() / 1000 + 8 * 3600;
        await c.execute('INSERT INTO sessions (token, uid, csrf, expires) VALUES (?, ?, ?, ?)', [
          token,
          user.id,
          csrf,
          expires,
        ]);
        return { token };
      });

      if (!result) {
        next(unauthorized('Tài khoản hoặc mật khẩu không đúng.', 'SAI_THONG_TIN_DANG_NHAP'));
        return;
      }

      res.cookie('ttb_session', result.token, buildSessionCookieOptions(req, cfg, 28800 * 1000));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', auth, async (req, res, next) => {
    try {
      const token = req.authSession!.token;
      await withTx(pool, async (c) => {
        await c.execute('DELETE FROM sessions WHERE token = ?', [token]);
      });
      res.clearCookie('ttb_session', buildSessionCookieOptions(req, cfg, 0));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/password', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      const s = req.authSession!;
      const pw = String(req.body?.password || '');
      const current = String(req.body?.current || '');

      await withTx(pool, async (c) => {
        const [rows] = await c.execute<RowDataPacket[]>('SELECT salt, pw FROM users WHERE id = ?', [u.id]);
        if (rows.length === 0) throw badRequest('Không tìm thấy tài khoản.');
        const full = rows[0];
        if (!timingSafeEqualStr(String(full.pw), digestPassword(current, String(full.salt)))) {
          throw badRequest('Mật khẩu hiện tại chưa đúng.');
        }
        if (pw.length < 4) {
          throw badRequest('Mật khẩu mới cần ít nhất 4 ký tự.');
        }
        const salt = randomHex(16);
        await c.execute('UPDATE users SET salt = ?, pw = ?, must_change = 0 WHERE id = ?', [
          salt,
          digestPassword(pw, salt),
          u.id,
        ]);
        await c.execute('DELETE FROM sessions WHERE uid = ? AND token <> ?', [u.id, s.token]);
        await writeAudit(c, u.id, 'password_change', 'users', u.id, null, null);
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/state', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      const s = req.authSession!;
      const data = await withConn(pool, (c) => buildAppState(c, u));
      res.json({ user: u, csrf: s.csrf, data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/save', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      if (u.role === 'cthdcv') {
        throw badRequest('Tài khoản CTHĐCV chỉ có quyền xem và giám sát; không được thay đổi dữ liệu nghiệp vụ.');
      }
      if (u.must_change) {
        throw badRequest('Đổi mật khẩu lần đầu trước khi nhập dữ liệu.');
      }
      const kind = String(req.body?.kind || '');
      const record = req.body?.record;
      const revision = req.body?.revision;

      const rid = await withTx(pool, (c) =>
        saveRecordTx(c, u, kind, record, revision, () => randomHex(10)),
      );
      res.json({ ok: true, id: rid });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
