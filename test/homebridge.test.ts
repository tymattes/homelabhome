import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomebridgeData } from '../src/shared/integrations/homebridge';
import { AppDetector } from '../src/server/detect';
import { homebridge } from '../src/server/integrations/homebridge';
import { contextFor } from '../src/server/live';
import { boxDetail, homebridgeSummary, homebridgeView, inOrder, shortPlugin, updateWords, worthALook } from '../src/client/integrations/homebridge';
import { fakeService, type FakeRequest, type FakeService } from './helpers/fake-service';

const USER = 'homelabhome';
const PASSWORD = 'made-up-password';

const SETTINGS = { env: { packageName: 'homebridge-config-ui-x', homebridgeVersion: '2.6.0', packageVersion: '5.31.0', instanceId: 'made-up' }, formAuth: true, sessionTimeout: 28800 };
// As the UI answers, pairing PIN, setup code and MAC included: none of it may reach the page.
const CHILDREN = [
  { status: 'ok', paired: true, setupUri: 'X-HM://made-up-setup', username: '0E:00:00:00:00:01', port: 51001, pin: '031-45-154', name: 'Hue', plugin: 'homebridge-hue', identifier: '0E0000000001', pid: 101, manuallyStopped: false },
  { status: 'down', paired: true, setupUri: 'X-HM://made-up-setup-2', username: '0E:00:00:00:00:02', port: 51002, pin: '031-45-155', name: 'Ring', plugin: '@made-up/homebridge-ring', identifier: '0E0000000002', pid: null, manuallyStopped: false },
  { status: 'down', paired: true, setupUri: null, username: '0E:00:00:00:00:03', port: 51003, pin: '031-45-156', name: 'Sonos', plugin: 'homebridge-zp', identifier: '0E0000000003', manuallyStopped: true },
];
const VERSION = { name: 'homebridge', installedVersion: '2.6.0', latestVersion: '2.7.0', updateAvailable: true, installPath: '/made/up/path' };
const PLUGINS = [
  { name: 'homebridge-config-ui-x', displayName: 'Homebridge UI', installedVersion: '5.31.0', latestVersion: '5.31.0', updateAvailable: false },
  { name: 'homebridge-hue', displayName: 'Homebridge Hue', installedVersion: '0.13.0', latestVersion: '0.14.0', updateAvailable: true },
  { name: 'homebridge-zp', installedVersion: '1.4.0', latestVersion: '1.4.0', updateAvailable: false },
  { name: '@made-up/homebridge-ring', installedVersion: '13.0.0', latestVersion: null, updateAvailable: false },
];
const NODE = { currentVersion: 'v22.11.0', latestVersion: 'v22.12.0', updateAvailable: true, installPath: '/made/up/node' };

/** A Homebridge UI that hands out tokens and refuses requests without a live one, as the real one does. */
async function fakeHomebridge() {
  const live = new Set<string>();
  let made = 0;
  const locked = (answer: unknown) => (req: FakeRequest) => (live.has(String(req.headers.authorization).replace(/^Bearer /, '')) ? answer : { status: 401, body: { message: 'Unauthorized' } });
  const svc = await fakeService({
    'GET /': { status: 200, body: Buffer.from('<title>Homebridge</title>'), type: 'text/html' },
    'GET /api/auth/settings': SETTINGS,
    'POST /api/auth/login': (req: FakeRequest) => {
      const { username, password } = JSON.parse(req.body);
      if (username !== USER || password !== PASSWORD) return { status: 403, body: { message: 'Forbidden' } };
      const token = `token-${++made}`;
      live.add(token);
      return { status: 201, body: { access_token: token, token_type: 'Bearer', expires_in: 28800 } };
    },
    'GET /api/status/homebridge': locked({ status: 'ok' }),
    'GET /api/status/homebridge/child-bridges': locked(CHILDREN),
    'GET /api/status/homebridge-version': locked(VERSION),
    'GET /api/plugins': locked(PLUGINS),
    'GET /api/status/nodejs': locked(NODE),
  });
  const signIns = () => svc.requests.filter((r) => r.method === 'POST').length;
  return { svc, live, signIns };
}

let hb: Awaited<ReturnType<typeof fakeHomebridge>>;
let extra: FakeService | undefined;
beforeEach(async () => {
  hb = await fakeHomebridge();
});
afterEach(async () => {
  vi.useRealTimers();
  await hb.svc.close();
  await extra?.close();
  extra = undefined;
});

const context = (password = PASSWORD, address = hb.svc.url) => contextFor(address, { username: USER, password }, homebridge);
const run = (ctx: ReturnType<typeof context>) => homebridge.fetch.run(ctx) as Promise<HomebridgeData>;

describe('the Homebridge module', () => {
  it('is recognised by its page and its settings, without signing in, and nothing else is', async () => {
    const found = async () => {
      const d = new AppDetector([homebridge]);
      await d.look(hb.svc.url);
      return d.appAt(hb.svc.url);
    };
    expect(await found()).toBe('homebridge');
    expect(hb.signIns()).toBe(0);
    // another app that answers every path with its page, or a different UI
    hb.svc.set('GET /api/auth/settings', { status: 200, body: Buffer.from('<title>Homebridge</title>'), type: 'text/html' });
    expect(await found()).toBeUndefined();
    hb.svc.set('GET /api/auth/settings', { env: { packageName: 'another-ui' } });
    expect(await found()).toBeUndefined();
    hb.svc.set('GET /api/auth/settings', SETTINGS);
    hb.svc.set('GET /', { status: 200, body: Buffer.from('<title>Grafana</title>'), type: 'text/html' });
    expect(await found()).toBeUndefined();
  });

  it('asks its API at the origin, whatever page the tile opens', () => {
    expect(homebridge.apiBase!('http://192.0.2.40:8581/accessories#x')).toBe('http://192.0.2.40:8581');
    expect(homebridge.apiBase!('https://homebridge.example.lan/')).toBe('https://homebridge.example.lan');
  });

  it('tests the connection with a token, and gives the version', async () => {
    expect(await homebridge.test(context())).toEqual({ ok: true, version: '2.6.0' });
    expect(hb.svc.requests.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /api/auth/settings', 'POST /api/auth/login', 'GET /api/status/homebridge-version']);
    expect(JSON.parse(hb.svc.requests[1].body)).toEqual({ username: USER, password: PASSWORD });
    expect(hb.svc.requests[2].headers.authorization).toBe('Bearer token-1');
  });

  it('says why a sign-in was refused, in a few words', async () => {
    await expect(homebridge.test(context('wrong-one'))).rejects.toThrow(/^password refused$/);
    hb.svc.set('POST /api/auth/login', { status: 412, body: { message: '2FA Code Required' } });
    await expect(homebridge.test(context())).rejects.toThrow(/^it wants a 2FA code$/);
    hb.svc.set('POST /api/auth/login', { status: 429, body: { message: 'Too many failed attempts.' } });
    await expect(homebridge.test(context())).rejects.toThrow(/^too many sign-ins$/);
    expect(await homebridge.test(context(''))).toMatchObject({ ok: false });
  });

  it('never sends the password to an app that is not Homebridge', async () => {
    extra = await fakeService({ 'GET /api/auth/settings': { env: {} }, 'POST /api/auth/login': { access_token: 'x' } });
    await expect(homebridge.test(context(PASSWORD, extra.url))).rejects.toThrow("doesn't look like Homebridge");
    expect(extra.requests.some((r) => r.method === 'POST')).toBe(false);
  });

  it('uses the no-password token where its sign-in is turned off', async () => {
    extra = await fakeService({
      'GET /api/auth/settings': { ...SETTINGS, formAuth: false },
      'POST /api/auth/noauth': { status: 201, body: { access_token: 'open', token_type: 'Bearer' } },
      'GET /api/status/homebridge': { status: 'ok' },
    });
    expect((await run(context('', extra.url))).bridges).toEqual([{ name: 'Homebridge', plugin: null, state: 'up' }]);
    expect(extra.requests.find((r) => r.path === '/api/status/homebridge')?.headers.authorization).toBe('Bearer open');
    expect(extra.requests.some((r) => r.path === '/api/auth/login')).toBe(false);
  });

  it('fetches the bridges and the updates, and hands on no pairing codes, PINs or addresses', async () => {
    const d = await run(context());
    expect(d).toEqual({
      version: '2.6.0',
      ui: '5.31.0',
      node: '22.11.0',
      plugins: 3,
      bridges: [
        { name: 'Homebridge', plugin: null, state: 'up' },
        { name: 'Hue', plugin: 'homebridge-hue', state: 'up' },
        { name: 'Ring', plugin: '@made-up/homebridge-ring', state: 'down' },
        { name: 'Sonos', plugin: 'homebridge-zp', state: 'stopped' },
      ],
      updates: [
        { name: 'Homebridge', installed: '2.6.0', latest: '2.7.0' },
        { name: 'Homebridge Hue', installed: '0.13.0', latest: '0.14.0' },
        { name: 'Node.js', installed: '22.11.0', latest: '22.12.0' },
      ],
    });
    expect(JSON.stringify(d)).not.toMatch(/031-45|X-HM|0E:00|made\/up|token|password|homelabhome/);
    // reading, never changing: the only write is the sign-in
    expect(hb.svc.requests.filter((r) => r.method !== 'GET').map((r) => r.path)).toEqual(['/api/auth/login']);
  });

  it('shows Homebridge not running, starting, and a bridge starting', async () => {
    hb.svc.set('GET /api/status/homebridge', (req: FakeRequest) => (hb.live.has(String(req.headers.authorization).slice(7)) ? { status: 'down' } : { status: 401 }));
    hb.svc.set('GET /api/status/homebridge/child-bridges', (req: FakeRequest) => (hb.live.has(String(req.headers.authorization).slice(7)) ? [] : { status: 401 }));
    const ctx = context();
    expect((await run(ctx)).bridges).toEqual([{ name: 'Homebridge', plugin: null, state: 'down' }]);
    hb.svc.set('GET /api/status/homebridge', { status: 'pending' });
    hb.svc.set('GET /api/status/homebridge/child-bridges', [{ status: 'pending', name: 'Hue', plugin: 'homebridge-hue' }]);
    expect((await run(ctx)).bridges.map((b) => b.state)).toEqual(['starting', 'starting']);
  });

  it('keeps the tile when only the extras fail', async () => {
    for (const path of ['/api/status/homebridge/child-bridges', '/api/status/homebridge-version', '/api/plugins', '/api/status/nodejs']) hb.svc.set(`GET ${path}`, { status: 500 });
    expect(await run(context())).toEqual({ version: '', ui: '', node: '', plugins: null, bridges: [{ name: 'Homebridge', plugin: null, state: 'up' }], updates: [] });
  });

  it('does not connect to an app that answers its paths with something else', async () => {
    hb.svc.set('GET /api/status/homebridge', (req: FakeRequest) => (hb.live.has(String(req.headers.authorization).slice(7)) ? { app: 'x' } : { status: 401 }));
    await expect(run(context())).rejects.toThrow("doesn't look like Homebridge");
  });

  it('uses one token for every run, and asks for versions and plugins only now and then', async () => {
    const ctx = context();
    for (let i = 0; i < 4; i++) await run(ctx);
    expect(hb.signIns()).toBe(1);
    expect(hb.svc.count('/api/status/homebridge')).toBe(4);
    expect(hb.svc.count('/api/status/homebridge/child-bridges')).toBe(4);
    expect(hb.svc.count('/api/plugins')).toBe(1);
    expect(hb.svc.count('/api/status/homebridge-version')).toBe(1);
    expect(hb.svc.count('/api/status/nodejs')).toBe(1);
  });

  it('signs in again, once, when its token has run out', async () => {
    const ctx = context();
    await run(ctx);
    hb.live.clear();
    expect((await run(ctx)).bridges[0].state).toBe('up');
    expect(hb.signIns()).toBe(2);
    expect([...hb.live]).toEqual(['token-2']);
  });

  it('does not keep trying a refused password', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const ctx = context('wrong-one');
    for (let i = 0; i < 5; i++) await expect(run(ctx)).rejects.toThrow('password refused');
    expect(hb.signIns()).toBe(1);
    vi.setSystemTime(Date.now() + 301_000);
    await expect(run(ctx)).rejects.toThrow('password refused');
    expect(hb.signIns()).toBe(2);
  });

  it('does not sign in on every run when new tokens are refused too', async () => {
    const ctx = context();
    hb.svc.set('GET /api/status/homebridge', { status: 401 });
    for (let i = 0; i < 4; i++) await expect(run(ctx)).rejects.toThrow('key refused');
    expect(hb.signIns()).toBe(2);
  });

  it('tries again on the next run after no reply', async () => {
    const ctx = context();
    hb.svc.set('POST /api/auth/login', { status: 503 });
    await expect(run(ctx)).rejects.toThrow('answered 503');
    hb.live.add('token-x');
    hb.svc.set('POST /api/auth/login', { status: 201, body: { access_token: 'token-x' } });
    expect((await run(ctx)).bridges[0].state).toBe('up');
  });

  it('never signs out, which would end that user\'s sessions everywhere', async () => {
    const ctx = context();
    await run(ctx);
    await homebridge.close!(ctx);
    expect(hb.svc.requests.some((r) => r.path.startsWith('/api/auth/logout'))).toBe(false);
    // and the next run starts afresh
    await run(ctx);
    expect(hb.signIns()).toBe(2);
  });
});

describe('the Homebridge tile', () => {
  const up = { name: 'Homebridge', plugin: null, state: 'up' } as const;
  const d: HomebridgeData = { version: '2.6.0', ui: '5.31.0', node: '22.11.0', plugins: 12, bridges: [up, { name: 'Hue', plugin: 'homebridge-hue', state: 'up' }], updates: [] };

  it('says in words how it is, in orange only when something is down', () => {
    expect(homebridgeSummary(d)).toBe('running');
    expect(worthALook(d)).toBe(false);
    const down: HomebridgeData = { ...d, bridges: [up, { name: 'Ring', plugin: 'homebridge-ring', state: 'down' }] };
    expect(homebridgeSummary(down)).toBe('1 bridge down');
    expect(worthALook(down)).toBe(true);
    const off: HomebridgeData = { ...d, bridges: [{ ...up, state: 'down' }] };
    expect(homebridgeSummary(off)).toBe('not running');
    expect(worthALook(off)).toBe(true);
    const starting: HomebridgeData = { ...d, bridges: [{ ...up, state: 'starting' }] };
    expect(homebridgeSummary(starting)).toBe('starting');
    expect(worthALook(starting)).toBe(false);
    const stopped: HomebridgeData = { ...d, bridges: [up, { name: 'Sonos', plugin: 'homebridge-zp', state: 'stopped' }] };
    expect(worthALook(stopped)).toBe(false);
  });

  it('counts the updates in the header, as a phone tile has no foot, and names them in the foot', () => {
    const updates = [
      { name: 'Homebridge', installed: '2.6.0', latest: '2.7.0' },
      { name: 'Homebridge Hue', installed: '0.13.0', latest: '0.14.0' },
      { name: 'Homebridge Ring', installed: '13.0.0', latest: '13.1.0' },
      { name: 'Node.js', installed: '22.11.0', latest: '22.12.0' },
    ];
    expect(homebridgeSummary({ ...d, updates })).toBe('4 updates');
    expect(homebridgeSummary({ ...d, updates: updates.slice(0, 1) })).toBe('1 update');
    expect(updateWords(updates)).toBe('Homebridge, Node.js, 2 plugins');
    expect(updateWords(updates.slice(1, 2))).toBe('1 plugin');
  });

  it('puts problems first, and counts what does not fit', () => {
    const bridges = [up, { name: 'A', plugin: 'a', state: 'up' }, { name: 'B', plugin: 'b', state: 'stopped' }, { name: 'C', plugin: 'c', state: 'down' }, { name: 'D', plugin: 'd', state: 'starting' }] as HomebridgeData['bridges'];
    expect(inOrder(bridges).map((b) => b.name)).toEqual(['C', 'D', 'B', 'Homebridge', 'A']);
    expect(homebridgeView.more!({ ...d, bridges })).toBe('+2 more');
    // short beside that button
    expect(homebridgeSummary({ ...d, bridges })).toBe('1 down');
    expect(homebridgeView.more!(d)).toBeNull();
  });

  it('shortens a plugin to what tells it apart', () => {
    expect(shortPlugin('homebridge-hue')).toBe('hue');
    expect(shortPlugin('@made-up/homebridge-ring')).toBe('ring');
    expect(shortPlugin('homebridge-')).toBe('homebridge-');
    expect(boxDetail({ name: 'Living room', plugin: 'homebridge-hue', state: 'up' }, '2.6.0')).toBe('hue');
    expect(boxDetail({ name: 'Hue', plugin: 'homebridge-hue', state: 'up' }, '2.6.0')).toBe('');
    expect(boxDetail({ name: 'Nest Accfactory', plugin: 'homebridge-nest-accfactory', state: 'up' }, '2.6.0')).toBe('');
    expect(boxDetail({ name: 'Homebridge', plugin: null, state: 'up' }, '2.6.0')).toBe('main · 2.6.0');
  });
});
