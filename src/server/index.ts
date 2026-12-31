import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { allowedHostsFrom, checkSecondsFrom, portFrom, startProblem } from './config.js';
import { AppDetector } from './detect.js';
import { modules } from './integrations/index.js';
import { LiveRunner } from './live.js';
import { LogoResolver } from './logos.js';
import { seedBoard } from './seed-data.js';
import { StatusMonitor } from './status.js';
import { Store } from './store.js';

function cantStart(e: unknown): never {
  console.error(`HomeLabHome can't start: ${startProblem(e, dataDir)}`);
  process.exit(1);
}

const dataDir = resolve(process.env.DATA_DIR || '/data');
let port: number;
let intervalMs: number;
let allowedHosts: string[];
try {
  port = portFrom(process.env.PORT);
  intervalMs = checkSecondsFrom(process.env.CHECK_INTERVAL_SECONDS) * 1000;
  allowedHosts = allowedHostsFrom(process.env.ALLOWED_HOSTS);
} catch (e) {
  cantStart(e);
}
const here = fileURLToPath(new URL('.', import.meta.url));

const boardFile = join(dataDir, 'services.yaml');
let logos: LogoResolver;
let seeded: ReturnType<typeof seedBoard>;
let store: Store;
try {
  logos = new LogoResolver(dataDir);
  seeded = seedBoard(boardFile, logos, { backup: process.env.SEED_BACKUP || undefined, file: process.env.SEED_FILE || undefined });
  store = new Store(boardFile);
} catch (e) {
  cantStart(e);
}
if (seeded !== 'existing') {
  const from = { backup: `the backup at ${process.env.SEED_BACKUP}`, file: process.env.SEED_FILE, demo: 'the demo board' }[seeded];
  console.log(`No services.yaml yet: wrote one from ${from}`);
}
store.watch();
const monitor = new StatusMonitor(intervalMs);
const live = new LiveRunner(modules);
const detector = new AppDetector(modules, join(dataDir, 'apps.json'), intervalMs);

const app = createApp({ store, monitor, logos, live, modules, detector, allowedHosts, clientDir: process.env.CLIENT_DIR ?? join(here, '..', 'client') });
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
