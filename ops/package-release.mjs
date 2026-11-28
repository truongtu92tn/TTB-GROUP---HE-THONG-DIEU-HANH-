import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backendDir = path.join(root, 'backend');
const frontendDir = path.join(root, 'frontend');
const releaseDir = path.join(root, 'release', 'ttb-hostinger');

const basePath = process.env.VITE_BASE_PATH || '/';
console.log(`[1/4] Building backend TypeScript...`);
execSync('npm run build', { cwd: backendDir, stdio: 'inherit' });

console.log(`[2/4] Building frontend React Vite (VITE_BASE_PATH=${basePath})...`);
execSync('npm run build', {
  cwd: frontendDir,
  stdio: 'inherit',
  env: { ...process.env, VITE_BASE_PATH: basePath },
});

console.log(`[3/4] Assembling release package at release/ttb-hostinger ...`);
fs.rmSync(releaseDir, { recursive: true, force: true });
fs.mkdirSync(releaseDir, { recursive: true });

// 1. Copy backend compiled dist -> release/ttb-hostinger/backend
fs.cpSync(path.join(backendDir, 'dist'), path.join(releaseDir, 'backend'), { recursive: true });

// 2. Copy frontend dist -> release/ttb-hostinger/public
fs.cpSync(path.join(frontendDir, 'dist'), path.join(releaseDir, 'public'), { recursive: true });

// 3. Copy seed.json
if (fs.existsSync(path.join(root, 'seed.json'))) {
  fs.copyFileSync(path.join(root, 'seed.json'), path.join(releaseDir, 'seed.json'));
}

// 4. Create startup file server.js at root for Hostinger Node.js Passenger
const startupJs = `// Entry point cho Hostinger Node.js (Phusion Passenger) & VPS
import './backend/server.js';
`;
fs.writeFileSync(path.join(releaseDir, 'server.js'), startupJs, 'utf8');

// 5. Create production package.json (chỉ giữ runtime dependencies)
const backendPkg = JSON.parse(fs.readFileSync(path.join(backendDir, 'package.json'), 'utf8'));
const prodPkg = {
  name: 'ttb-dieu-hanh',
  version: backendPkg.version || '1.0.0',
  private: true,
  type: 'module',
  main: 'server.js',
  engines: { node: '>=20' },
  scripts: {
    start: 'node server.js',
  },
  dependencies: backendPkg.dependencies,
};
fs.writeFileSync(path.join(releaseDir, 'package.json'), JSON.stringify(prodPkg, null, 2) + '\n', 'utf8');

// 6. Copy .env.example & .htaccess
fs.copyFileSync(path.join(root, 'ops', '.env.example'), path.join(releaseDir, '.env.example'));
fs.copyFileSync(path.join(root, 'ops', '.htaccess.hostinger'), path.join(releaseDir, '.htaccess'));

// 7. Xuất bộ SQL riêng cho Hostinger phpMyAdmin (ngoài thư mục web để đảm bảo an toàn)
const sqlBundleDir = path.join(root, 'release', 'sql-import-hostinger');
fs.rmSync(sqlBundleDir, { recursive: true, force: true });
fs.mkdirSync(sqlBundleDir, { recursive: true });
fs.copyFileSync(
  path.join(root, 'database', 'migrations', '0001_init_schema.sql'),
  path.join(sqlBundleDir, '0001_init_schema.sql'),
);
const seedSql = path.join(root, 'database', 'seed_from_sqlite.sql');
if (fs.existsSync(seedSql)) {
  fs.copyFileSync(seedSql, path.join(sqlBundleDir, 'seed_from_sqlite.sql'));
}
fs.writeFileSync(
  path.join(sqlBundleDir, 'THU_TU_IMPORT.txt'),
  [
    'THU TU IMPORT MYSQL TREN HOSTINGER PHPMYADMIN:',
    '1. Import file 0001_init_schema.sql truoc.',
    '2. Neu muon mang toan bo tai khoan & du lieu da van hanh len, import tiep seed_from_sqlite.sql.',
    'LUU Y: Khong upload thu muc nay len public_html.',
  ].join('\n') + '\n',
  'utf8',
);

// 8. Create zip archive if powershell Compress-Archive available
const zipPath = path.join(root, 'release', 'ttb-hostinger.zip');
if (fs.existsSync(zipPath)) fs.rmSync(zipPath);
if (process.platform === 'win32') {
  console.log(`[4/4] Creating release/ttb-hostinger.zip ...`);
  execSync(
    `powershell -NoProfile -Command "Compress-Archive -Path '${releaseDir}\\*' -DestinationPath '${zipPath}' -Force"`,
    { stdio: 'inherit' },
  );
}

console.log(`\nOK! Gói deploy Hostinger sẵn sàng tại:\n  - Thư mục app: ${releaseDir}\n  - File nén app: ${zipPath}\n  - Thư mục SQL import phpMyAdmin: ${sqlBundleDir}`);
