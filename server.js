const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = __dirname;
if (path.resolve(process.cwd()) !== root) {
  process.chdir(root);
}

const backendEntry = path.join(root, 'backend', 'dist', 'server.js');
const frontendEntry = path.join(root, 'frontend', 'dist', 'index.html');

if (!fs.existsSync(backendEntry) || !fs.existsSync(frontendEntry)) {
  console.log('[TTB] Chưa có bản build backend/frontend, đang tự động biên dịch...');
  execFileSync(process.execPath, [path.join(root, 'ops', 'hostinger-build.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
}

import('./backend/dist/server.js').catch((err) => {
  console.error('[FATAL] Không khởi động được server.js:', err);
  process.exit(1);
});
