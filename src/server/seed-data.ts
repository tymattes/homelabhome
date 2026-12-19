// The first board on an empty volume. When DATA_DIR has no services.yaml, the first start
// writes one from, in order:
//   1. SEED_BACKUP: a backup file (what GET /api/backup downloads), uploaded logos included;
//   2. SEED_FILE:   a services.yaml;
//   3. the demo board in seed.ts.
// Both files are only read, so they can be mounted read-only. Once services.yaml exists
// they are never looked at again: the volume is the board from then on.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { LogoResolver } from './logos.js';
import { planRestore } from './backup.js';
import { SEED_YAML } from './seed.js';
import { BoardError, leadingComments, parseBoard, serialiseBoard } from './store.js';

export interface SeedSources {
  /** A backup JSON file, as GET /api/backup gives it. */
  backup?: string;
  /** A services.yaml to copy as it is. */
  file?: string;
}

export type SeedSource = 'existing' | 'backup' | 'file' | 'demo';

const read = (what: string, path: string) => {
  if (!existsSync(path)) throw new BoardError(`${what} is set to ${path}, but there is no file there.`);
  return readFileSync(path, 'utf8');
};

/**
 * Write services.yaml at `path` if it isn't there yet, and say where it came from. A seed
 * file that is set but missing or unreadable stops the start with the reason, rather than
 * quietly writing the demo board in its place, which would then stick.
 */
export function seedBoard(path: string, logos: LogoResolver, sources: SeedSources): SeedSource {
  if (existsSync(path)) return 'existing';

  if (sources.backup) {
    const body = read('SEED_BACKUP', sources.backup);
    let plan;
    try {
      plan = planRestore(body, { name: '', sections: [] }, logos.dir);
    } catch (e) {
      throw new BoardError(`SEED_BACKUP (${sources.backup}): ${(e as Error).message}`);
    }
    for (const problem of plan.summary.problems) console.warn(`SEED_BACKUP: ${problem}`);
    for (const bytes of plan.uploads) logos.saveUpload(bytes);
    writeFileSync(path, serialiseBoard(plan.board, leadingComments(SEED_YAML)));
    return 'backup';
  }

  if (sources.file) {
    const text = read('SEED_FILE', sources.file);
    try {
      parseBoard(text);
    } catch (e) {
      throw new BoardError(`SEED_FILE (${sources.file}) can't be read: ${(e as Error).message}`);
    }
    writeFileSync(path, text);
    return 'file';
  }

  writeFileSync(path, SEED_YAML);
  return 'demo';
}
