import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { AppDetector } from './detect.js';
import { modules } from './integrations/index.js';
import { LiveRunner } from './live.js';
import { LogoResolver } from './logos.js';
import { seedBoard } from './seed-data.js';
import { StatusMonitor } from './status.js';
import { Store } from './store.js';

const dataDir = resolve(process.env.DATA_DIR ?? '/data');
const port = Number(process.env.PORT ?? 7171);
const intervalMs = Number(process.env.CHECK_INTERVAL_SECONDS ?? 60) * 1000;
const here = fileURLToPath(new URL('.', import.meta.url));

const logos = new LogoResolver(dataDir);
const boardFile = join(dataDir, 'services.yaml');
let seeded: ReturnType<typeof seedBoard>;
try {
  seeded = seedBoard(boardFile, logos, { backup: process.env.SEED_BACKUP || undefined, file: process.env.SEED_FILE || undefined });
} catch (e) {
  console.error(`HomeLabHome can't start: ${(e as Error).message}`);
  process.exit(1);
}
if (seeded !== 'existing') {
  const from = { backup: `the backup at ${process.env.SEED_BACKUP}`, file: process.env.SEED_FILE, demo: 'the demo board' }[seeded];
  console.log(`No services.yaml yet: wrote one from ${from}`);
}
const store = new Store(boardFile);
store.watch();
const monitor = new StatusMonitor(intervalMs);
const live = new LiveRunner(modules);
const detector = new AppDetector(modules, join(dataDir, 'apps.json'), intervalMs);

const app = createApp({ store, monitor, logos, live, modules, detector, clientDir: process.env.CLIENT_DIR ?? join(here, '..', 'client') });
monitor.start();
detector.start();

const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`HomeLabHome on http://localhost:${info.port} — services in ${store.path}`);
});

let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  monitor.stop();
  detector.stop();
  // Sessions are handed back to the apps, but one that doesn't answer can't hold up the stop.
  await Promise.race([live.stop(), new Promise((r) => setTimeout(r, 4000))]);
  store.close();
  server.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
