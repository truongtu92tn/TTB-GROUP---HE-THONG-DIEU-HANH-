/**
 * Kiểm thử tích hợp toàn diện Backend Node.js + MySQL/MariaDB thật
 * Bao phủ toàn bộ smoke_test.py + migrate SQLite + Handoffs + Excel/Word + Import hàng loạt + Audit trigger.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import mysql from '../../backend/node_modules/mysql2/promise.js';
import { loadConfig } from '../../backend/dist/config/index.js';
import { createDbPool, initDatabase } from '../../backend/dist/db/mysql.js';
import { createApp } from '../../backend/dist/app.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(root, 'backend', 'package.json'));
const ExcelJS = require('exceljs');
const DB_NAME = process.env.TEST_DB_NAME || 'ttb_dieu_hanh_test';
const DB_HOST = process.env.DB_HOST || '127.0.0.1';
const DB_PORT = Number(process.env.DB_PORT || 3306);
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD ?? '';

class TestClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = '';
    this.csrf = '';
  }

  async request(subPath, body = undefined, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    if (this.cookie) headers['Cookie'] = this.cookie;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['X-CSRF-Token'] = this.csrf;
    }
    const res = await fetch(`${this.baseUrl}/api/${subPath}`, {
      method: body !== undefined ? 'POST' : 'GET',
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const m = /ttb_session=([^;]+)/.exec(setCookie);
      if (m) this.cookie = m[1] ? `ttb_session=${m[1]}` : '';
    }
    const ctype = res.headers.get('content-type') || '';
    if (ctype.includes('application/json')) {
      return { status: res.status, data: await res.json(), headers: res.headers };
    }
    return { status: res.status, buffer: Buffer.from(await res.arrayBuffer()), headers: res.headers };
  }

  async login(username, password) {
    const r = await this.request('login', { username, password });
    assert.equal(r.status, 200, `Login ${username} failed: ${JSON.stringify(r.data)}`);
    const st = await this.request('state');
    assert.equal(st.status, 200);
    this.csrf = st.data.csrf;
    return st.data;
  }

  async changePassword(current, password = 'TestPassword_12345') {
    const r = await this.request('password', { current, password });
    assert.equal(r.status, 200, `Change password failed: ${JSON.stringify(r.data)}`);
  }

  async save(kind, record, revision = undefined) {
    return this.request('save', { kind, record, revision });
  }
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttb-test-'));
  const adminConn = await mysql.createConnection({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD,
    multipleStatements: true,
    charset: 'utf8mb4',
  });

  await adminConn.query(`DROP DATABASE IF EXISTS \`${DB_NAME}\``);
  await adminConn.query(`CREATE DATABASE \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await adminConn.end();

  const cfg = loadConfig();
  cfg.dataDir = tmpDir;
  cfg.publicDir = path.join(root, 'frontend', 'dist');
  cfg.seedPath = path.join(root, 'seed.json');
  cfg.db = { host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASSWORD, database: DB_NAME };

  const pool = createDbPool(cfg);
  await initDatabase(pool, cfg);
  const app = createApp(pool, cfg);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[TEST] Server running at ${baseUrl} (DB: ${DB_NAME})`);

  try {
    // 1. Health & version check
    const hr = await fetch(`${baseUrl}/health/ready`);
    assert.equal(hr.status, 200);
    const hrJson = await hr.json();
    assert.equal(hrJson.status, 'ready');
    assert.equal(hrJson.db, 'mysql');

    // 2. Đọc file khởi tạo và đăng nhập admin
    const initLines = fs
      .readFileSync(path.join(tmpDir, 'TAI_KHOAN_KHOI_TAO.txt'), 'utf8')
      .trim()
      .split(/\r?\n/)
      .slice(1);
    const creds = Object.fromEntries(initLines.map((l) => l.split(': ', 2)));
    const admin = new TestClient(baseUrl);
    await admin.login('quan_tri', creds.quan_tri);
    await admin.changePassword(creds.quan_tri);

    // 3. Tạo các tài khoản đại diện
    for (const [id, role, dept] of [
      ['ceo', 'ceo', 'Lãnh đạo'],
      ['acct', 'accountant', 'Ban Kế toán'],
      ['staff', 'staff', 'Ban Kế toán'],
      ['head', 'head', 'Ban Kế toán'],
      ['fin', 'finance', 'Ban Tài chính Đầu tư'],
      ['kd_head', 'head', 'Ban Kinh doanh'],
    ]) {
      const r = await admin.request('users', {
        id,
        name: id,
        role,
        dept,
        password: 'InitPassword_1234',
      });
      assert.equal(r.status, 200, `Create ${id} failed: ${JSON.stringify(r.data)}`);
    }

    const clients = {};
    for (const id of ['ceo', 'acct', 'staff', 'head', 'fin', 'kd_head']) {
      const cl = new TestClient(baseUrl);
      await cl.login(id, 'InitPassword_1234');
      await cl.changePassword('InitPassword_1234');
      clients[id] = cl;
    }
    const { ceo, acct, staff, head, fin, kd_head } = clients;

    // 4. Kiểm tra 55 hồ sơ khởi tạo từ seed.json
    const st0 = await ceo.request('state');
    assert.equal(st0.data.data.personnel.length, 55);

    // 5. Tạo công việc & tự cấp mã KT-001 (ceo là owner từ cấp Phó ban trở lên, staff thực hiện, head nghiệm thu)
    const rec = {
      title: 'Test giao việc',
      owner: 'ceo',
      executor: 'staff',
      reviewer: 'head',
      dept: 'Ban Kế toán',
      priority: 'P1',
      due: '2026-12-13T15:00',
      expected: '10 hồ sơ',
      status: 'doing',
      period: 'week',
      timeline: [{ title: 'Bước 1', due: '2026-12-10', completed: false }],
    };
    const cRes = await ceo.save('tasks', rec);
    assert.equal(cRes.status, 200, JSON.stringify(cRes.data));
    const rid = cRes.data.id;

    let tasks = (await ceo.request('state')).data.data.tasks;
    let r = tasks.find((x) => x.id === rid);
    assert.equal(r.task_code, 'KT-001');
    const rev1 = r._rev;

    // Kiểm tra mã KT-002 tiếp theo cho Ban Kế toán bằng task-code-preview
    const previewKt = await ceo.request('task-code-preview?dept=' + encodeURIComponent('Ban Kế toán'));
    assert.equal(previewKt.data.task_code, 'KT-002');

    // 6. Staff không sửa được vùng 1, không tự nghiệm thu, không sửa completion vùng 3
    const rDue = await staff.save('tasks', { ...r, due: '2026-12-15T15:00' }, rev1);
    assert.equal(rDue.status, 200); // server giữ nguyên giá trị vùng 1 cũ
    const afterStaffDue = (await ceo.request('state')).data.data.tasks.find((x) => x.id === rid);
    assert.equal(afterStaffDue.due, '2026-12-13T15:00', 'Vùng 1 phải được bảo toàn khi staff sửa');

    const rAcceptSelf = await staff.save(
      'tasks',
      { ...afterStaffDue, status: 'accepted', result: 'done' },
      afterStaffDue._rev,
    );
    assert.equal(rAcceptSelf.status, 400);

    // Staff đánh dấu hoàn thành Timeline bước 1 & gửi nghiệm thu
    const rSubmit = await staff.save(
      'tasks',
      {
        ...afterStaffDue,
        status: 'submitted',
        result: 'done',
        timeline: [{ title: 'Bước 1', due: '2026-12-10', completed: true }],
      },
      afterStaffDue._rev,
    );
    assert.equal(rSubmit.status, 200, JSON.stringify(rSubmit.data));

    const rr = (await ceo.request('state')).data.data.tasks.find((x) => x.id === rid);
    assert.equal(rr.timeline[0].completed, true);
    assert.equal(rr.timeline[0].completed_by, 'staff');

    // Trưởng ban nghiệm thu + tính work_score = (80+90)/2 = 85
    const rAccept = await head.save(
      'tasks',
      { ...rr, status: 'accepted', completion: 100, timing: 80, quality: 90, review_note: 'Đạt' },
      rr._rev,
    );
    assert.equal(rAccept.status, 200, JSON.stringify(rAccept.data));
    const acceptedTask = (await ceo.request('state')).data.data.tasks.find((x) => x.id === rid);
    assert.equal(acceptedTask.work_score, 85);

    // 7. Xung đột sửa đồng thời -> 409
    assert.equal((await ceo.save('tasks', r, rev1)).status, 409);

    // 8. Trưởng ban không được giao nhân sự ban khác
    assert.equal(
      (await head.save('tasks', { ...rec, owner: 'kd_head', dept: 'Ban khác' })).status,
      400,
    );

    // 9. Tài chính: chỉ Kế toán xác nhận số dư; chống trùng số dư gốc; staff không thấy finance
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
    const cash = {
      title: 'Số dư kiểm thử',
      type: 'opening',
      entity: 'Pháp nhân kiểm thử',
      amount: 1_000_000_000,
      date: today,
      status: 'verified',
      evidence: 'Sao kê ngân hàng',
    };
    assert.equal((await ceo.save('finance', cash)).status, 400);
    assert.equal((await acct.save('finance', cash)).status, 200);
    assert.equal((await acct.save('finance', cash)).status, 400); // trùng opening
    const fRec = (await acct.request('state')).data.data.finance[0];
    assert.equal((await fin.save('finance', { ...fRec, status: 'pending', amount: 10 }, fRec._rev)).status, 400);
    assert.deepEqual((await staff.request('state')).data.data.finance, []);

    // 10. Phối hợp liên ban đa ban
    const handoff = {
      title: 'Phối hợp kiểm thử',
      sender: 'head',
      due: '2026-12-20T17:00',
      request: 'Gửi hồ sơ đối chiếu',
      status: 'sent',
      participants: [{ dept: 'Ban Kinh doanh', receiver: 'kd_head', status: 'sent', response: '', evidence: '' }],
    };
    const hCreate = await head.save('handoffs', handoff);
    assert.equal(hCreate.status, 200, JSON.stringify(hCreate.data));
    const hRec = (await kd_head.request('state')).data.data.handoffs.find((x) => x.id === hCreate.data.id);
    const hReply = await kd_head.save(
      'handoffs',
      {
        ...hRec,
        participants: [{ ...hRec.participants[0], status: 'submitted', response: 'Đã bàn giao đủ', evidence: 'BB-01' }],
      },
      hRec._rev,
    );
    assert.equal(hReply.status, 200, JSON.stringify(hReply.data));
    const hWait = (await head.request('state')).data.data.handoffs.find((x) => x.id === hCreate.data.id);
    assert.equal(hWait.status, 'waiting_close');
    assert.equal((await head.save('handoffs', { ...hWait, status: 'closed' }, hWait._rev)).status, 200);

    // 11. Nhật ký quyết định
    const decRes = await staff.save('decisions', {
      title: 'Quyết định thử',
      owner: 'staff',
      approver: 'ceo',
      due: '2026-12-13T12:00',
      dept: 'Ban Kế toán',
      status: 'pending',
    });
    assert.equal(decRes.status, 200);
    const decObj = (await ceo.request('state')).data.data.decisions.find((x) => x.id === decRes.data.id);
    assert.equal((await ceo.save('decisions', { ...decObj, status: 'approved' }, decObj._rev)).status, 200);

    // 12. Nhập Excel hàng loạt & xuất Excel / Word
    const tpl = await ceo.request('task-import-template.xlsx');
    assert.equal(tpl.status, 200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(tpl.buffer);
    const ws = wb.getWorksheet('NHAP_CONG_VIEC');
    ws.getRow(2).getCell(3).value = 'Việc nhập từ Excel';
    ws.getRow(2).getCell(4).value = 'KT';
    ws.getRow(2).getCell(5).value = 'head';
    ws.getRow(2).getCell(6).value = 'staff';
    ws.getRow(2).getCell(8).value = '20/12/2026 17:00';
    ws.getRow(2).getCell(11).value = 'Hoàn tất đối chiếu';
    const b64 = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');

    const impPrev = await ceo.request('import-tasks', { file_base64: b64, confirm: false });
    assert.equal(impPrev.status, 200, JSON.stringify(impPrev.data));
    assert.equal(impPrev.data.valid_count, 1);

    const impOk = await ceo.request('import-tasks', { file_base64: b64, confirm: true });
    assert.equal(impOk.status, 200);
    assert.equal(impOk.data.created, 1);

    const expAll = await ceo.request('export.xlsx');
    assert.equal(expAll.status, 200);
    assert.ok(expAll.buffer.length > 1000);

    const expDocx = await ceo.request('export-module.docx?kind=tasks');
    assert.equal(expDocx.status, 200);
    assert.ok(expDocx.buffer.length > 1000);

    // 13. Khóa tài khoản & chặn phiên
    assert.equal((await admin.request('deactivate', { id: 'staff' })).status, 200);
    assert.equal((await staff.request('state')).status, 401);

    // 14. Kiểm tra trigger append-only trên bảng audit
    await assert.rejects(
      pool.query("UPDATE audit SET action = 'hacked' WHERE seq = 1"),
      /append only/,
    );
    await assert.rejects(pool.query('DELETE FROM audit WHERE seq = 1'), /append only/);

    // 15. Kiểm tra migrate dữ liệu thật từ private/ttb.sqlite3 (65 users, 129 records, 622 audit)
    const sqliteSeedPath = path.join(root, 'database', 'seed_from_sqlite.sql');
    if (fs.existsSync(sqliteSeedPath)) {
      const migConn = await mysql.createConnection({
        host: DB_HOST,
        port: DB_PORT,
        user: DB_USER,
        password: DB_PASSWORD,
        multipleStatements: true,
        charset: 'utf8mb4',
      });
      await migConn.query(`DROP DATABASE IF EXISTS \`${DB_NAME}_mig\``);
      await migConn.query(`CREATE DATABASE \`${DB_NAME}_mig\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
      await migConn.changeUser({ database: `${DB_NAME}_mig` });
      await migConn.query(fs.readFileSync(path.join(root, 'database', 'migrations', '0001_init_schema.sql'), 'utf8'));
      await migConn.query(fs.readFileSync(sqliteSeedPath, 'utf8'));
      const [[uCnt]] = await migConn.query('SELECT COUNT(*) AS c FROM users');
      const [[rCnt]] = await migConn.query('SELECT COUNT(*) AS c FROM records');
      const [[aCnt]] = await migConn.query('SELECT COUNT(*) AS c FROM audit');
      assert.equal(Number(uCnt.c), 65);
      assert.equal(Number(rCnt.c), 129);
      assert.equal(Number(aCnt.c), 622);
      await migConn.query(`DROP DATABASE IF EXISTS \`${DB_NAME}_mig\``);
      await migConn.end();
    }

    console.log('ALL BACKEND + MYSQL INTEGRATION ASSERTIONS PASSED!');
  } finally {
    server.close();
    await pool.end();
    const cleanup = await mysql.createConnection({ host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASSWORD });
    await cleanup.query(`DROP DATABASE IF EXISTS \`${DB_NAME}\``);
    await cleanup.end();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('INTEGRATION TEST FAILED:', err);
  process.exit(1);
});
