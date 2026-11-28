import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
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

await import('./backend/dist/server.js');
