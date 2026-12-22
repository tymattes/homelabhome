import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app';
import { BACKUP_FORMAT, MAX_BACKUP_BYTES } from '../src/server/backup';
import type { IntegrationModule } from '../src/server/integrations/types';
import { LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { KEEP_SNAPSHOTS, Store } from '../src/server/store';
import type { RestoreCheck, RestoreSummary } from '../src/shared/types';

// A 1×1 PNG, enough for the upload checks to take it as an image.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const jellyfin: IntegrationModule = {
  id: 'jellyfin',
  name: 'Jellyfin',
  logo: 'jellyfin',
  detect: {},
  pitch: '',
  fields: [{ id: 'apiKey', label: 'API key', kind: 'secret', required: true, hint: '' }],
  tile: { size: 'large' },
  fetch: { intervalSeconds: 3600, run: async () => ({}) },
  test: async () => ({ ok: true, version: '1' }),
};

const BOARD = `# my homelab, by hand
name: Test Lab
sections:
  - name: Media
    columns: 3
    services:
      - name: Jellyfin
        url: http://192.0.2.2:8096
        integration:
          type: jellyfin
          apiKey: s3cret
      - name: Photos
        url: http://192.0.2.3
        logo: uploads/PLACEHOLDER
  - name: Network
    services:
      - name: Router
        url: https://192.0.2.1
        check: false
`;

function setup(yaml = BOARD) {
  const dir = mkdtempSync(join(tmpdir(), 'sw-backup-'));
  const logos = new LogoResolver(dir);
  // Keep the tests off the network: finding logos is not what is tested here.
  logos.resolve = async () => ({ src: null, source: 'monogram' });
  const upload = logos.saveUpload(PNG);
  writeFileSync(join(dir, 'services.yaml'), yaml.replace('uploads/PLACEHOLDER', upload));
  const store = new Store(join(dir, 'services.yaml'));
  const live = new LiveRunner([jellyfin]);
  const app = createApp({ store, monitor: new StatusMonitor(), logos, live, modules: [jellyfin] });
  return { dir, store, logos, live, app, upload };
}

const download = async (app: ReturnType<typeof setup>['app']) => {
  const res = await app.request('/api/backup');
  return { res, text: await res.text() };
};
const restore = (app: ReturnType<typeof setup>['app'], body: string, dryRun = false) =>
  app.request(`/api/restore${dryRun ? '?dryRun=1' : ''}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });

describe('backup', () => {
  it('downloads the whole board as an attachment, keys and uploads included, cached icons left out', async () => {
    const { app, upload, dir, live } = setup();
    writeFileSync(join(dir, 'logos', 'app-0123456789ab.png'), PNG); // a cached app icon
    const { res, text } = await download(app);
    live.stop();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="homelabhome-backup-\d{4}-\d{2}-\d{2}\.json"$/);
    const file = JSON.parse(text);
    expect(file).toMatchObject({ format: BACKUP_FORMAT, version: 1, board: { name: 'Test Lab' } });
    expect(Date.parse(file.exportedAt)).not.toBeNaN();
    expect(file.board.sections[0]).toMatchObject({ name: 'Media', columns: 3 });
    expect(file.board.sections[0].services[0].integration).toEqual({ type: 'jellyfin', apiKey: 's3cret' });
    expect(file.board.sections[1].services[0].check).toBe(false);
    expect(Object.keys(file.uploads)).toEqual([upload.replace('uploads/', '')]);
    expect(Buffer.from(file.uploads[upload.replace('uploads/', '')], 'base64').equals(PNG)).toBe(true);
    expect(text).not.toContain('app-0123456789ab');
  });

  it('round-trips: a backup restored onto another HomeLabHome gives the same board and its uploads', async () => {
    const a = setup();
    const { text } = await download(a.app);
    a.live.stop();

    const b = setup(`name: Elsewhere\nsections:\n  - name: Only\n    services:\n      - { name: Lone, url: http://lone }\n`);
    const dry = await restore(b.app, text, true);
    expect(dry.status).toBe(200);
    const summary = (await dry.json()) as RestoreCheck;
    expect(summary).toEqual({
      now: { sections: 1, services: 1, uploads: 0, connected: 0, hosts: 0 },
      file: { sections: 2, services: 3, uploads: 1, connected: 1, hosts: 0, name: 'Test Lab', exportedAt: JSON.parse(text).exportedAt },
      problems: [],
      backupDir: join(b.dir, 'backups'),
    });
    expect(b.store.board.name).toBe('Elsewhere'); // a dry run changes nothing

    const res = await restore(b.app, text);
    expect(res.status).toBe(200);
    expect(b.store.board).toEqual(a.store.board);
    expect(readFileSync(b.store.path, 'utf8')).toContain('apiKey: s3cret');
    const photos = b.store.board.sections[0].services[1];
    expect(photos.logo).toBe(a.upload);
    expect(readFileSync(join(b.dir, 'logos', photos.logo!)).equals(PNG)).toBe(true);
    b.live.stop();
  });

  it('writes uploads under their content hash, whatever the file called them', async () => {
    const a = setup();
    const file = JSON.parse((await download(a.app)).text);
    a.live.stop();
    const name = Object.keys(file.uploads)[0];
    file.uploads = { 'renamed.png': file.uploads[name] };
    file.board.sections[0].services[1].logo = 'uploads/renamed.png';

    const b = setup();
    await restore(b.app, JSON.stringify(file));
    expect(b.store.board.sections[0].services[1].logo).toBe(a.upload);
    expect(existsSync(join(b.dir, 'logos', 'uploads', 'renamed.png'))).toBe(false);
    b.live.stop();
  });

  it('says what it will leave out, and leaves it out', async () => {
    const a = setup();
    const file = JSON.parse((await download(a.app)).text);
    a.live.stop();
    file.board.sections[1].services.push({ name: 'Readarr' }, { url: 'http://nameless' });
    file.uploads = { 'bad.png': Buffer.from('not an image').toString('base64'), '../escape.png': file.uploads[Object.keys(file.uploads)[0]] };
    file.board.sections[0].services[1].logo = 'uploads/missing.png';

    const b = setup();
    const summary = (await (await restore(b.app, JSON.stringify(file), true)).json()) as RestoreSummary;
    expect(summary.problems).toEqual([
      'Readarr, in Network, has no address.',
      'A service in Network has no name (http://nameless).',
      expect.stringMatching(/^The uploaded logo bad\.png is left out: /),
      'The uploaded logo "../escape.png" can\'t be read.',
      "Photos's uploaded logo isn't in the file, so its logo will be found again.",
    ]);
    expect(summary.file.services).toBe(3);
    expect((await restore(b.app, JSON.stringify(file))).status).toBe(200);
    expect(b.store.find('photos')?.service.logo).toBeUndefined();
    expect(b.store.find('readarr')).toBeUndefined();
    expect(existsSync(join(b.dir, 'logos', 'escape.png'))).toBe(false);
    b.live.stop();
  });

  it('rejects a bad file without touching services.yaml', async () => {
    const { app, store, live } = setup();
    const before = readFileSync(store.path, 'utf8');
    const good = JSON.parse((await download(app)).text);
    const bad: [string, RegExp][] = [
      ['not json at all', /isn't JSON/],
      [JSON.stringify({ name: 'x', sections: [] }), /no "format": "homelabhome-backup"/],
      [JSON.stringify({ ...good, version: 2 }), /version 2, from a newer HomeLabHome/],
      [JSON.stringify({ ...good, version: '1' }), /doesn't say which version/],
      [JSON.stringify({ ...good, board: 'nope' }), /no board/],
      [JSON.stringify({ ...good, board: { name: 'Empty', sections: [] } }), /no services/],
    ];
    for (const [body, error] of bad) {
      for (const dry of [true, false]) {
        const res = await restore(app, body, dry);
        expect(res.status).toBe(400);
        expect(((await res.json()) as { error: string }).error).toMatch(error);
      }
    }
    const big = await restore(app, ' '.repeat(MAX_BACKUP_BYTES + 1));
    expect(big.status).toBe(413);
    expect(readFileSync(store.path, 'utf8')).toBe(before);
    expect(existsSync(store.snapshotDir)).toBe(false);
    live.stop();
  });

  it('copies services.yaml to backups/ before replacing it, keeping the last 10', async () => {
    const { app, store, live } = setup();
    const before = readFileSync(store.path, 'utf8');
    const text = (await download(app)).text;
    await restore(app, text);
    const [first] = readdirSync(store.snapshotDir);
    expect(first).toMatch(/^services-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.yaml$/);
    expect(readFileSync(join(store.snapshotDir, first), 'utf8')).toBe(before);
    // The hand-written comment at the top of the file survives a restore too.
    expect(readFileSync(store.path, 'utf8').startsWith('# my homelab, by hand\n')).toBe(true);

    for (let i = 0; i < 12; i++) store.replace(store.board, new Date(Date.UTC(2030, 0, 1, 0, 0, i)));
    const kept = readdirSync(store.snapshotDir).sort();
    expect(kept).toHaveLength(KEEP_SNAPSHOTS);
    expect(kept[kept.length - 1]).toBe('services-2030-01-01T00-00-11-000Z.yaml');
    expect(kept).not.toContain(first);
    live.stop();
  });
});
