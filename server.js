const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = __dirname;
if (path.resolve(process.cwd()) !== root) {
  process.chdir(root);
}

function loadEnvFallback() {
  const candidates = [process.env.TTB_ENV_FILE, path.join(root, '.env')].filter(Boolean);
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        if (!key || Object.prototype.hasOwnProperty.call(process.env, key)) continue;
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        process.env[key] = val;
      }
    } catch {}
    break;
  }
}

function parseBoolEnv(raw, defaultValue) {
  if (raw === undefined || String(raw).trim() === '') return defaultValue;
  const normalized = String(raw).trim().toLowerCase();
  if (['0', 'false', 'off', 'no'].includes(normalized)) return false;
  if (['1', 'true', 'on', 'yes'].includes(normalized)) return true;
  return defaultValue;
}

function cleanBasePath(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '/') return '';
  const withSlash = s.startsWith('/') ? s : `/${s}`;
  return withSlash.replace(/\/+$/, '');
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMaintenanceHtml({ prefix, title, message, eta }) {
  const logoSrc = escapeHtml(`${prefix}/logo-ttb.png`);
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const safeEta = escapeHtml(eta);

  const etaBlock = safeEta
    ? `<div class="eta-box" id="maintenance-eta">
        <span class="eta-label">Thời gian dự kiến hoạt động lại</span>
        <strong class="eta-value">${safeEta}</strong>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Bảo trì hệ thống — Điều Hành TTB Group</title>
  <style>
    :root {
      --nav: #132b2b;
      --green: #127160;
      --green-hover: #0e5b4d;
      --green-soft: #e6f2ef;
      --ink: #193431;
      --muted: #5a6f6b;
      --line: #dce5df;
      --bg: #f4f6f2;
      --paper: #ffffff;
      --amber: #936312;
      --amber-bg: #fef7e6;
      --amber-line: #f3dc9d;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      color: var(--ink);
      background:
        radial-gradient(circle at 12% 14%, rgba(18, 113, 96, 0.11), transparent 40%),
        radial-gradient(circle at 88% 86%, rgba(19, 43, 43, 0.10), transparent 42%),
        var(--bg);
      -webkit-font-smoothing: antialiased;
    }
    .page-wrap {
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
    }
    .card {
      width: 100%;
      max-width: 560px;
      background: var(--paper);
      border: 1px solid var(--line);
      border-radius: 18px;
      box-shadow: 0 18px 44px rgba(19, 43, 43, 0.08), 0 2px 8px rgba(19, 43, 43, 0.04);
      overflow: hidden;
    }
    .top-bar {
      height: 6px;
      background: linear-gradient(90deg, var(--nav) 0%, var(--green) 60%, #1d9a82 100%);
    }
    .card-body {
      padding: 34px 36px 32px;
      text-align: center;
    }
    .brand-row {
      display: flex;
      flex-direction: column;
      align-items: center;
      margin-bottom: 22px;
    }
    .brand-logo {
      max-width: 176px;
      max-height: 64px;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
      margin-bottom: 12px;
    }
    .eyebrow {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 1.4px;
      text-transform: uppercase;
      color: var(--green);
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 999px;
      background: var(--amber-bg);
      border: 1px solid var(--amber-line);
      color: var(--amber);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.4px;
      margin-bottom: 18px;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #d98218;
      box-shadow: 0 0 0 0 rgba(217, 130, 24, 0.55);
      animation: pulse 2s infinite;
    }
    @keyframes pulse {
      0% { box-shadow: 0 0 0 0 rgba(217, 130, 24, 0.55); }
      70% { box-shadow: 0 0 0 8px rgba(217, 130, 24, 0); }
      100% { box-shadow: 0 0 0 0 rgba(217, 130, 24, 0); }
    }
    .icon-circle {
      width: 64px;
      height: 64px;
      margin: 0 auto 18px;
      border-radius: 16px;
      background: var(--green-soft);
      border: 1px solid #cce3dc;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--green);
    }
    h1 {
      margin: 0 0 12px;
      font-size: 24px;
      line-height: 1.3;
      font-weight: 700;
      color: var(--ink);
      letter-spacing: -0.2px;
    }
    .desc {
      margin: 0 auto 22px;
      max-width: 460px;
      font-size: 14.5px;
      line-height: 1.65;
      color: var(--muted);
    }
    .eta-box {
      margin: 0 auto 22px;
      padding: 12px 16px;
      border-radius: 12px;
      background: #f7faf8;
      border: 1px solid var(--line);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .eta-label { font-size: 12px; color: var(--muted); }
    .eta-value { font-size: 15px; color: var(--ink); }
    .info-list {
      margin: 0 0 26px;
      padding: 14px 16px;
      list-style: none;
      border-radius: 12px;
      background: #f8faf9;
      border: 1px solid var(--line);
      text-align: left;
      display: grid;
      gap: 10px;
    }
    .info-list li {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      font-size: 13.5px;
      line-height: 1.45;
      color: #35504c;
    }
    .info-check {
      flex: 0 0 auto;
      width: 18px;
      height: 18px;
      margin-top: 1px;
      border-radius: 50%;
      background: var(--green-soft);
      color: var(--green);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .actions { display: flex; justify-content: center; }
    .btn-reload {
      appearance: none;
      border: 0;
      border-radius: 10px;
      background: var(--green);
      color: #ffffff;
      font-size: 14.5px;
      font-weight: 600;
      padding: 11px 24px;
      min-width: 188px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: background 0.18s ease, transform 0.1s ease, box-shadow 0.18s ease;
      box-shadow: 0 4px 12px rgba(18, 113, 96, 0.22);
    }
    .btn-reload:hover {
      background: var(--green-hover);
      box-shadow: 0 6px 16px rgba(18, 113, 96, 0.28);
    }
    .btn-reload:active { transform: translateY(1px); }
    .btn-reload:disabled { opacity: 0.72; cursor: wait; }
    .card-footer {
      padding: 14px 24px;
      background: #f8faf9;
      border-top: 1px solid var(--line);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      color: var(--muted);
    }
    @media (max-width: 520px) {
      .card-body { padding: 26px 20px 24px; }
      h1 { font-size: 20px; }
      .card-footer { justify-content: center; text-align: center; }
    }
  </style>
</head>
<body>
  <main class="page-wrap">
    <section class="card" role="region" aria-labelledby="maintenance-title">
      <div class="top-bar" aria-hidden="true"></div>
      <div class="card-body">
        <div class="brand-row">
          <img src="${logoSrc}" alt="TTB Group" class="brand-logo" onerror="this.style.display='none'" />
          <div class="eyebrow">TTBGROUP &bull; HỆ THỐNG ĐIỀU HÀNH</div>
        </div>
        <div class="status-pill" id="maintenance-badge">
          <span class="status-dot" aria-hidden="true"></span>
          <span>ĐANG TẠM DỪNG BẢO TRÌ</span>
        </div>
        <div class="icon-circle" aria-hidden="true">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
          </svg>
        </div>
        <h1 id="maintenance-title">${safeTitle}</h1>
        <p class="desc" id="maintenance-message">${safeMessage}</p>
        ${etaBlock}
        <ul class="info-list">
          <li>
            <span class="info-check" aria-hidden="true">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </span>
            <span>Toàn bộ dữ liệu công việc, tài chính và hồ sơ điều hành được bảo vệ nguyên vẹn.</span>
          </li>
          <li>
            <span class="info-check" aria-hidden="true">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </span>
            <span>Hệ thống sẽ hoạt động trở lại ngay khi công tác bảo trì hoàn tất.</span>
          </li>
        </ul>
        <div class="actions">
          <button type="button" class="btn-reload" id="btn-reload">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="23 4 23 10 17 10"/>
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
            </svg>
            <span id="btn-reload-text">Tải lại trang</span>
          </button>
        </div>
      </div>
      <footer class="card-footer">
        <span>&copy; TTB Group &bull; Hệ thống Điều hành &amp; Dòng tiền</span>
        <span id="checked-at">Trạng thái: Tạm dừng hệ thống</span>
      </footer>
    </section>
  </main>
  <script>
    (function () {
      var btn = document.getElementById('btn-reload');
      var label = document.getElementById('btn-reload-text');
      var checkedAt = document.getElementById('checked-at');
      if (checkedAt) {
        try {
          var now = new Date();
          var fmt = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) +
            ' - ' + now.toLocaleDateString('vi-VN');
          checkedAt.textContent = 'Kiểm tra lúc: ' + fmt;
        } catch (_e) {}
      }
      if (btn) {
        btn.addEventListener('click', function () {
          btn.disabled = true;
          if (label) label.textContent = 'Đang kiểm tra...';
          window.location.reload();
        });
      }
    })();
  </script>
</body>
</html>`;
}

function getNewestMtime(dirPath) {
  let newest = 0;
  if (!fs.existsSync(dirPath)) return newest;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      const sub = getNewestMtime(full);
      if (sub > newest) newest = sub;
    } else if (entry.isFile()) {
      const mtime = fs.statSync(full).mtimeMs;
      if (mtime > newest) newest = mtime;
    }
  }
  return newest;
}

function startMaintenanceServer() {
  const express = require('express');
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const prefix = cleanBasePath(process.env.TTB_BASE_PATH);
  const title =
    String(process.env.TTB_MAINTENANCE_TITLE || '').trim() ||
    'Hệ thống đang tạm dừng để bảo trì';
  const message =
    String(process.env.TTB_MAINTENANCE_MESSAGE || '').trim() ||
    'Hệ thống Điều Hành TTB Group hiện đang tạm dừng để bảo trì và nâng cấp nhằm phục vụ công tác điều hành ổn định hơn. Quý Anh/Chị vui lòng quay lại sau.';
  const eta = String(process.env.TTB_MAINTENANCE_ETA || '').trim();
  const html = renderMaintenanceHtml({ prefix, title, message, eta });

  const assetDirs = [
    process.env.TTB_PUBLIC_DIR ? path.resolve(process.env.TTB_PUBLIC_DIR) : '',
    path.join(root, 'frontend', 'public'),
    path.join(root, 'frontend', 'dist'),
    path.join(root, 'public'),
  ].filter(Boolean);

  const findAsset = (name) => {
    for (const dir of assetDirs) {
      const full = path.join(dir, name);
      if (fs.existsSync(full)) return full;
    }
    return null;
  };

  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  app.get(`${prefix}/health/live`, (_req, res) => {
    res.json({ status: 'ok', app: 'TTB Group', maintenance: true });
  });

  app.get([`${prefix}/logo-ttb.png`, `${prefix}/favicon.ico`], (req, res) => {
    const fileName = req.path.endsWith('logo-ttb.png') ? 'logo-ttb.png' : 'favicon.ico';
    const full = findAsset(fileName);
    if (full) {
      res.sendFile(full);
      return;
    }
    res.status(404).end();
  });

  app.use(`${prefix}/api`, (_req, res) => {
    res.status(503);
    res.setHeader('Retry-After', '300');
    res.json({
      error: message,
      code: 'HE_THONG_BAO_TRI',
      maintenance: true,
      title,
      ...(eta ? { eta } : {}),
    });
  });

  app.use((_req, res) => {
    res.status(503);
    res.setHeader('Retry-After', '300');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  });

  const rawPort = String(process.env.PORT || process.env.TTB_PORT || '8765').trim();
  const port = /^\d+$/.test(rawPort) ? Number(rawPort) : rawPort;
  const host = process.env.TTB_HOST || '0.0.0.0';

  const onListen = () => {
    console.log(
      `TTB Maintenance server listening on ${typeof port === 'string' ? port : `${host}:${port}`}${prefix ? ` (base: ${prefix})` : ''}`,
    );
    console.log('[MAINTENANCE] Chế độ tạm dừng bảo trì đang BẬT (đặt TTB_MAINTENANCE=0 để mở lại hệ thống).');
  };

  if (typeof port === 'string') {
    app.listen(port, onListen);
  } else {
    app.listen(port, host, onListen);
  }
}

loadEnvFallback();

if (parseBoolEnv(process.env.TTB_MAINTENANCE, false)) {
  startMaintenanceServer();
} else {
  const backendEntry = path.join(root, 'backend', 'dist', 'server.js');
  const frontendEntry = path.join(root, 'frontend', 'dist', 'index.html');
  const backendSrcDir = path.join(root, 'backend', 'src');

  const needsBuild =
    !fs.existsSync(backendEntry) ||
    !fs.existsSync(frontendEntry) ||
    getNewestMtime(backendSrcDir) > fs.statSync(backendEntry).mtimeMs;

  if (needsBuild) {
    console.log('[TTB] Đang biên dịch lại backend/frontend mới nhất...');
    execFileSync(process.execPath, [path.join(root, 'ops', 'hostinger-build.mjs')], {
      cwd: root,
      stdio: 'inherit',
    });
  }

  import('./backend/dist/server.js').catch((err) => {
    console.error('[FATAL] Không khởi động được server.js:', err);
    process.exit(1);
  });
}
