import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/server/app';
import { AppDetector } from '../src/server/detect';
import { IntegrationError } from '../src/server/integrations/types';
import { fakeService } from './helpers/fake-service';
import type { IntegrationModule } from '../src/server/integrations/types';
import { LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { Store } from '../src/server/store';
import { modules as shipped } from '../src/server/integrations';
import { liveViews } from '../src/client/integrations';

// A module like the first one will be, to show that one drops in without touching anything else.
const fake: IntegrationModule = {
  id: 'jellyfin',
  name: 'Jellyfin',
  logo: 'jellyfin',
  detect: {},
  pitch: 'Jellyfin can show what is playing.',
  fields: [
    { id: 'apiKey', label: 'API key', kind: 'secret', required: true, hint: 'In Jellyfin: Dashboard, API keys, then +.' },
    { id: 'user', label: 'User', kind: 'text', required: false, hint: '' },
  ],
  tile: { size: 'large' },
  fetch: { intervalSeconds: 10, run: async (ctx) => ({ streams: 1, key: ctx.fields.apiKey.length }) },
  test: async (ctx) => (ctx.fields.apiKey === 'good' ? { ok: true, version: '10.11.5' } : { ok: false, error: 'key refused' }),
};

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'sw-int-'));
  const store = new Store(join(dir, 'services.yaml'));
  const live = new LiveRunner([fake]);
  const app = createApp({ store, monitor: new StatusMonitor(), logos: new LogoResolver(dir), live, modules: [fake] });
  return { store, live, app };
}

describe('the integration contract', () => {
  it('every shipped module has a view under the same id, and the other way round', () => {
    const ids = shipped.map((m) => m.id).sort();
    expect(Object.keys(liveViews).sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every shipped module declares what the form and the board need', () => {
    for (const m of shipped) {
      expect(m.detect.page ?? m.detect.ask, `${m.id} needs a way to be recognised`).toBeDefined();
      expect(['small', 'large'], m.id).toContain(m.tile.size);
      expect(m.fetch.intervalSeconds, m.id).toBeGreaterThanOrEqual(5);
      for (const f of m.fields) expect(f.hint, `${m.id}.${f.id} needs a hint saying where to find it`).not.toBe('');
    }
  });

  it('never sends a secret back to the page, and tests with the saved one', async () => {
    const { app, store, live } = setup();
    store.update('jellyfin', {
      name: 'Jellyfin',
      url: 'http://192.0.2.10:8096',
      kind: 'tracked',
      section: 'Tools',
      integration: { type: 'jellyfin', fields: { apiKey: 'good', user: 'alex' } },
    });
    const state = await (await app.request('/api/state')).json();
    const svc = state.board.sections.flatMap((s: { services: unknown[] }) => s.services).find((s: { id: string }) => s.id === 'jellyfin');
    expect(svc.integration).toEqual({ type: 'jellyfin', fields: { user: 'alex' }, saved: ['apiKey'] });
    expect(JSON.stringify(state)).not.toContain('"good"');

    const test = await app.request('/api/integrations/jellyfin/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: svc.url, fields: { apiKey: '' }, serviceId: 'jellyfin' }),
    });
    expect(await test.json()).toEqual({ ok: true, version: '10.11.5' });

    await new Promise((r) => setTimeout(r, 20));
    expect(live.snapshot().jellyfin).toMatchObject({ ok: true, data: { streams: 1, key: 4 } });
    live.stop();
  });

  it('lists the modules without their functions', async () => {
    const { app, live } = setup();
    const [def] = await (await app.request('/api/integrations')).json();
    expect(def).toMatchObject({ id: 'jellyfin', tile: { size: 'large' } });
    expect(def.fetch).toBeUndefined();
    live.stop();
  });
});

describe('finding the app at an address', () => {
  const mod = (id: string, detect: IntegrationModule['detect']): IntegrationModule => ({ ...fake, id, detect });
  const html = (body: string) => ({ status: 200, body: Buffer.from(body), type: 'text/html' });
  const file = () => join(mkdtempSync(join(tmpdir(), 'sw-det-')), 'apps.json');
  const boardWith = (url: string, kind = 'tracked') => ({ name: 'B', sections: [{ name: 'S', services: [{ id: 'x', name: 'Whatever', url, kind }] }] }) as never;

  it('reads the home page once, then asks only the likely modules, without a key', async () => {
    const svc = await fakeService({ 'GET /': html('<title> The  App </title>'), 'GET /who': { app: 'right' } });
    let wrong = 0;
    const d = new AppDetector([
      mod('silent', {}),
      mod('wrong', { page: (p) => p.title === 'Other', ask: async () => { wrong++; return true; } }),
      mod('right', { page: (p) => /The\s+App/.test(p.title), ask: async (ctx) => { expect(ctx.fields).toEqual({}); return (await ctx.json<{ app: string }>('/who')).app === 'right'; } }),
    ]);
    expect(await d.look(svc.url)).toBe(true);
    expect(d.appAt(svc.url)).toBe('right');
    expect(wrong).toBe(0);
    expect(svc.count('/')).toBe(1);
    await svc.close();
  });

  it('keeps asking until there is a clear answer, then stops', async () => {
    const svc = await fakeService({ 'GET /': { status: 503 } });
    const d = new AppDetector([mod('app', { page: (p) => p.html.includes('app') })], undefined, 20);
    d.sync(boardWith(svc.url));
    d.start();
    // waits for the result, not a fixed time: a busy machine is slow
    await vi.waitFor(() => expect(svc.count('/')).toBeGreaterThan(1), 4000);
    expect(d.appAt(svc.url)).toBeUndefined();
    svc.set('GET /', html('app'));
    await vi.waitFor(() => expect(d.appAt(svc.url)).toBe('app'), 4000);
    const n = svc.count('/');
    await new Promise((r) => setTimeout(r, 100));
    expect(svc.count('/')).toBe(n);
    d.stop();
    await svc.close();
  });

  it('a module that got no answer is not a no', async () => {
    const svc = await fakeService({ 'GET /': html('app') });
    const d = new AppDetector([mod('app', { ask: async () => { throw new IntegrationError('no reply', true); } })]);
    expect(await d.look(svc.url)).toBe(false);
    const sure = new AppDetector([mod('app', { ask: async () => { throw new IntegrationError('not found: /who'); } })]);
    expect(await sure.look(svc.url)).toBe(true);
    expect(sure.appAt(svc.url)).toBeUndefined();
    await svc.close();
  });

  it('remembers the app through an outage, a login page and a restart, but not another app', async () => {
    const f = file();
    const svc = await fakeService({ 'GET /': html('one') });
    const mods = ['one', 'two'].map((w) => mod(w, { page: (p) => p.html === w }));
    const d = new AppDetector(mods, f);
    d.sync(boardWith(svc.url));
    await d.look(svc.url);
    for (const answer of [{ status: 502 }, html('log in')]) {
      svc.set('GET /', answer);
      await d.look(svc.url);
      expect(d.appAt(svc.url)).toBe('one');
    }
    expect(new AppDetector(mods, f).appAt(svc.url)).toBe('one');
    svc.set('GET /', html('two'));
    await d.look(svc.url);
    expect(d.appAt(svc.url)).toBe('two');
    // off the board, it is forgotten
    d.sync(boardWith('http://192.0.2.1'));
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({});
    await svc.close();
  });

  it('asks a "none of them" again once there is a new integration, and never asks a stopped or external service by itself', async () => {
    const f = file();
    const svc = await fakeService({ 'GET /': html('new') });
    const old = mod('old', { page: () => false });
    const d = new AppDetector([old], f);
    d.sync(boardWith(svc.url));
    await d.look(svc.url);
    expect(existsSync(f)).toBe(true);
    const run = async (mods: IntegrationModule[], kind?: string, asks = false) => {
      const n = svc.count('/');
      const x = new AppDetector(mods, f);
      x.sync(boardWith(svc.url, kind));
      x.start();
      if (asks) await vi.waitFor(() => expect(x.appAt(svc.url)).toBeDefined(), 4000);
      else await new Promise((r) => setTimeout(r, 60));
      x.stop();
      return [svc.count('/') - n, x.appAt(svc.url)];
    };
    const added = [old, mod('new', { page: (p) => p.html === 'new' })];
    expect(await run([old])).toEqual([0, undefined]);
    expect(await run(added, 'external')).toEqual([0, undefined]);
    expect(await run(added, 'shut-down')).toEqual([0, undefined]);
    expect(await run(added, undefined, true)).toEqual([1, 'new']);
    await svc.close();
  });
});

describe('saving a connection', () => {
  const setupWith = (test: IntegrationModule['test']) => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-conn-'));
    const mod = { ...fake, test };
    const store = new Store(join(dir, 'services.yaml'));
    const live = new LiveRunner([mod]);
    const app = createApp({ store, monitor: new StatusMonitor(), logos: new LogoResolver(dir), live, modules: [mod] });
    const send = (method: string, path: string, body: object) => app.request(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { store, live, send };
  };
  const body = (key: string, extra = {}) => ({ name: 'Den', url: 'http://192.0.2.10:8096', kind: 'shut-down', section: 'Tools', ...extra, integration: { type: 'jellyfin', fields: { apiKey: key } } });

  it('keeps one for an app that needs no key, through a save and a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-conn-'));
    const mod = { ...fake, fields: [], test: async () => ({ ok: true as const, version: '1' }), fetch: { intervalSeconds: 10, run: async () => 'data' } };
    const store = new Store(join(dir, 'services.yaml'));
    const live = new LiveRunner([mod]);
    const app = createApp({ store, monitor: new StatusMonitor(), logos: new LogoResolver(dir), live, modules: [mod] });
    const put = (integration?: object) =>
      app.request('/api/services/jellyfin', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Jellyfin', url: 'http://192.0.2.10:8096', kind: 'tracked', section: 'Tools', integration }) });
    expect((await put({ type: 'jellyfin', fields: {} })).status).toBe(200);
    await vi.waitFor(() => expect(live.snapshot().jellyfin).toMatchObject({ ok: true, data: 'data' }));
    expect(new Store(join(dir, 'services.yaml')).find('jellyfin')?.service.integration).toEqual({ type: 'jellyfin', fields: {} });
    expect((await put()).status).toBe(200);
    expect(store.find('jellyfin')?.service.integration).toBeUndefined();
    live.stop();
  });

  it('refuses one the app does not accept, and keeps nothing of it', async () => {
    const { store, live, send } = setupWith(async () => ({ ok: false, error: 'key refused' }));
    const res = await send('POST', '/api/services', body('bad', { kind: 'tracked' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Not saved. Can't connect to Jellyfin: key refused");
    expect(store.find('den')).toBeUndefined();
    live.stop();
  });

  it('checks again only when the key or address changes, and an app that is down stops only a new one', async () => {
    let calls = 0;
    let down = false;
    const { store, live, send } = setupWith(async () => {
      calls++;
      if (down) throw new IntegrationError('no reply', true);
      return { ok: true, version: '1' };
    });
    const put = (key: string, extra = {}) => send('PUT', '/api/services/jellyfin', body(key, { name: 'Jellyfin', kind: 'tracked', ...extra }));
    down = true;
    expect((await put('k1')).status).toBe(400);
    down = false;
    expect((await put('k1')).status).toBe(200);
    expect(calls).toBe(2);
    expect((await put('')).status).toBe(200); // the saved key, untouched
    expect(calls).toBe(2);
    down = true;
    expect((await put('k1', { url: 'http://192.0.2.11:8096' })).status).toBe(200);
    expect(calls).toBe(3);
    expect(store.find('jellyfin')?.service.integration?.fields.apiKey).toBe('k1');
    live.stop();
  });

  it('sends a saved key only to an address the service has, in a test and on save', async () => {
    const sent: string[] = [];
    const { store, live, send } = setupWith(async (ctx) => (sent.push(`${ctx.address} ${ctx.fields.apiKey}`), { ok: true, version: '1' }));
    const main = 'https://jellyfin.example.lan';
    const second = 'http://192.0.2.10:8096';
    const saved = { name: 'Jellyfin', kind: 'tracked', url: main, direct: second };
    expect((await send('PUT', '/api/services/jellyfin', body('k1', saved))).status).toBe(200);
    const testAt = async (url: string, apiKey = '') => (await send('POST', '/api/integrations/jellyfin/test', { url, fields: { apiKey }, serviceId: 'jellyfin' })).json();
    sent.length = 0;

    for (const url of [main, second, `${main}/`, '192.0.2.10:8096']) expect(await testAt(url)).toMatchObject({ ok: true });
    expect(sent.every((s) => s.endsWith(' k1'))).toBe(true);
    sent.length = 0;

    const elsewhere = 'http://203.0.113.9:8096';
    expect(await testAt(elsewhere)).toMatchObject({ ok: false, error: 'New address: enter the API key again.' });
    // A stopped service is saved without a test, so it has to be refused there too.
    for (const kind of ['tracked', 'shut-down', 'external']) {
      const res = await send('PUT', '/api/services/jellyfin', body('', { ...saved, kind, direct: elsewhere }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('Not saved. New address: enter the API key again.');
    }
    expect(sent).toEqual([]);
    expect(store.find('jellyfin')?.service).toMatchObject({ url: main, direct: second });

    expect((await send('PUT', '/api/services/jellyfin', body('k2', { ...saved, direct: elsewhere }))).status).toBe(200);
    expect(sent).toEqual([`${elsewhere} k2`]);
    live.stop();
  });
});
