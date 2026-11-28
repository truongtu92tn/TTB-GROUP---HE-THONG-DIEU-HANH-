import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AppConfig } from '../../config/index.js';
import { withTx, writeAudit } from '../../db/mysql.js';
import { buildSessionCookieOptions, requireAuth } from '../../middleware/auth.js';
import { digestPassword, randomHex, randomToken, stampVnFileWithSec } from '../../shared/crypto.js';
import { ROLES, roleForPerson, type PersonLike } from '../../shared/dept.js';
import { badRequest } from '../../shared/errors.js';

export function createUsersAdminRouter(pool: Pool, cfg: AppConfig): Router {
  const router = Router();
  const auth = requireAuth(pool);

  function ensureNotReadOnly(role: string) {
    if (role === 'cthdcv') {
      throw badRequest('Tài khoản CTHĐCV chỉ có quyền xem và giám sát; không được thay đổi dữ liệu nghiệp vụ.');
    }
  }

  router.post('/users/reset-all-passwords', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      ensureNotReadOnly(u.role);
      if (u.role !== 'admin') throw badRequest('Chỉ quản trị hệ thống được đặt lại mật khẩu.');

      const changed = await withTx(pool, async (c) => {
        const [rows] = await c.execute<RowDataPacket[]>('SELECT id FROM users WHERE active = 1');
        let count = 0;
        for (const row of rows) {
          const salt = randomHex(16);
          await c.execute('UPDATE users SET salt = ?, pw = ?, must_change = 1 WHERE id = ?', [
            salt,
            digestPassword('1234', salt),
            row.id,
          ]);
          count++;
        }
        await c.execute('DELETE FROM sessions');
        await writeAudit(c, u.id, 'reset_all_passwords', 'users', 'ALL_ACTIVE', null, {
          active_accounts: count,
          must_change: true,
          method: 'default_1234',
        });
        return count;
      });

      res.clearCookie('ttb_session', buildSessionCookieOptions(req, cfg, 0));
      res.json({ ok: true, reset: changed });
    } catch (err) {
      next(err);
    }
  });

  router.post('/users/reset-password', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      ensureNotReadOnly(u.role);
      if (u.role !== 'admin') throw badRequest('Chỉ quản trị hệ thống được đặt lại mật khẩu.');
      const target = String(req.body?.id || '').trim();
      if (!target) throw badRequest('Thiếu tài khoản cần đặt lại mật khẩu.');
      if (target === u.id) {
        throw badRequest('Không thể tự đặt lại mật khẩu của tài khoản quản trị đang đăng nhập.');
      }

      await withTx(pool, async (c) => {
        const [rows] = await c.execute<RowDataPacket[]>('SELECT id, active FROM users WHERE id = ?', [target]);
        if (rows.length === 0) throw badRequest('Không tìm thấy tài khoản cần đặt lại mật khẩu.');
        const salt = randomHex(16);
        await c.execute('UPDATE users SET salt = ?, pw = ?, must_change = 1 WHERE id = ?', [
          salt,
          digestPassword('1234', salt),
          target,
        ]);
        await c.execute('DELETE FROM sessions WHERE uid = ?', [target]);
        await writeAudit(c, u.id, 'reset_user_password', 'users', target, null, {
          must_change: true,
          method: 'default_1234',
          revoked_sessions: true,
          active: Boolean(rows[0].active),
        });
      });

      res.json({ ok: true, id: target, must_change: true, default_password: '1234' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/deactivate', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      ensureNotReadOnly(u.role);
      if (u.must_change) throw badRequest('Đổi mật khẩu lần đầu trước khi nhập dữ liệu.');
      const target = String(req.body?.id || '');
      if (u.role !== 'admin' || target === u.id) {
        throw badRequest('Quản trị được khóa tài khoản khác, không tự khóa.');
      }
      await withTx(pool, async (c) => {
        await c.execute('UPDATE users SET active = 0 WHERE id = ?', [target]);
        await c.execute('DELETE FROM sessions WHERE uid = ?', [target]);
        await writeAudit(c, u.id, 'deactivate', 'users', target, null, { active: false });
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/users', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      ensureNotReadOnly(u.role);
      if (u.must_change) throw badRequest('Đổi mật khẩu lần đầu trước khi nhập dữ liệu.');
      if (u.role !== 'admin') throw badRequest('Chỉ quản trị kỹ thuật được cấp tài khoản.');

      const uid = String(req.body?.id || '').trim();
      const role = String(req.body?.role || '');
      const pw = String(req.body?.password || '');
      const name = String(req.body?.name || uid);
      const dept = String(req.body?.dept || '');
      const position = String(req.body?.position || '');

      if (!uid || uid.length > 50 || !/^[a-zA-Z0-9_-]+$/.test(uid) || !ROLES.has(role) || pw.length < 4) {
        throw badRequest('Kiểm tra tên tài khoản, vai trò và mật khẩu ít nhất 4 ký tự.');
      }

      await withTx(pool, async (c) => {
        const [exists] = await c.execute<RowDataPacket[]>('SELECT 1 FROM users WHERE id = ?', [uid]);
        if (exists.length > 0) throw badRequest('Tên tài khoản đã tồn tại.');
        const salt = randomHex(16);
        await c.execute(
          'INSERT INTO users (id, name, role, dept, position, salt, pw, active, must_change) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)',
          [uid, name, role, dept, position, salt, digestPassword(pw, salt)],
        );
        await writeAudit(c, u.id, 'create_user', 'users', uid, null, { role, dept });
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/users/sync', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      ensureNotReadOnly(u.role);
      if (u.must_change) throw badRequest('Đổi mật khẩu lần đầu trước khi nhập dữ liệu.');
      if (u.role !== 'admin') throw badRequest('Chỉ quản trị kỹ thuật được đồng bộ tài khoản.');

      const result = await withTx(pool, async (c) => {
        const [rows] = await c.execute<RowDataPacket[]>(
          "SELECT payload FROM records WHERE kind = 'personnel' ORDER BY id",
        );
        const created: Array<[string, string, string, string, string]> = [];
        const skipped: string[] = [];

        for (const row of rows) {
          const person = JSON.parse(row.payload) as PersonLike;
          const uid = String(person.id || '').trim();
          if (!uid || uid.length > 50 || !/^[a-zA-Z0-9_-]+$/.test(uid)) {
            skipped.push(uid || '(thiếu mã nhân sự)');
            continue;
          }
          const [exists] = await c.execute<RowDataPacket[]>('SELECT 1 FROM users WHERE id = ?', [uid]);
          if (exists.length > 0) {
            skipped.push(uid);
            continue;
          }
          const role = roleForPerson(person);
          const pw = randomToken(14);
          const salt = randomHex(16);
          await c.execute(
            'INSERT INTO users (id, name, role, dept, position, salt, pw, active, must_change) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)',
            [uid, person.name || uid, role, person.dept || '', person.position || '', salt, digestPassword(pw, salt)],
          );
          created.push([uid, person.name || uid, pw, role, person.dept || '']);
          await writeAudit(c, u.id, 'sync_create_user', 'users', uid, null, {
            role,
            dept: person.dept || '',
            source: 'personnel',
          });
        }

        let credentialFileName: string | null = null;
        if (created.length > 0) {
          try {
            fs.mkdirSync(cfg.dataDir, { recursive: true, mode: 0o700 });
            credentialFileName = `TAI_KHOAN_NHAN_SU_${stampVnFileWithSec()}.txt`;
            const lines = [
              'TTB GROUP - TAI KHOAN KHOI TAO',
              'Chi cap phat rieng cho nguoi dung; bat buoc doi mat khau lan dau.',
              '',
              ...created.map(([uid, name, pw, role, dept]) => `${uid} | ${name} | ${pw} | ${role} | ${dept}`),
            ];
            fs.writeFileSync(path.join(cfg.dataDir, credentialFileName), lines.join('\n') + '\n', {
              encoding: 'utf8',
              mode: 0o600,
            });
          } catch (err) {
            console.warn('[SYNC] Không ghi được file credential:', (err as Error).message);
          }
        }

        return {
          ok: true,
          created: created.length,
          skipped: skipped.length,
          skipped_ids: skipped,
          credential_file: credentialFileName,
        };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/delete-personnel', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      ensureNotReadOnly(u.role);
      if (u.must_change) throw badRequest('Đổi mật khẩu lần đầu trước khi nhập dữ liệu.');
      if (u.role !== 'admin') throw badRequest('Chỉ quản trị hệ thống được xóa hồ sơ nhân sự.');
      const rid = String(req.body?.id || '').trim();

      await withTx(pool, async (c) => {
        const [rows] = await c.execute<RowDataPacket[]>(
          "SELECT * FROM records WHERE id = ? AND kind = 'personnel'",
          [rid],
        );
        if (rows.length === 0) throw badRequest('Không tìm thấy hồ sơ nhân sự cần xóa.');
        const [uRows] = await c.execute<RowDataPacket[]>('SELECT 1 FROM users WHERE id = ?', [rid]);
        if (uRows.length > 0) {
          throw badRequest('Hồ sơ đang có tài khoản đăng nhập. Hãy khóa tài khoản trước; sau đó kiểm tra các phân công liên quan rồi mới xóa hồ sơ.');
        }

        const [refRows] = await c.execute<RowDataPacket[]>(
          "SELECT id, kind, payload FROM records WHERE kind <> 'personnel'",
        );
        const refs: string[] = [];
        for (const refRow of refRows) {
          const payload = JSON.parse(refRow.payload) as Record<string, unknown>;
          const ids = ['owner', 'confirmer', 'assigned_by', 'sender', 'receiver', 'approver'].map((k) =>
            String(payload[k] || ''),
          );
          if (ids.includes(rid)) refs.push(String(refRow.kind));
        }
        if (refs.length > 0) {
          const labels: Record<string, string> = {
            tasks: 'công việc',
            handoffs: 'phối hợp liên ban',
            decisions: 'quyết định',
          };
          const counts = new Map<string, number>();
          for (const k of refs) counts.set(k, (counts.get(k) || 0) + 1);
          const detail = Array.from(counts.entries())
            .map(([k, cnt]) => `${labels[k] || k}: ${cnt}`)
            .join(', ');
          throw badRequest(
            `Không thể xóa vì hồ sơ đang được tham chiếu (${detail}). Hãy chuyển người phụ trách/xác nhận sang nhân sự khác trước.`,
          );
        }

        const before = JSON.parse(rows[0].payload);
        await c.execute("DELETE FROM records WHERE id = ? AND kind = 'personnel'", [rid]);
        await writeAudit(c, u.id, 'delete', 'personnel', rid, before, null);
      });

      res.json({ ok: true, deleted: 1 });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/delete-task', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      ensureNotReadOnly(u.role);
      if (u.must_change) throw badRequest('Đổi mật khẩu lần đầu trước khi nhập dữ liệu.');
      if (u.role !== 'admin') throw badRequest('Chỉ tài khoản quản trị được xóa công việc.');
      const rid = String(req.body?.id || '');
      const revision = req.body?.revision;

      await withTx(pool, async (c) => {
        const [rows] = await c.execute<RowDataPacket[]>(
          "SELECT * FROM records WHERE id = ? AND kind = 'tasks' FOR UPDATE",
          [rid],
        );
        if (rows.length === 0) throw badRequest('Không tìm thấy công việc cần xóa.');
        if (revision !== rows[0].rev) {
          throw badRequest('Công việc đã thay đổi. Tải lại danh sách trước khi xóa.');
        }
        const before = JSON.parse(rows[0].payload);
        await c.execute("DELETE FROM records WHERE id = ? AND kind = 'tasks'", [rid]);
        await writeAudit(c, u.id, 'delete', 'tasks', rid, before, null);
      });

      res.json({ ok: true, deleted: 1 });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/delete-all-tasks', auth, async (req, res, next) => {
    try {
      const u = req.authUser!;
      ensureNotReadOnly(u.role);
      if (u.must_change) throw badRequest('Đổi mật khẩu lần đầu trước khi nhập dữ liệu.');
      if (u.role !== 'admin') throw badRequest('Chỉ tài khoản quản trị được xóa toàn bộ công việc.');
      const confirmation = String(req.body?.confirmation || '');
      if (confirmation !== 'XOA TOAN BO CONG VIEC') {
        throw badRequest('Nội dung xác nhận chưa chính xác.');
      }

      const deleted = await withTx(pool, async (c) => {
        const [rows] = await c.execute<RowDataPacket[]>(
          "SELECT id, payload FROM records WHERE kind = 'tasks' FOR UPDATE",
        );
        for (const row of rows) {
          const before = JSON.parse(row.payload);
          await writeAudit(c, u.id, 'delete_all', 'tasks', String(row.id), before, null);
        }
        await c.execute("DELETE FROM records WHERE kind = 'tasks'");
        return rows.length;
      });

      res.json({ ok: true, deleted });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
