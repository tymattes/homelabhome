import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeBackup } from '../src/server/backup';
import { LogoResolver } from '../src/server/logos';
import { SEED_YAML } from '../src/server/seed';
import { seedBoard } from '../src/server/seed-data';
import { parseBoard, Store } from '../src/server/store';

// A 1×1 PNG, enough for the upload checks to take it as an image.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const MINE = `# by hand
name: My Lab
sections:
  - name: Media
    services:
      - name: Jellyfin
        url: http://192.0.2.2:8096
`;

function volume() {
  const dir = mkdtempSync(join(tmpdir(), 'sw-seed-'));
  return { dir, path: join(dir, 'services.yaml'), logos: new LogoResolver(dir) };
}

/** A backup written by another HomeLabHome, with one uploaded logo and a saved key. */
function backupFile() {
  const other = volume();
  const upload = other.logos.saveUpload(PNG);
  writeFileSync(
    other.path,
    `name: From Backup
sections:
  - name: Media
    services:
      - name: Photos
        url: http://192.0.2.3
        logo: ${upload}
      - name: Jellyfin
        url: http://192.0.2.2:8096
        integration:
          type: jellyfin
          apiKey: s3cret
`,
  );
  const file = join(mkdtempSync(join(tmpdir(), 'sw-seedfile-')), 'board.json');
  writeFileSync(file, JSON.stringify(makeBackup(new Store(other.path).board, other.logos.dir)));
  return file;
}

describe('the first board on an empty volume', () => {
  it('is the demo board when nothing is given', () => {
    const v = volume();
    expect(seedBoard(v.path, v.logos, {})).toBe('demo');
    expect(readFileSync(v.path, 'utf8')).toBe(SEED_YAML);
  });

  it('copies SEED_FILE as it is', () => {
    const v = volume();
    const file = join(v.dir, 'mine.yaml');
    writeFileSync(file, MINE);
    expect(seedBoard(v.path, v.logos, { file })).toBe('file');
    expect(readFileSync(v.path, 'utf8')).toBe(MINE);
  });

  it('restores SEED_BACKUP, uploads and keys included, ahead of SEED_FILE', () => {
    const v = volume();
    const file = join(v.dir, 'mine.yaml');
    writeFileSync(file, MINE);
    expect(seedBoard(v.path, v.logos, { backup: backupFile(), file })).toBe('backup');
    const text = readFileSync(v.path, 'utf8');
    expect(text.startsWith('# HomeLabHome services.')).toBe(true);
    const board = parseBoard(text);
    expect(board.name).toBe('From Backup');
    const [photos, jellyfin] = board.sections[0].services;
    expect(photos.logo).toMatch(/^uploads\//);
    expect(existsSync(join(v.logos.dir, photos.logo!))).toBe(true);
    expect(jellyfin.integration).toEqual({ type: 'jellyfin', fields: { apiKey: 's3cret' } });
  });

  // TODO(tech debt): goes with OLD_BACKUP_FORMATS in src/server/backup.ts.
  it('reads a backup made before the rename, when it was stackwatch-backup', () => {
    const v = volume();
    const file = backupFile();
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...doc, format: 'stackwatch-backup' }));
    expect(seedBoard(v.path, v.logos, { backup: file })).toBe('backup');
    expect(parseBoard(readFileSync(v.path, 'utf8')).name).toBe('From Backup');
  });

  it('leaves a board that is already there alone', () => {
    const v = volume();
    writeFileSync(v.path, MINE);
    expect(seedBoard(v.path, v.logos, { backup: backupFile() })).toBe('existing');
    expect(readFileSync(v.path, 'utf8')).toBe(MINE);
  });

  it('stops, writing nothing, when a seed file is missing or is not a board', () => {
    const v = volume();
    expect(() => seedBoard(v.path, v.logos, { backup: join(v.dir, 'nope.json') })).toThrow('SEED_BACKUP is set to');
    expect(() => seedBoard(v.path, v.logos, { file: join(v.dir, 'nope.yaml') })).toThrow('SEED_FILE is set to');
    const bad = join(v.dir, 'bad.json');
    writeFileSync(bad, '{"not":"a backup"}');
    expect(() => seedBoard(v.path, v.logos, { backup: bad })).toThrow("isn't a HomeLabHome backup");
    expect(existsSync(v.path)).toBe(false);
  });
});
