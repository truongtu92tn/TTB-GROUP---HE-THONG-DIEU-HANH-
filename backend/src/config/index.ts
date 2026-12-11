import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Nạp .env từ các vị trí có thể (root gói release, thư mục backend, hoặc TTB_ENV_FILE)
const envCandidates = [
  process.env.TTB_ENV_FILE,
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '..', '.env'),
].filter((p): p is string => Boolean(p));

for (const candidate of envCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

function cleanBasePath(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s || s === '/') return '';
  const withSlash = s.startsWith('/') ? s : `/${s}`;
  return withSlash.replace(/\/+$/, '');
}

function parseBoolEnv(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (['0', 'false', 'off', 'no'].includes(normalized)) return false;
  if (['1', 'true', 'on', 'yes'].includes(normalized)) return true;
  return defaultValue;
}

export interface MaintenanceConfig {
  enabled: boolean;
  title: string;
  message: string;
  eta: string;
}

export interface AppConfig {
  port: number | string;
  host: string;
  nodeEnv: string;
  basePath: string;
  forceHttpsCookie: boolean;
  dataDir: string;
  publicDir: string;
  seedPath: string;
  maintenance: MaintenanceConfig;
  db: {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
  };
}

export function loadConfig(): AppConfig {
  const cwd = process.cwd();
  const rootGuess =
    fs.existsSync(path.join(cwd, 'public')) ||
    fs.existsSync(path.join(cwd, 'seed.json')) ||
    fs.existsSync(path.join(cwd, 'frontend'))
      ? cwd
      : path.resolve(cwd, '..');

  const publicDirCandidates = [
    process.env.TTB_PUBLIC_DIR ? path.resolve(process.env.TTB_PUBLIC_DIR) : '',
    path.join(cwd, 'public'),
    path.join(rootGuess, 'frontend', 'dist'),
    path.join(rootGuess, 'public'),
  ].filter((p): p is string => Boolean(p));

  const publicDir = path.resolve(
    publicDirCandidates.find((p) => fs.existsSync(p)) ?? path.join(rootGuess, 'public'),
  );

  const seedCandidates = [
    process.env.TTB_SEED_PATH ? path.resolve(process.env.TTB_SEED_PATH) : '',
    path.join(cwd, 'seed.json'),
    path.join(rootGuess, 'seed.json'),
  ].filter((p): p is string => Boolean(p));

  const seedPath = path.resolve(
    seedCandidates.find((p) => fs.existsSync(p)) ?? path.join(rootGuess, 'seed.json'),
  );

  const rawPort = String(process.env.PORT || process.env.TTB_PORT || '8765').trim();
  const port: number | string = /^\d+$/.test(rawPort) ? Number(rawPort) : rawPort;

  return {
    port,
    host: process.env.TTB_HOST || '0.0.0.0',
    nodeEnv: process.env.NODE_ENV || 'development',
    basePath: cleanBasePath(process.env.TTB_BASE_PATH),
    forceHttpsCookie: process.env.TTB_HTTPS === '1',
    dataDir: path.resolve(process.env.TTB_DATA_DIR || path.join(rootGuess, 'private')),
    publicDir,
    seedPath,
    maintenance: {
      enabled: parseBoolEnv(process.env.TTB_MAINTENANCE, false),
      title:
        String(process.env.TTB_MAINTENANCE_TITLE || '').trim() ||
        'Hệ thống đang tạm dừng để bảo trì',
      message:
        String(process.env.TTB_MAINTENANCE_MESSAGE || '').trim() ||
        'Hệ thống Điều Hành TTB Group hiện đang tạm dừng để bảo trì và nâng cấp nhằm phục vụ công tác điều hành ổn định hơn. Quý Anh/Chị vui lòng quay lại sau.',
      eta: String(process.env.TTB_MAINTENANCE_ETA || '').trim(),
    },
    db: {
      host: process.env.DB_HOST || process.env.MYSQL_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || process.env.MYSQL_PORT || 3306),
      user: process.env.DB_USER || process.env.MYSQL_USER || 'root',
      password: process.env.DB_PASSWORD ?? process.env.MYSQL_PASSWORD ?? '',
      database: process.env.DB_NAME || process.env.MYSQL_DATABASE || 'ttb_dieu_hanh',
    },
  };
}
