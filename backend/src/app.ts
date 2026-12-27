import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { config, corsOrigins } from './config.js';
import { pool } from './db/client.js';
import { log } from './common/log.js';
import { errorHandler } from './common/http.js';
import { openapiDocument } from './common/openapi.js';
import { safeEqual } from './common/crypto.js';
import { authRouter } from './modules/auth/routes.js';
import { usersRouter } from './modules/users/routes.js';
import { platformsRouter } from './modules/platforms/routes.js';
import { contestsRouter } from './modules/contests/routes.js';
import { problemsRouter } from './modules/potd/routes.js';
import { dashboardRouter } from './modules/dashboard/routes.js';
import { calendarRouter } from './modules/calendar/routes.js';
import { notificationsRouter } from './modules/notifications/routes.js';
import { themesRouter } from './modules/themes/routes.js';
import { extensionRouter } from './modules/extension/routes.js';
import { adminRouter } from './modules/admin/routes.js';
import { tick } from './modules/jobs/runner.js';

export const app = express();
app.set('trust proxy', config.TRUST_PROXY);
app.use(helmet());
app.use(cors({ origin: corsOrigins, credentials: true, exposedHeaders: ['ETag', 'X-Checksum-Sha256'] }));
app.use((req, res, next) => {
  const id = randomUUID();
  res.locals.log = log.child({ reqId: id });
  res.set('X-Request-Id', id);
  next();
});
if (config.NODE_ENV !== 'test') app.use(rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use(express.json({ limit: '256kb' }));

app.get('/health', async (_req, res) => {
  try { await pool.query('select 1'); res.json({ status: 'ok' }); } catch { res.status(503).json({ status: 'database_unavailable' }); }
});

// For free hosts that sleep: an external cron wakes the service and runs whatever is due.
app.post('/internal/jobs/tick', (req, res) => {
  if (!config.CRON_SECRET || !safeEqual(String(req.headers['x-cron-secret'] ?? ''), config.CRON_SECRET)) {
    res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Bad cron secret' } });
    return;
  }
  void tick().catch((err) => log.error({ err }, 'tick failed'));
  res.status(202).json({ success: true, data: { accepted: true } });
});

for (const r of [authRouter, usersRouter, platformsRouter, contestsRouter, problemsRouter, dashboardRouter, calendarRouter, notificationsRouter, themesRouter, extensionRouter, adminRouter]) {
  app.use('/api/v1', r);
}

app.get('/openapi.json', (_req, res) => { res.json(openapiDocument(config.API_URL)); });
app.get('/docs', (_req, res) => {
  res.set('Content-Security-Policy', "default-src 'self'; script-src https://cdn.jsdelivr.net 'unsafe-inline'; style-src https://cdn.jsdelivr.net 'unsafe-inline'; img-src data: 'self'");
  res.type('html').send(`<!doctype html><title>VIVID API</title><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css"><div id="ui"></div><script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script><script>SwaggerUIBundle({url:'/openapi.json',dom_id:'#ui'})</script>`);
});

app.use((_req, res) => { res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'No such endpoint' } }); });
app.use(errorHandler);
