/**
 * Kiểm thử Chrome Headless CDP DOM Audit (tuyệt đối ẩn ngầm, không mở cửa sổ GUI)
 * Chạy trên ứng dụng Node.js + MySQL/MariaDB thật, xác nhận giao diện React + AntD + AG Grid
 * và chụp ảnh màn hình thật để kiểm chứng.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from '../../backend/node_modules/mysql2/promise.js';
import { loadConfig } from '../../backend/dist/config/index.js';
import { createDbPool, initDatabase } from '../../backend/dist/db/mysql.js';
import { createApp } from '../../backend/dist/app.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DB_NAME = 'ttb_dieu_hanh_cdp_test';

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(msg.params);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.consoleErrors.push(msg.params);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`JS Eval error: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }
  close() {
    this.ws.close();
  }
}

async function waitForSelector(cdp, selector, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await cdp.evalJs(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timeout waiting for selector: ${selector}`);
}

async function main() {
  assert.ok(fs.existsSync(CHROME_PATH), `Không tìm thấy Chrome tại ${CHROME_PATH}`);
  const artifactsDir = path.join(root, '.task-artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttb-cdp-'));
  const chromeProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'ttb-chrome-'));

  const adminConn = await mysql.createConnection({
    host: '127.0.0.1',
    port: 3306,
    user: 'root',
    password: '',
    multipleStatements: true,
    charset: 'utf8mb4',
  });
  await adminConn.query(`DROP DATABASE IF EXISTS \`${DB_NAME}\``);
  await adminConn.query(`CREATE DATABASE \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await adminConn.changeUser({ database: DB_NAME });
  await adminConn.query(fs.readFileSync(path.join(root, 'database', 'migrations', '0001_init_schema.sql'), 'utf8'));
  const sqliteSeed = path.join(root, 'database', 'seed_from_sqlite.sql');
  if (fs.existsSync(sqliteSeed)) {
    await adminConn.query(fs.readFileSync(sqliteSeed, 'utf8'));
  }
  await adminConn.end();

  const cfg = loadConfig();
  cfg.dataDir = tmpDir;
  cfg.publicDir = path.join(root, 'frontend', 'dist');
  cfg.seedPath = path.join(root, 'seed.json');
  cfg.db = { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: DB_NAME };

  const pool = createDbPool(cfg);
  await initDatabase(pool, cfg);

  // Tạo tài khoản test riêng cho phiên kiểm thử CDP (không chạm user thật)
  const { digestPassword, randomHex } = await import('../../backend/dist/shared/crypto.js');
  const salt = randomHex(16);
  await pool.execute(
    'INSERT INTO users (id, name, role, dept, position, salt, pw, active, must_change) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0)',
    ['cdp_ceo', 'CEO Kiểm thử', 'ceo', 'Lãnh đạo', 'Tổng giám đốc', salt, digestPassword('CdpTest@2026', salt)],
  );

  const app = createApp(pool, cfg);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const appUrl = `http://127.0.0.1:${port}/`;

  const cdpPort = 9333;
  const chrome = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${chromeProfile}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  try {
    let targetWs = '';
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        const list = await res.json();
        const page = list.find((x) => x.type === 'page');
        if (page?.webSocketDebuggerUrl) {
          targetWs = page.webSocketDebuggerUrl;
          break;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(targetWs, 'Không kết nối được Chrome DevTools CDP');

    const cdp = new CdpClient(targetWs);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: appUrl });
    await waitForSelector(cdp, 'input[autocomplete="username"]');

    // Kiểm tra logo tải thực tế (naturalWidth > 0)
    const logoWidth = await cdp.evalJs(`document.querySelector('img[alt="TTB Group"]')?.naturalWidth || 0`);
    assert.ok(logoWidth > 0, `Logo TTB không tải được (naturalWidth=${logoWidth})`);

    // Đăng nhập bằng CDP tương tác input + submit
    await cdp.evalJs(`(() => {
      const setVal = (el, v) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      setVal(document.querySelector('input[autocomplete="username"]'), 'cdp_ceo');
      setVal(document.querySelector('input[autocomplete="current-password"]'), 'CdpTest@2026');
      document.querySelector('button[type="submit"]').click();
    })()`);

    await waitForSelector(cdp, '.kpi-grid', 12000);
    const kpiCount = await cdp.evalJs(`document.querySelectorAll('.kpi-card').length`);
    assert.equal(kpiCount, 4, 'Trang Tổng quan phải hiển thị đủ 4 thẻ KPI');

    const overviewShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artifactsDir, 'cdp-overview.png'), Buffer.from(overviewShot.data, 'base64'));

    // Click điều hướng sang Công việc trọng tâm -> kiểm tra AG Grid render các bản ghi thật
    await cdp.evalJs(`(() => {
      const btn = [...document.querySelectorAll('.ttb-nav-btn')].find(b => b.textContent.includes('Công việc trọng tâm'));
      btn.click();
    })()`);
    await waitForSelector(cdp, '.ag-row', 10000);
    const agRows = await cdp.evalJs(`document.querySelectorAll('.ag-row').length`);
    assert.ok(agRows > 0, `AG Grid Công việc phải hiển thị bản ghi thực tế (thấy ${agRows})`);

    // Bấm nút Thêm bản ghi -> kiểm tra Modal 3 vùng
    await cdp.evalJs(`(() => {
      const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Thêm bản ghi'));
      btn.click();
    })()`);
    await waitForSelector(cdp, '.task-zones-grid', 8000);
    await new Promise((r) => setTimeout(r, 400));
    const zonesCount = await cdp.evalJs(`document.querySelectorAll('.task-zone-box').length`);
    assert.equal(zonesCount, 3, 'Modal công việc phải có đủ 3 vùng');

    const tasksShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artifactsDir, 'cdp-task-modal.png'), Buffer.from(tasksShot.data, 'base64'));

    // Đóng modal và kiểm tra chuyển sang Nhân sự & phân công (63 hồ sơ thật)
    await cdp.evalJs(`(() => {
      const closeBtn = document.querySelector('.ant-modal-close');
      if (closeBtn) closeBtn.click();
    })()`);
    await new Promise((r) => setTimeout(r, 250));
    await cdp.evalJs(`(() => {
      const btn = [...document.querySelectorAll('.ttb-nav-btn')].find(b => b.textContent.includes('Nhân sự & phân công'));
      btn.click();
    })()`);
    await waitForSelector(cdp, '.ag-row', 8000);
    const personnelRows = await cdp.evalJs(`document.querySelectorAll('.ag-row').length`);
    assert.ok(personnelRows > 0, 'AG Grid Nhân sự phải có dữ liệu');

    assert.equal(cdp.exceptions.length, 0, `Uncaught exceptions: ${JSON.stringify(cdp.exceptions)}`);
    assert.equal(cdp.consoleErrors.length, 0, `Console errors: ${JSON.stringify(cdp.consoleErrors)}`);

    console.log(`CDP PASS: logoWidth=${logoWidth}, kpiCount=${kpiCount}, agRows=${agRows}, zonesCount=${zonesCount}, 0 console/runtime errors`);
    cdp.close();
  } finally {
    const exited = new Promise((resolve) => chrome.once('exit', resolve));
    chrome.kill();
    await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
    server.close();
    await pool.end();
    const cleanup = await mysql.createConnection({ host: '127.0.0.1', port: 3306, user: 'root', password: '' });
    await cleanup.query(`DROP DATABASE IF EXISTS \`${DB_NAME}\``);
    await cleanup.end();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    try {
      fs.rmSync(chromeProfile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // ignore lingering Chrome lock on Windows temp folder
    }
  }
}

main().catch((err) => {
  console.error('CDP VERIFICATION FAILED:', err);
  process.exit(1);
});
