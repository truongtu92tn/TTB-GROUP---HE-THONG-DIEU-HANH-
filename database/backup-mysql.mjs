/**
 * Sao lưu toàn bộ dữ liệu MySQL/MariaDB của TTB Điều hành ra file .sql trong private/backups/.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from '../backend/node_modules/mysql2/promise.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'backend', 'package.json'));
const dotenv = require('dotenv');
for (const envFile of [process.env.TTB_ENV_FILE, path.join(root, '.env')].filter(Boolean)) {
  if (fs.existsSync(envFile)) {
    dotenv.config({ path: envFile });
    break;
  }
}

const host = process.env.DB_HOST || '127.0.0.1';
const port = Number(process.env.DB_PORT || 3306);
const user = process.env.DB_USER || 'root';
const password = process.env.DB_PASSWORD ?? '';
const database = process.env.DB_NAME || 'ttb_dieu_hanh';
const dataDir = path.resolve(root, process.env.TTB_DATA_DIR || './private');
const backupDir = path.join(dataDir, 'backups');

function sqlLit(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  const s = String(v)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\0/g, '');
  return `'${s}'`;
}

async function main() {
  fs.mkdirSync(backupDir, { recursive: true });
  const now = new Date();
  const vn = new Date(now.getTime() + 7 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${vn.getUTCFullYear()}${pad(vn.getUTCMonth() + 1)}${pad(vn.getUTCDate())}_${pad(vn.getUTCHours())}${pad(vn.getUTCMinutes())}${pad(vn.getUTCSeconds())}`;
  const outFile = path.join(backupDir, `ttb_mysql_${stamp}.sql`);

  const conn = await mysql.createConnection({ host, port, user, password, database, charset: 'utf8mb4' });
  try {
    const lines = [
      `-- TTB Điều hành MySQL Backup (${stamp} GMT+7, DB: ${database})`,
      'SET NAMES utf8mb4;',
      'SET FOREIGN_KEY_CHECKS = 0;',
      '',
    ];

    const [users] = await conn.query('SELECT id, name, role, dept, position, salt, pw, active, must_change FROM users ORDER BY id');
    for (const u of users) {
      lines.push(
        `INSERT INTO users (id, name, role, dept, position, salt, pw, active, must_change) VALUES (${sqlLit(u.id)}, ${sqlLit(u.name)}, ${sqlLit(u.role)}, ${sqlLit(u.dept)}, ${sqlLit(u.position)}, ${sqlLit(u.salt)}, ${sqlLit(u.pw)}, ${Number(u.active)}, ${Number(u.must_change)}) ON DUPLICATE KEY UPDATE name=VALUES(name), role=VALUES(role), dept=VALUES(dept), position=VALUES(position), salt=VALUES(salt), pw=VALUES(pw), active=VALUES(active), must_change=VALUES(must_change);`,
      );
    }
    lines.push('');

    const [records] = await conn.query('SELECT id, kind, payload, rev, updated FROM records ORDER BY kind, id');
    for (const r of records) {
      lines.push(
        `INSERT INTO records (id, kind, payload, rev, updated) VALUES (${sqlLit(r.id)}, ${sqlLit(r.kind)}, ${sqlLit(r.payload)}, ${Number(r.rev)}, ${sqlLit(r.updated)}) ON DUPLICATE KEY UPDATE payload=VALUES(payload), rev=VALUES(rev), updated=VALUES(updated);`,
      );
    }
    lines.push('');

    const [audits] = await conn.query('SELECT seq, at, actor, action, kind, rid, before_json, after_json FROM audit ORDER BY seq');
    for (const a of audits) {
      lines.push(
        `INSERT IGNORE INTO audit (seq, at, actor, action, kind, rid, before_json, after_json) VALUES (${Number(a.seq)}, ${sqlLit(a.at)}, ${sqlLit(a.actor)}, ${sqlLit(a.action)}, ${sqlLit(a.kind)}, ${sqlLit(a.rid)}, ${sqlLit(a.before_json)}, ${sqlLit(a.after_json)});`,
      );
    }
    lines.push('');
    lines.push('SET FOREIGN_KEY_CHECKS = 1;');

    fs.writeFileSync(outFile, `${lines.join('\n')}\n`, 'utf8');
    console.log(`[OK] Đã sao lưu MySQL (${users.length} users, ${records.length} records, ${audits.length} audit) -> ${outFile}`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('[ERR] Sao lưu MySQL thất bại:', err);
  process.exit(1);
});
