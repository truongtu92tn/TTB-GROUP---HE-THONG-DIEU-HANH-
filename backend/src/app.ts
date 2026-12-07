import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import type { Pool } from 'mysql2/promise';
import type { AppConfig } from './config/index.js';
import { checkOrigin, errorMiddleware, securityHeaders } from './middleware/auth.js';
import { randomHex } from './shared/crypto.js';
import { createAuthRouter } from './modules/auth/authRoutes.js';
import { createUsersAdminRouter } from './modules/users/usersRoutes.js';
import { createReportsRouter } from './modules/reports/reportsRoutes.js';
import { createMaintenanceMiddleware } from './shared/maintenancePage.js';

export function createApp(pool: Pool, cfg: AppConfig): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req, _res, next) => {
    req.traceId = randomHex(6);
    next();
  });
  app.use(securityHeaders);
  app.use(createMaintenanceMiddleware(cfg));
  app.use(cookieParser());
  app.use(express.json({ limit: '15mb' }));
  app.use((req, res, next) => {
    if (req.method === 'POST') {
      checkOrigin(req, res, next);
      return;
    }
    next();
  });

  const prefix = cfg.basePath || '';

  app.get(`${prefix}/health/live`, (_req, res) => {
    res.json({ status: 'ok', app: 'TTB Group', maintenance: cfg.maintenance.enabled });
  });

  app.get(`${prefix}/health/ready`, async (_req, res, next) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ready', db: 'mysql' });
    } catch (err) {
      next(err);
    }
  });

  const apiRouter = express.Router();
  apiRouter.use(createAuthRouter(pool, cfg));
  apiRouter.use(createUsersAdminRouter(pool, cfg));
  apiRouter.use(createReportsRouter(pool));
  apiRouter.use((_req, res) => {
    res.status(404).json({ error: 'Không tìm thấy.', code: 'KHONG_TIM_THAY' });
  });

  app.use(`${prefix}/api`, apiRouter);

  if (fs.existsSync(cfg.publicDir)) {
    const staticMiddleware = express.static(cfg.publicDir, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-store');
        }
      },
    });
    if (prefix) {
      app.use(prefix, staticMiddleware);
    } else {
      app.use(staticMiddleware);
    }

    const indexHtml = path.join(cfg.publicDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      app.get(prefix ? `${prefix}/*` : '*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(indexHtml);
      });
      if (prefix) {
        app.get(prefix, (_req, res) => {
          res.setHeader('Cache-Control', 'no-store');
          res.sendFile(indexHtml);
        });
      }
    }
  }

  app.use(errorMiddleware);
  return app;
}
