// A service's direct address: which of its two addresses decides its status and what the tile
// opens, the notice when many names fail at once, the addresses written on tiles, and the file.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { previewStatusFor } from '../src/client/components/ServiceForm';
import { Tile, type TileProps } from '../src/client/components/Tile';
import { createApp } from '../src/server/app';
import { makeBackup } from '../src/server/backup';
import { LiveRunner } from '../src/server/live';
import type { IntegrationModule } from '../src/server/integrations/types';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { parseBoard, Store } from '../src/server/store';
import { namesDown, reachOf, shownAddresses, type Addressed } from '../src/shared/reach';
import type { CheckResult } from '../src/shared/types';

const NAME = 'https://jellyfin.example.com';
const DIRECT = 'http://192.0.2.10:8096';
const svc: Addressed = { kind: 'tracked', url: NAME, direct: DIRECT };

describe('reachOf', () => {
  const reach = (direct?: CheckResult, name?: CheckResult) => {
    const r = reachOf(svc, { ...(direct && { [DIRECT]: direct }), ...(name && { [NAME]: name }) });
    return [r.status, r.href === DIRECT ? 'direct' : 'name', r.viaDirect];
  };

  it.each<[CheckResult | undefined, CheckResult | undefined, unknown[]]>([
    ['up', 'up', ['up', 'name', false]],
    ['up', 'down', ['up', 'direct', true]],
    ['up', 'gateway', ['up', 'direct', true]],
    // The app's own 503, passed on by the proxy.
    ['gateway', 'gateway', ['up', 'name', false]],
    ['gateway', 'down', ['up', 'direct', true]],
    ['down', 'up', ['down', 'name', false]],
    ['down', 'gateway', ['down', 'name', false]],
    ['down', 'down', ['down', 'name', false]],
    [undefined, 'down', ['checking', 'name', false]],
    ['up', undefined, ['up', 'name', false]],
  ])('direct %s, name %s', (direct, name, want) => {
    expect(reach(direct, name)).toEqual(want);
  });

  it('without a direct address, any reply is up, as before', () => {
    const plain: Addressed = { kind: 'tracked', url: NAME };
    expect(reachOf(plain, { [NAME]: 'gateway' }).status).toBe('up');
    expect(reachOf(plain, { [NAME]: 'down' }).status).toBe('down');
    expect(reachOf(plain, {}).status).toBe('checking');
  });

  it('a stopped or external service keeps its own address', () => {
    expect(reachOf({ ...svc, kind: 'shut-down' }, { [DIRECT]: 'up', [NAME]: 'down' })).toEqual({ status: 'shut-down', href: NAME, viaDirect: false });
  });
});

describe('namesDown', () => {
  const many = (n: number): Addressed[] => Array.from({ length: n }, (_, i) => ({ kind: 'tracked', url: `http://n${i}.example.com`, direct: `http://192.0.2.${i + 1}` }));
  const results = (services: Addressed[], failing: number) =>
    Object.fromEntries(services.flatMap((s, i) => [[s.direct!, 'up'], [s.url, i < failing ? 'down' : 'up']])) as Record<string, CheckResult>;

  it('counts them when it looks like one cause, and stays quiet otherwise', () => {
    const s = many(6);
    expect(namesDown(s, results(s, 6))).toBe(6);
    expect(namesDown(s, results(s, 3))).toBe(3);
    expect(namesDown(s, results(s, 2))).toBe(0);
    expect(namesDown(s, results(s, 0))).toBe(0);
    expect(namesDown(many(1), results(many(1), 1))).toBe(0);
  });
});

describe('shownAddresses', () => {
  it('follows the board’s setting', () => {
    expect(shownAddresses(svc)).toEqual([]);
    expect(shownAddresses(svc, 'name')).toEqual([NAME]);
    expect(shownAddresses(svc, 'direct')).toEqual([DIRECT]);
    expect(shownAddresses(svc, 'both')).toEqual([NAME, DIRECT]);
    expect(shownAddresses({ url: DIRECT }, 'direct')).toEqual([DIRECT]);
    expect(shownAddresses({ url: NAME }, 'direct')).toEqual([]);
    expect(shownAddresses({ url: NAME }, 'both')).toEqual([NAME]);
  });
});

function setup(yaml = 'name: Lab\nsections: []\n', modules: IntegrationModule[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'hlh-direct-'));
  writeFileSync(join(dir, 'services.yaml'), yaml);
  const logos = new LogoResolver(dir);
  logos.resolve = async () => ({ src: null, source: 'monogram' });
  const store = new Store(join(dir, 'services.yaml'));
  let asked: string[] = [];
  const monitor = new StatusMonitor();
  const setUrls = monitor.setUrls.bind(monitor);
  monitor.setUrls = (urls) => setUrls((asked = [...urls]));
  const live = new LiveRunner(modules);
  const app = createApp({ store, monitor, logos, live, modules });
  return { store, app, logos, live, asked: () => asked };
}
const send = (method: string, body: unknown) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('the file and the API', () => {
  it('saves direct:, checks both addresses, and drops it when cleared', async () => {
    const { app, store, asked } = setup();
    const base = { name: 'Jellyfin', url: NAME, section: 'Media' };
    expect((await app.request('/api/services', send('POST', { ...base, direct: '192.0.2.10:8096' }))).status).toBe(201);
    expect(YAML.parse(readFileSync(store.path, 'utf8')).sections[0].services[0]).toEqual({ name: 'Jellyfin', url: NAME, direct: DIRECT });
    expect(asked()).toEqual([NAME, DIRECT]);
    await app.request('/api/services/jellyfin', send('PUT', base));
    expect(store.board.sections[0].services[0].direct).toBeUndefined();
    expect(asked()).toEqual([NAME]);
  });

  it('refuses a bad direct address, naming it', async () => {
    const res = await setup().app.request('/api/services', send('POST', { name: 'X', url: NAME, direct: 'ftp://192.0.2.1', section: 'A' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/direct address/);
  });

  it('tolerates hand edits: no scheme, the same address twice, nonsense', () => {
    const read = (direct: string) => parseBoard(YAML.stringify({ sections: [{ name: 'A', services: [{ name: 'X', url: NAME, direct }] }] })).sections[0].services[0].direct;
    expect(read('192.0.2.10:8096')).toBe(DIRECT);
    expect(read(NAME)).toBeUndefined();
    expect(read('http://')).toBeUndefined();
  });

  it('sets which addresses show without touching the name, and refuses anything else', async () => {
    const { app, store } = setup();
    expect((await (await app.request('/api/board', send('PUT', { addresses: 'both' }))).json()).board).toMatchObject({ name: 'Lab', addresses: 'both' });
    await app.request('/api/board', send('PUT', { name: 'Den' }));
    expect(store.board).toMatchObject({ name: 'Den', addresses: 'both' });
    expect((await app.request('/api/board', send('PUT', { addresses: 'all' }))).status).toBe(400);
    await app.request('/api/board', send('PUT', { addresses: 'none' }));
    expect(readFileSync(store.path, 'utf8')).not.toContain('addresses');
  });

  it('carries both through a backup and a restore', async () => {
    const a = setup(`name: Lab\naddresses: both\nsections:\n  - name: A\n    services:\n      - { name: X, url: "${NAME}", direct: "${DIRECT}" }\n`);
    const b = setup();
    expect((await b.app.request('/api/restore', send('POST', makeBackup(a.store.board, a.logos.dir)))).status).toBe(200);
    expect(b.store.board).toEqual(a.store.board);
  });

  it('reads live data from the direct address', async () => {
    const seen: string[] = [];
    const mod: IntegrationModule = {
      id: 'demo', name: 'Demo', logo: 'demo', matches: ['demo'], pitch: '', fields: [], tile: { size: 'small' },
      fetch: { intervalSeconds: 60, run: async (ctx) => void seen.push(ctx.address) },
      test: async () => ({ ok: true, version: '1' }),
    };
    const { live } = setup(`sections:\n  - name: A\n    services:\n      - { name: X, url: "${NAME}", direct: "${DIRECT}", integration: { type: demo } }\n`, [mod]);
    live.stop();
    expect(seen).toEqual([DIRECT]);
  });
});

describe('the tile and the form', () => {
  const tile = (p: Partial<TileProps>) => renderToStaticMarkup(createElement(Tile, { name: 'Jellyfin', url: NAME, logo: { src: null, source: 'monogram' }, status: 'up', ...p }));

  it('says it is up via its IP', () => {
    const html = tile({ url: DIRECT, viaDirect: true });
    expect(html).toContain('via IP');
    expect(html).toContain('aria-label="Open Jellyfin, up at its direct address"');
    expect(html).not.toContain('no reply');
  });

  it('writes each address as its own link, never one inside another', () => {
    const html = tile({ addresses: [NAME, DIRECT] });
    expect(html).toContain('>jellyfin.example.com</a>');
    expect(html).toContain('>192.0.2.10:8096</a>');
    expect(html).not.toMatch(/<a [^>]*>(?:(?!<\/a>).)*<a /);
  });

  it('previews as checking once the direct address changes', () => {
    const saved = { url: NAME, direct: DIRECT };
    expect(previewStatusFor('tracked', saved, NAME, 'up', DIRECT)).toBe('up');
    expect(previewStatusFor('tracked', saved, NAME, 'up', '')).toBe('checking');
  });
});
