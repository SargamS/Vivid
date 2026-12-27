import { app } from './app.js';
import { config } from './config.js';
import { pool } from './db/client.js';
import { log } from './common/log.js';
import { tick } from './modules/jobs/runner.js';

const server = app.listen(config.PORT, () => log.info(`VIVID API on :${config.PORT}`));
let timer: NodeJS.Timeout | undefined;
if (config.ENABLE_SCHEDULER) {
  const run = () => void tick().catch((err) => log.error({ err }, 'tick failed'));
  run();
  timer = setInterval(run, 60_000);
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    clearInterval(timer);
    server.close(() => void pool.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
