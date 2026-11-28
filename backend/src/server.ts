import { loadConfig } from './config/index.js';
import { createDbPool, initDatabase } from './db/mysql.js';
import { createApp } from './app.js';

async function bootstrap() {
  const cfg = loadConfig();
  const pool = createDbPool(cfg);
  await initDatabase(pool, cfg);
  const app = createApp(pool, cfg);

  const onListen = () => {
    console.log(`TTB Node.js server listening on port ${cfg.port}${cfg.basePath ? ` (base: ${cfg.basePath})` : ''}`);
  };

  if (cfg.host) {
    app.listen(cfg.port, cfg.host, onListen);
  } else {
    app.listen(cfg.port, onListen);
  }
}

bootstrap().catch((err) => {
  console.error('[FATAL] Không khởi động được máy chủ TTB:', err);
  process.exit(1);
});
