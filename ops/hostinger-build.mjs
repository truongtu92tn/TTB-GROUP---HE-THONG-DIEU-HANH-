import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backendDir = path.join(root, 'backend');
const frontendDir = path.join(root, 'frontend');

function resolveViteBasePath() {
  const explicit = String(process.env.VITE_BASE_PATH || '').trim();
  if (explicit) return explicit;
  const rawBase = String(process.env.TTB_BASE_PATH || '').trim();
  if (!rawBase || rawBase === '/') return '/';
  const clean = rawBase.replace(/^\/+|\/+$/g, '');
  return clean ? `/${clean}/` : '/';
}

function buildInstallEnv() {
  const env = { ...process.env, NODE_ENV: 'development' };
  delete env.npm_config_omit;
  delete env.npm_config_only;
  delete env.npm_config_production;
  delete env.NPM_CONFIG_OMIT;
  delete env.NPM_CONFIG_ONLY;
  delete env.NPM_CONFIG_PRODUCTION;
  return env;
}

function runInstallAndBuild(name, dir, extraBuildEnv = {}) {
  console.log(`[TTB Build] Cài đặt phụ thuộc cho ${name}...`);
  execSync('npm install --include=dev --no-audit --no-fund', {
    cwd: dir,
    stdio: 'inherit',
    env: buildInstallEnv(),
  });

  console.log(`[TTB Build] Biên dịch ${name}...`);
  execSync('npm run build', {
    cwd: dir,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production', ...extraBuildEnv },
  });
}

const viteBasePath = resolveViteBasePath();
runInstallAndBuild('backend', backendDir);
runInstallAndBuild('frontend', frontendDir, { VITE_BASE_PATH: viteBasePath });

const backendEntry = path.join(backendDir, 'dist', 'server.js');
const frontendEntry = path.join(frontendDir, 'dist', 'index.html');
if (!fs.existsSync(backendEntry)) {
  throw new Error(`Không tìm thấy tệp sau biên dịch: ${backendEntry}`);
}
if (!fs.existsSync(frontendEntry)) {
  throw new Error(`Không tìm thấy tệp sau biên dịch: ${frontendEntry}`);
}

console.log(`[TTB Build] Hoàn tất (VITE_BASE_PATH=${viteBasePath}). Sẵn sàng chạy server.js.`);
