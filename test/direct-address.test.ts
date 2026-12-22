// A service's secondary address (`secondary:` in the file, `direct` in the code): when it is up, what the tile opens,
// which address live data reads, the addresses written on tiles, and the file.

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
import { liveAddress, reachOf, shownAddresses, type Addressed } from '../src/shared/reach';
import type { CheckResult } from '../src/shared/types';

const NAME = 'https://jellyfin.example.com';
const DIRECT = 'http://192.0.2.10:8096';
const svc: Addressed = { kind: 'tracked', url: NAME, direct: DIRECT };

describe('reachOf', () => {
  const reach = (main?: CheckResult, second?: CheckResult) => {
    const r = reachOf(svc, { ...(main && { [NAME]: main }), ...(second && { [DIRECT]: second }) });
    return [r.status, r.href === DIRECT ? 'second' : 'main', r.viaDirect];
  };

  it.each<[CheckResult | undefined, CheckResult | undefined, unknown[]]>([
    // The main address works, so nothing else matters.
    ['up', 'up', ['up', 'main', false]],
    ['up', 'gateway', ['up', 'main', false]],
    ['up', 'down', ['up', 'main', false]],
    ['up', undefined, ['up', 'main', false]],
    // It doesn't, and the secondary one does.
    ['down', 'up', ['up', 'second', true]],
    ['down', 'gateway', ['up', 'second', true]],
    ['down', 'down', ['down', 'main', false]],
    ['down', undefined, ['checking', 'main', false]],
    // A gateway error is a proxy that can't reach the app, unless both addresses say it.
    ['gateway', 'up', ['up', 'second', true]],
    ['gateway', 'gateway', ['up', 'main', false]],
    ['gateway', 'down', ['down', 'main', false]],
    ['gateway', undefined, ['checking', 'main', false]],
    // Before the main one has been checked, a click still opens it.
    [undefined, 'up', ['up', 'main', false]],
    [undefined, 'down', ['checking', 'main', false]],
    [undefined, undefined, ['checking', 'main', false]],
  ])('main %s, secondary %s', (main, second, want) => {
    expect(reach(main, second)).toEqual(want);
  });

  it('takes the two in either order: an IP first, then a name', () => {
    const swapped: Addressed = { kind: 'tracked', url: DIRECT, direct: NAME };
    expect(reachOf(swapped, { [DIRECT]: 'down', [NAME]: 'up' })).toEqual({ status: 'up', href: NAME, viaDirect: true });
    expect(reachOf(swapped, { [DIRECT]: 'up', [NAME]: 'down' })).toEqual({ status: 'up', href: DIRECT, viaDirect: false });
  });

  it('without a secondary address, any reply is up', () => {
    const plain: Addressed = { kind: 'tracked', url: NAME };
    expect(reachOf(plain, { [NAME]: 'gateway' }).status).toBe('up');
    expect(reachOf(plain, { [NAME]: 'down' }).status).toBe('down');
    expect(reachOf(plain, {}).status).toBe('checking');
  });

  it('a stopped or external service keeps its own address', () => {
    expect(reachOf({ ...svc, kind: 'shut-down' }, { [DIRECT]: 'up', [NAME]: 'down' })).toEqual({ status: 'shut-down', href: NAME, viaDirect: false });
  });
});

describe('liveAddress', () => {
  it('prefers whichever is an IP, then the secondary', () => {
    expect(liveAddress({ url: NAME, direct: DIRECT })).toBe(DIRECT);
    expect(liveAddress({ url: DIRECT, direct: NAME })).toBe(DIRECT);
    expect(liveAddress({ url: 'http://192.0.2.10', direct: DIRECT })).toBe(DIRECT);
    expect(liveAddress({ url: NAME, direct: 'http://nas.example.lan:8096' })).toBe('http://nas.example.lan:8096');
    expect(liveAddress({ url: NAME })).toBe(NAME);
  });

  it('reads what is being typed: no scheme, spaces, nothing yet', () => {
    expect(liveAddress({ url: ' 192.0.2.10:8096 ', direct: 'jellyfin.example.lan' })).toBe('192.0.2.10:8096');
    expect(liveAddress({ url: NAME, direct: '  ' })).toBe(NAME);
    expect(liveAddress({ url: '', direct: '' })).toBe('');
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
/** A module that notes the addresses it is run at and tested at. */
const demo = (run: string[], tested: string[] = []): IntegrationModule => ({
  id: 'demo', name: 'Demo', logo: 'demo', detect: {}, pitch: '', fields: [], tile: { size: 'small' },
  fetch: { intervalSeconds: 60, run: async (ctx) => void run.push(ctx.address) },
  test: async (ctx) => (tested.push(ctx.address), { ok: true, version: '1' }),
});
const send = (method: string, body: unknown) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('the file and the API', () => {
  it('saves secondary:, checks both addresses, and drops it when cleared', async () => {
    const { app, store, asked } = setup();
    const base = { name: 'Jellyfin', url: NAME, section: 'Media' };
    expect((await app.request('/api/services', send('POST', { ...base, direct: '192.0.2.10:8096' }))).status).toBe(201);
    expect(YAML.parse(readFileSync(store.path, 'utf8')).sections[0].services[0]).toEqual({ name: 'Jellyfin', url: NAME, secondary: DIRECT });
    expect(asked()).toEqual([NAME, DIRECT]);
    await app.request('/api/services/jellyfin', send('PUT', base));
    expect(store.board.sections[0].services[0].direct).toBeUndefined();
    expect(asked()).toEqual([NAME]);
  });

  it('refuses a bad secondary address, naming it, connected or not', async () => {
    const res = await setup().app.request('/api/services', send('POST', { name: 'X', url: NAME, direct: 'ftp://192.0.2.1', section: 'A' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/secondary address/);
    const connected = await setup(undefined, [demo([])]).app.request('/api/services', send('POST', { name: 'X', url: NAME, direct: 'ftp://192.0.2.1', section: 'A', integration: { type: 'demo', fields: {} } }));
    expect((await connected.json()).error).toMatch(/^The secondary address/);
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

  it.each([
    ['secondary', NAME, DIRECT],
    ['main', DIRECT, NAME],
  ])('reads live data, and asks what the app is, at the IP when it is the %s address', async (_, url, direct) => {
    const run: string[] = [];
    const tested: string[] = [];
    const { live, app } = setup(`sections:\n  - name: A\n    services:\n      - { name: X, url: "${url}", direct: "${direct}", integration: { type: demo } }\n`, [demo(run, tested)]);
    live.stop();
    expect(run).toEqual([DIRECT]);
    expect((await app.request('/api/services', send('POST', { name: 'Y', url, direct, section: 'A', integration: { type: 'demo', fields: {} } }))).status).toBe(201);
    live.stop();
    expect(tested).toEqual([DIRECT]);
  });
});

describe('editing a connected service', () => {
  const yaml = `sections:\n  - name: A\n    services:\n      - { name: X, url: "${NAME}", direct: "${DIRECT}", integration: { type: demo, token: s3cret } }\n`;
  const edit = async (fields: Record<string, string>, type = 'demo') => {
    const { live, app, store } = setup(yaml, [demo([]), { ...demo([]), id: 'other' }]);
    live.stop();
    const id = store.board.sections[0].services[0].id;
    const res = await app.request(`/api/services/${id}`, send('PUT', { name: 'X', url: DIRECT, direct: NAME, section: 'A', integration: { type, fields } }));
    expect(res.status).toBe(200);
    live.stop();
    return store.board.sections[0].services[0].integration;
  };

  // The page never holds a saved secret, so the form sends no field at all until one is typed in.
  it.each([['not sent', {}], ['sent empty', { token: '' }]])('keeps the saved secret when it is %s', async (_, fields) => {
    expect(await edit(fields as Record<string, string>)).toEqual({ type: 'demo', fields: { token: 's3cret' } });
  });

  it('replaces it when a new one is typed, and never hands it to another app', async () => {
    expect((await edit({ token: 'new' }))?.fields).toEqual({ token: 'new' });
    expect(await edit({}, 'other')).toEqual({ type: 'other', fields: {} });
  });
});

describe('the tile and the form', () => {
  const tile = (p: Partial<TileProps>) => renderToStaticMarkup(createElement(Tile, { name: 'Jellyfin', url: NAME, logo: { src: null, source: 'monogram' }, status: 'up', ...p }));

  it('says it is up at its second address', () => {
    const html = tile({ url: DIRECT, viaDirect: true });
    expect(html).toContain('2nd address');
    expect(html).toContain('aria-label="Open Jellyfin, up at its secondary address"');
    expect(html).not.toContain('no reply');
  });

  it('writes each address as its own link, never one inside another', () => {
    const html = tile({ addresses: [NAME, DIRECT] });
    expect(html).toContain('>jellyfin.example.com</a>');
    expect(html).toContain('>192.0.2.10:8096</a>');
    expect(html).not.toMatch(/<a [^>]*>(?:(?!<\/a>).)*<a /);
  });

  it('previews as checking once the secondary address changes', () => {
    const saved = { url: NAME, direct: DIRECT };
    expect(previewStatusFor('tracked', saved, NAME, 'up', DIRECT)).toBe('up');
    expect(previewStatusFor('tracked', saved, NAME, 'up', '')).toBe('checking');
  });
});
