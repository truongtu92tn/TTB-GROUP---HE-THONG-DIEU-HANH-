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

const schemaPath = path.join(root, 'database', 'migrations', '0001_init_schema.sql');
const seedSqlPath = path.join(root, 'database', 'seed_from_sqlite.sql');

const host = process.env.DB_HOST || '127.0.0.1';
const port = Number(process.env.DB_PORT || 3306);
const user = process.env.DB_USER || 'root';
const password = process.env.DB_PASSWORD ?? '';
const database = process.env.DB_NAME || 'ttb_dieu_hanh';
const withSqliteData = process.argv.includes('--with-sqlite-data');

async function main() {
  const conn = await mysql.createConnection({
    host,
    port,
    user,
    password,
    multipleStatements: true,
    charset: 'utf8mb4',
  });

  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    await conn.changeUser({ database });

    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await conn.query(schemaSql);
    console.log(`[OK] Đã tạo schema bảng trong database "${database}".`);

    if (withSqliteData) {
      if (!fs.existsSync(seedSqlPath)) {
        throw new Error(`Chưa có ${seedSqlPath}. Hãy chạy python database/export_sqlite_to_mysql.py trước.`);
      }
      const dataSql = fs.readFileSync(seedSqlPath, 'utf8');
      await conn.query(dataSql);
      const [[uCnt]] = await conn.query('SELECT COUNT(*) AS c FROM users');
      const [[rCnt]] = await conn.query('SELECT COUNT(*) AS c FROM records');
      const [[aCnt]] = await conn.query('SELECT COUNT(*) AS c FROM audit');
      console.log(`[OK] Đã nạp dữ liệu từ SQLite -> MySQL: ${uCnt.c} users, ${rCnt.c} records, ${aCnt.c} audit.`);
    }
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('[ERR]', err);
  process.exit(1);
});
