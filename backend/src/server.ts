import express from 'express';
import { loadConfig } from './config/index.js';
import { createDbPool, initDatabase } from './db/mysql.js';
import { createApp } from './app.js';

async function bootstrap() {
  const cfg = loadConfig();
  const pool = createDbPool(cfg);

  let dbReady = false;
  let initPromise: Promise<void> | null = null;

  const ensureDbReady = async (): Promise<void> => {
    if (dbReady) return;
    if (!initPromise) {
      initPromise = initDatabase(pool, cfg)
        .then(() => {
          dbReady = true;
        })
        .catch((err) => {
          initPromise = null;
          throw err;
        });
    }
    await initPromise;
  };

  // Khởi tạo bảng/seed ngay khi boot nhưng không chặn app.listen trên 0.0.0.0:$PORT
  ensureDbReady().catch((err) => {
    console.error('[DB] Không khởi tạo được MySQL lúc khởi động:', err);
  });

  const prefix = cfg.basePath || '';
  const rootApp = express();

  rootApp.get(`${prefix}/health/ready`, async (_req, res) => {
    try {
      await ensureDbReady();
      await pool.query('SELECT 1');
      res.json({ status: 'ready', db: 'mysql' });
    } catch (err) {
      const code = (err as { code?: string })?.code || 'DB_ERROR';
      res.status(503).json({ status: 'error', db: 'mysql', code });
    }
  });

  rootApp.use(`${prefix}/api`, async (_req, res, next) => {
    try {
      await ensureDbReady();
      next();
    } catch (err) {
      const code = (err as { code?: string })?.code || 'DB_ERROR';
      res.status(503).json({
        error: `Chưa kết nối được cơ sở dữ liệu MySQL (${code}).`,
        code: 'DB_CHUA_SAN_SANG',
      });
    }
  });

  rootApp.use(createApp(pool, cfg));

  const onListen = () => {
    console.log(
      `TTB Node.js server listening on ${typeof cfg.port === 'string' ? cfg.port : `${cfg.host}:${cfg.port}`}${cfg.basePath ? ` (base: ${cfg.basePath})` : ''}`,
    );
  };

  if (typeof cfg.port === 'string') {
    rootApp.listen(cfg.port, onListen);
  } else {
    rootApp.listen(cfg.port, cfg.host, onListen);
  }
}

bootstrap().catch((err) => {
  console.error('[FATAL] Không khởi động được máy chủ TTB:', err);
  process.exit(1);
});
