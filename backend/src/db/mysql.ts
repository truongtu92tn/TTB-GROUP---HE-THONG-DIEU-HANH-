import fs from 'node:fs';
import path from 'node:path';
import mysql, { type Pool, type PoolConnection, type RowDataPacket } from 'mysql2/promise';
import type { AppConfig } from '../config/index.js';
import { digestPassword, nowIso, randomHex, randomToken } from '../shared/crypto.js';
import { KINDS } from '../shared/dept.js';

export type DbConn = PoolConnection;

export function createDbPool(cfg: AppConfig): Pool {
  return mysql.createPool({
    host: cfg.db.host,
    port: cfg.db.port,
    user: cfg.db.user,
    password: cfg.db.password,
    database: cfg.db.database,
    charset: 'utf8mb4',
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: false,
  });
}

export async function withConn<T>(pool: Pool, fn: (c: PoolConnection) => Promise<T>): Promise<T> {
  const c = await pool.getConnection();
  try {
    return await fn(c);
  } finally {
    c.release();
  }
}

export async function withTx<T>(pool: Pool, fn: (c: PoolConnection) => Promise<T>): Promise<T> {
  const c = await pool.getConnection();
  await c.beginTransaction();
  try {
    const res = await fn(c);
    await c.commit();
    return res;
  } catch (err) {
    await c.rollback();
    throw err;
  } finally {
    c.release();
  }
}

export async function writeAudit(
  c: PoolConnection,
  actor: string,
  action: string,
  kind: string,
  rid: string,
  before: unknown,
  after: unknown,
): Promise<void> {
  await c.execute(
    'INSERT INTO audit (at, actor, action, kind, rid, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [
      nowIso(),
      actor,
      action,
      kind,
      rid,
      JSON.stringify(before ?? null),
      JSON.stringify(after ?? null),
    ],
  );
}

export async function initDatabase(pool: Pool, cfg: AppConfig): Promise<void> {
  await withConn(pool, async (c) => {
    const statements = [
      `CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL,
        dept VARCHAR(255) NOT NULL DEFAULT '',
        position VARCHAR(255) NOT NULL DEFAULT '',
        salt VARCHAR(64) NOT NULL,
        pw VARCHAR(128) NOT NULL,
        active TINYINT(1) NOT NULL DEFAULT 1,
        must_change TINYINT(1) NOT NULL DEFAULT 1,
        INDEX idx_users_role (role),
        INDEX idx_users_active (active)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token VARCHAR(128) NOT NULL PRIMARY KEY,
        uid VARCHAR(64) NOT NULL,
        csrf VARCHAR(128) NOT NULL,
        expires DOUBLE NOT NULL,
        INDEX idx_sessions_uid (uid),
        INDEX idx_sessions_expires (expires)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS records (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        kind VARCHAR(32) NOT NULL,
        payload LONGTEXT NOT NULL,
        rev INT NOT NULL DEFAULT 1,
        updated VARCHAR(64) NOT NULL,
        INDEX idx_records_kind_updated (kind, updated)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS audit (
        seq BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        at VARCHAR(64) NOT NULL,
        actor VARCHAR(64) NOT NULL,
        action VARCHAR(64) NOT NULL,
        kind VARCHAR(32) NOT NULL,
        rid VARCHAR(64) NOT NULL,
        before_json LONGTEXT NULL,
        after_json LONGTEXT NULL,
        INDEX idx_audit_kind_rid (kind, rid),
        INDEX idx_audit_at (at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS attempts (
        ip VARCHAR(64) NOT NULL PRIMARY KEY,
        count INT NOT NULL DEFAULT 0,
        start DOUBLE NOT NULL DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ];

    for (const sql of statements) {
      await c.query(sql);
    }

    // Trigger bảo toàn append-only cho bảng audit (bỏ qua nếu hosting hạn chế quyền TRIGGER)
    try {
      await c.query('DROP TRIGGER IF EXISTS no_audit_update');
      await c.query(`CREATE TRIGGER no_audit_update BEFORE UPDATE ON audit FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'append only'`);
      await c.query('DROP TRIGGER IF EXISTS no_audit_delete');
      await c.query(`CREATE TRIGGER no_audit_delete BEFORE DELETE ON audit FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'append only'`);
    } catch (err) {
      console.warn('[DB] Cảnh báo: không tạo được trigger append-only trên audit:', (err as Error).message);
    }

    const [rows] = await c.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM users');
    const count = Number(rows[0]?.cnt ?? 0);
    if (count === 0) {
      const credentials: string[] = [];
      for (const [uid, name, role] of [
        ['quan_tri', 'Quản trị hệ thống', 'admin'],
        ['chu_tich', 'Chủ tịch HĐQT', 'chair'],
      ]) {
        const password = randomToken(15);
        const salt = randomHex(16);
        await c.execute(
          'INSERT INTO users (id, name, role, dept, position, salt, pw, active, must_change) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)',
          [uid, name, role, 'Lãnh đạo', '', salt, digestPassword(password, salt)],
        );
        credentials.push(`${uid}: ${password}`);
      }

      try {
        fs.mkdirSync(cfg.dataDir, { recursive: true, mode: 0o700 });
        const initFile = path.join(cfg.dataDir, 'TAI_KHOAN_KHOI_TAO.txt');
        fs.writeFileSync(
          initFile,
          'Đổi mật khẩu ngay sau đăng nhập. Bàn giao riêng từng người.\n' + credentials.join('\n'),
          { encoding: 'utf8', mode: 0o600 },
        );
      } catch (err) {
        console.warn('[DB] Không ghi được file TAI_KHOAN_KHOI_TAO.txt:', (err as Error).message);
      }

      if (fs.existsSync(cfg.seedPath)) {
        const seed = JSON.parse(fs.readFileSync(cfg.seedPath, 'utf8')) as Record<string, Array<{ id: string }>>;
        for (const kind of KINDS) {
          for (const rec of seed[kind] ?? []) {
            await c.execute(
              'INSERT IGNORE INTO records (id, kind, payload, rev, updated) VALUES (?, ?, ?, 1, ?)',
              [rec.id, kind, JSON.stringify(rec), nowIso()],
            );
          }
        }
        await writeAudit(c, 'system', 'initialize', 'system', 'seed', null, {
          source: 'Phân công ngày 12/11 và quy định triển khai 13/11; chưa nhập tiền thực tế',
        });
      }
      console.log('TTB đã khởi tạo CSDL mới. Tài khoản lần đầu lưu tại private/TAI_KHOAN_KHOI_TAO.txt.');
    }
  });
}
