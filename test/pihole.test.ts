import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PiholeData } from '../src/shared/integrations/pihole';
import type { Board } from '../src/shared/types';
import { AppDetector } from '../src/server/detect';
import { pihole } from '../src/server/integrations/pihole';
import { contextFor, LiveRunner } from '../src/server/live';
import { notBlocking, percentWords, piholeSummary, piholeView } from '../src/client/integrations/pihole';
import { fakeService, type FakeRequest, type FakeService } from './helpers/fake-service';

const PASSWORD = 'made-up-app-password';

/** A Pi-hole that hands out sessions and refuses requests without a live one, as the real one does. */
async function fakePihole() {
  const live = new Set<string>();
  let made = 0;
  const locked = (answer: unknown) => (req: FakeRequest) => (live.has(String(req.headers['x-ftl-sid'])) ? answer : { status: 401, body: { error: { key: 'unauthorized' } } });
  const svc = await fakeService({
    'GET /api/info/login': { https_port: 443, dns: true, took: 0.0001 },
    'POST /api/auth': (req: FakeRequest) => {
      if (JSON.parse(req.body).password !== PASSWORD) return { status: 401, body: { session: { valid: false, totp: false, sid: null, validity: -1, message: 'password incorrect' } } };
      const sid = `sid-${++made}`;
      live.add(sid);
      return { session: { valid: true, totp: false, sid, csrf: 'c', validity: 1800, message: 'app-password correct' } };
    },
    'DELETE /api/auth': (req: FakeRequest) => (live.delete(String(req.headers['x-ftl-sid'])) ? { status: 204 } : { status: 401 }),
    'GET /api/info/version': locked({ version: { core: { local: { version: 'v6.4', branch: 'master' } }, web: {}, ftl: {} } }),
    'GET /api/dns/blocking': locked({ blocking: 'enabled', timer: null }),
    'GET /api/stats/summary': locked({ queries: { total: 41283, blocked: 12963, percent_blocked: 31.4 }, clients: { active: 9 } }),
    'GET /api/stats/top_domains': locked({ domains: [{ domain: 'ads.example.com', count: 2184 }], total_queries: 41283, blocked_queries: 12963 }),
    'GET /api/stats/top_clients': locked({ clients: [{ ip: '192.0.2.60', name: 'tv.example.lan', count: 11920 }, { ip: '192.0.2.61', name: '', count: 6033 }] }),
  });
  const signIns = () => svc.requests.filter((r) => r.method === 'POST').length;
  return { svc, live, locked, signIns };
}

let pi: Awaited<ReturnType<typeof fakePihole>>;
let extra: FakeService | undefined;
beforeEach(async () => {
  pi = await fakePihole();
});
afterEach(async () => {
  vi.useRealTimers();
  await pi.svc.close();
  await extra?.close();
  extra = undefined;
});

const context = (password = PASSWORD, address = `${pi.svc.url}/admin`) => contextFor(address, { password }, pihole);
const run = (ctx: ReturnType<typeof context>) => pihole.fetch.run(ctx) as Promise<PiholeData>;

describe('the Pi-hole module', () => {
  it('is recognised by its page and its sign-in info, without a password, and nothing else is', async () => {
    const page = (title: string) => ({ status: 200, body: Buffer.from(`<title>${title}</title>`), type: 'text/html' });
    const found = async () => {
      const d = new AppDetector([pihole]);
      await d.look(`${pi.svc.url}/admin`);
      return d.appAt(`${pi.svc.url}/admin`);
    };
    pi.svc.set('GET /admin', page('Pi-hole raspberrypi'));
    expect(await found()).toBe('pihole');
    expect(pi.signIns()).toBe(0);
    // v5 has the page but not this API; other apps answer any path with their own page
    pi.svc.set('GET /api/info/login', { status: 404 });
    expect(await found()).toBeUndefined();
    pi.svc.set('GET /api/info/login', page('Pi-hole'));
    expect(await found()).toBeUndefined();
    pi.svc.set('GET /api/info/login', { https_port: 443, dns: true });
    pi.svc.set('GET /admin', page('Another app'));
    expect(await found()).toBeUndefined();
  });

  it('finds the API beside the admin page', () => {
    expect(pihole.apiBase!('http://192.0.2.53/admin')).toBe('http://192.0.2.53');
    expect(pihole.apiBase!('http://192.0.2.53:8080/admin/login#x')).toBe('http://192.0.2.53:8080');
    expect(pihole.apiBase!('https://dns.example.lan/pihole/admin/')).toBe('https://dns.example.lan/pihole');
    expect(pihole.apiBase!('http://192.0.2.53')).toBe('http://192.0.2.53');
  });

  it('tests the connection with the session in its header, gives the version and signs out', async () => {
    expect(await pihole.test(context())).toEqual({ ok: true, version: 'v6.4' });
    expect(pi.svc.requests.map((r) => `${r.method} ${r.path}`)).toEqual(['POST /api/auth', 'GET /api/info/version', 'DELETE /api/auth']);
    expect(pi.svc.requests[1].headers['x-ftl-sid']).toBe('sid-1');
    expect(pi.live.size).toBe(0);
  });

  it('signs out even when the rest of the test fails', async () => {
    pi.svc.set('GET /api/info/version', { status: 500 });
    await expect(pihole.test(context())).rejects.toThrow('answered 500');
    expect(pi.live.size).toBe(0);
  });

  it('says why a sign-in was refused, and never repeats the password', async () => {
    await expect(pihole.test(context('wrong-one'))).rejects.toThrow(/^password refused$/);
    pi.svc.set('POST /api/auth', { status: 400 });
    await expect(pihole.test(context())).rejects.toThrow('use an app password');
    pi.svc.set('POST /api/auth', { status: 429 });
    await expect(pihole.test(context())).rejects.toThrow('no free session');
    expect(await pihole.test(context(''))).toMatchObject({ ok: false });
  });

  it('does not connect to an app that is not Pi-hole', async () => {
    extra = await fakeService({ 'POST /api/auth': { token: 'x' } });
    await expect(pihole.test(context(PASSWORD, extra.url))).rejects.toThrow("doesn't look like Pi-hole");
  });

  it('fetches blocking, the counts, and the top lists', async () => {
    expect(await run(context())).toEqual({
      version: 'v6.4',
      blocking: 'enabled',
      timer: null,
      queries: 41283,
      blocked: 12963,
      percent: 31.4,
      topBlocked: [{ name: 'ads.example.com', count: 2184 }],
      topClients: [
        { name: 'tv.example.lan', count: 11920 },
        { name: '192.0.2.61', count: 6033 },
      ],
    });
    expect(pi.svc.requests.find((r) => r.path === '/api/stats/top_domains')?.query.get('blocked')).toBe('true');
    // reading, never changing: the only writes are the sign-in
    expect(pi.svc.requests.filter((r) => r.method !== 'GET').map((r) => r.path)).toEqual(['/api/auth']);
  });

  it('keeps the tile when only the extras fail', async () => {
    for (const path of ['/api/info/version', '/api/stats/top_domains', '/api/stats/top_clients']) pi.svc.set(`GET ${path}`, { status: 500 });
    expect(await run(context())).toMatchObject({ queries: 41283, version: '', topBlocked: [], topClients: [] });
  });

  it('uses one session for every run, and asks for the lists only now and then', async () => {
    const ctx = context();
    for (let i = 0; i < 4; i++) await run(ctx);
    expect(pi.signIns()).toBe(1);
    expect(pi.svc.count('/api/dns/blocking')).toBe(4);
    expect(pi.svc.count('/api/stats/top_domains')).toBe(1);
    expect(pi.svc.count('/api/stats/top_clients')).toBe(1);
    expect(pi.svc.count('/api/info/version')).toBe(1);
  });

  it('signs in again, once, when its session has ended', async () => {
    const ctx = context();
    await run(ctx);
    pi.live.clear();
    expect((await run(ctx)).queries).toBe(41283);
    expect(pi.signIns()).toBe(2);
    expect([...pi.live]).toEqual(['sid-2']);
  });

  it('does not keep trying a refused password', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const ctx = context('wrong-one');
    for (let i = 0; i < 5; i++) await expect(run(ctx)).rejects.toThrow('password refused');
    expect(pi.signIns()).toBe(1);
    vi.setSystemTime(Date.now() + 301_000);
    await expect(run(ctx)).rejects.toThrow('password refused');
    expect(pi.signIns()).toBe(2);
  });

  it('tries again on the next run after no reply', async () => {
    const ctx = context();
    const answer = { session: { valid: true, sid: 'sid-x' } };
    pi.svc.set('POST /api/auth', { status: 503 });
    await expect(run(ctx)).rejects.toThrow('answered 503');
    pi.live.add('sid-x');
    pi.svc.set('POST /api/auth', answer);
    expect((await run(ctx)).blocking).toBe('enabled');
  });

  it('does not use up sessions when new ones are refused too', async () => {
    const ctx = context();
    pi.svc.set('GET /api/dns/blocking', { status: 401 });
    for (let i = 0; i < 4; i++) await expect(run(ctx)).rejects.toThrow('key refused');
    expect(pi.signIns()).toBe(2);
    expect(pi.live.size).toBeLessThanOrEqual(1);
  });

  it('works on a Pi-hole with no password, which has no sessions', async () => {
    const open = { blocking: 'enabled', timer: null };
    extra = await fakeService({ 'POST /api/auth': { session: { valid: true, sid: null } }, 'GET /api/dns/blocking': open, 'GET /api/stats/summary': { queries: { total: 1 } } });
    const ctx = context('anything', extra.url);
    expect((await run(ctx)).queries).toBe(1);
    await pihole.close!(ctx);
    expect(extra.requests.some((r) => r.method === 'DELETE' || r.headers['x-ftl-sid'])).toBe(false);
  });
});

describe('a connected Pi-hole on the board', () => {
  const board = (password?: string, kind = 'tracked') =>
    ({ name: 'b', sections: [{ name: 'Network', services: password ? [{ id: 'dns', name: 'DNS', url: `${pi.svc.url}/admin`, kind, integration: { type: 'pihole', fields: { password } } }] : [] }] }) as unknown as Board;

  it('is signed out when its service is removed, stopped or changed, and when the server stops', async () => {
    const live = new LiveRunner([pihole]);
    const start = async () => {
      live.sync(board(PASSWORD));
      await vi.waitFor(() => expect(live.snapshot().dns?.ok).toBe(true));
      expect(pi.live.size).toBe(1);
    };
    await start();
    live.sync(board());
    await vi.waitFor(() => expect(pi.live.size).toBe(0));
    await start();
    live.sync(board(PASSWORD, 'shut-down'));
    await vi.waitFor(() => expect(pi.live.size).toBe(0));
    await start();
    live.sync(board('wrong-one'));
    await vi.waitFor(() => expect(pi.live.size).toBe(0));
    await vi.waitFor(() => expect(live.snapshot().dns).toMatchObject({ ok: false, error: "can't read Pi-hole: password refused" }));
    await start();
    await live.stop();
    expect(pi.live.size).toBe(0);
  });

  it('is signed out even when removed in the middle of signing in', async () => {
    const live = new LiveRunner([pihole]);
    live.sync(board(PASSWORD));
    await live.stop();
    expect(pi.signIns()).toBe(1);
    expect(pi.live.size).toBe(0);
    expect(live.snapshot()).toEqual({});
  });
});

describe('the Pi-hole tile', () => {
  const d: PiholeData = { version: 'v6.4', blocking: 'enabled', timer: null, queries: 41283, blocked: 12963, percent: 31.4, topBlocked: [], topClients: [] };

  it('says in words whether it is blocking, in orange when it is not', () => {
    expect(piholeSummary(d)).toBe('blocking on');
    expect(piholeView.warn!(d)).toBe(false);
    expect(notBlocking(d)).toBeNull();
    const off: PiholeData = { ...d, blocking: 'disabled' };
    expect(piholeSummary(off)).toBe('blocking off');
    expect(piholeView.warn!(off)).toBe(true);
    expect(notBlocking(off)).toEqual({ word: 'Not blocking', why: 'until turned back on' });
    expect(notBlocking({ ...off, timer: 241.6 })?.why).toBe('back on in 4m');
    expect(notBlocking({ ...d, blocking: 'failed' })?.why).toBe('blocking failed to start');
    expect(piholeSummary({ ...d, blocking: 'unknown' })).toBe('blocking unknown');
  });

  it('opens its panel from the body, so the header has no button', () => {
    expect(piholeView.more).toBeUndefined();
    expect(piholeView.Expanded).toBeDefined();
  });

  it('rounds the share, but never a little to nothing', () => {
    expect(percentWords(31.4)).toBe('31%');
    expect(percentWords(0.3)).toBe('<1%');
    expect(percentWords(0)).toBe('0%');
  });
});
