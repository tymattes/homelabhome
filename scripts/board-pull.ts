// npm run board:pull -- <server address> [--replace]
//
// Saves a running HomeLabHome's backup (GET /api/backup: the board, its keys and uploaded
// logos) to local/board.json, then seeds ./data from it for `npm run dev`. local/ and
// data/ are gitignored; the address is only ever an argument, so it is never committed.
//
// ./data is left alone if it already has a board, unless --replace is given, which moves
// it aside to data.before-<time>/ first.

import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LogoResolver } from '../src/server/logos.js';
import { seedBoard } from '../src/server/seed-data.js';

const args = process.argv.slice(2);
const replace = args.includes('--replace');
const address = args.find((a) => !a.startsWith('--'));
if (!address) {
  console.error('Usage: npm run board:pull -- <server address, e.g. http://my-server:7171> [--replace]');
  process.exit(2);
}

const root = resolve(import.meta.dirname, '..');
const backupFile = join(root, 'local', 'board.json');
const dataDir = join(root, 'data');
const boardFile = join(dataDir, 'services.yaml');

const base = /^[a-z]+:\/\//i.test(address) ? address : `http://${address}`;
const url = new URL('/api/backup', base);
let body: string;
try {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`it answered ${res.status} ${res.statusText}`);
  body = await res.text();
} catch (e) {
  console.error(`Couldn't get the backup from ${url}: ${(e as Error).message}`);
  process.exit(1);
}

mkdirSync(join(root, 'local'), { recursive: true });
writeFileSync(backupFile, body);
console.log(`Saved the backup to local/board.json.`);

if (existsSync(boardFile)) {
  if (!replace) {
    console.log('./data already has a board, so it is left as it is. Run again with --replace to swap it for this backup.');
    process.exit(0);
  }
  const aside = `${dataDir}.before-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  renameSync(dataDir, aside);
  console.log(`Moved the old ./data to ${aside.slice(root.length + 1)}/.`);
}

try {
  seedBoard(boardFile, new LogoResolver(dataDir), { backup: backupFile });
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
console.log('Seeded ./data from it. `npm run dev` now shows that board.');
