import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DozzleContainer, DozzleData } from '../src/shared/integrations/dozzle';
import { AppDetector } from '../src/server/detect';
import { dozzle, shortName } from '../src/server/integrations/dozzle';
import { contextFor } from '../src/server/live';
import { dozzleSummary, dozzleView, lastSeen, tileRows, worthALook } from '../src/client/integrations/dozzle';
import { fakeService, type FakeRequest, type FakeService } from './helpers/fake-service';

const USER = 'homelabhome';
const PASSWORD = 'made-up-password';

const html = (config: unknown, title = 'Dozzle') => ({
  status: 200,
  type: 'text/html',
  body: Buffer.from(`<html><title>${title}</title><script type="application/json" id="config__json">\n ${JSON.stringify(config)}\n</script></html>`),
});
const HOSTS = [
  { id: 'h1', name: 'nas', type: 'local', available: true, endpoint: 'made-up-endpoint' },
  { id: 'h2', name: 'docker-pi', type: 'agent', available: true },
];
const compose = (project: string, service: string) => ({ 'com.docker.compose.project': project, 'com.docker.compose.service': service, 'made.up/secret': 'made-up-label' });
// As Dozzle lists them, command, labels and mounts included: none of those may reach the page.
const CONTAINERS = [
  { id: 'c1', name: 'ix-immich-immich-1', host: 'h1', state: 'running', command: 'serve --key made-up-key', labels: compose('ix-immich', 'immich'), mounts: ['/made/up/path'] },
  { id: 'c2', name: 'jellyfin', host: 'h1', state: 'running', labels: {} },
  { id: 'c3', name: 'mealie', host: 'h2', state: 'exited', labels: null },
];
const stream = (list: unknown) => ({ status: 200, type: 'text/event-stream', body: Buffer.from(`retry: 3000\n\nevent: server-version\ndata: "x"\n\nevent: containers-changed\ndata: ${JSON.stringify(list)}\n\n`) });
const at = (hours: Record<number, number>) => Array.from({ length: 24 }, (_, i) => hours[i] ?? 0);

/** A Dozzle with simple sign-in, that refuses requests without a live cookie, as the real one does. */
async function fakeDozzle() {
  const live = new Set<string>();
  const state = { version: 'v11.6.7', hosts: HOSTS, containers: CONTAINERS as unknown[] };
  let made = 0;
  const known = (req: FakeRequest) => live.has(String(req.headers.cookie ?? ''));
  const locked = (answer: () => unknown) => (req: FakeRequest) => (known(req) ? answer() : { status: 401 });
  const counts = (errors: number[], total: number[], more = {}) => locked(() => ({ start: '2026-01-01T00:00:00Z', width: 3600, total, errors, ...more }));
  const svc = await fakeService({
    'GET /': (req: FakeRequest) => html({ authProvider: 'simple', base: '', ...(known(req) && { version: state.version, hosts: state.hosts }) }),
    'GET /api/events/stream': locked(() => stream(state.containers)),
    'GET /api/hosts/h1/containers/c1/logs/histogram': counts(at({ 1: 2 }), at({ 1: 50, 5: 50 })),
    'GET /api/hosts/h1/containers/c2/logs/histogram': counts(at({ 2: 15, 14: 12 }), at({ 2: 600 }), { scannedFrom: '2026-01-01T02:00:00Z' }),
    'GET /api/hosts/h2/containers/c3/logs/histogram': counts(at({}), at({ 0: 9000 })),
  });
  // The real one answers with a cookie, which the shared fake can't set.
  const door = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      if (req.method === 'POST' && req.url === '/api/token') {
        signIns.push({ body, type: String(req.headers['content-type']) });
        const form = new URLSearchParams(body);
        if (door.status) return void res.writeHead(door.status).end();
        if (form.get('username') !== USER || form.get('password') !== PASSWORD) return void res.writeHead(401).end('Unauthorized');
        const cookie = `jwt=token-${++made}`;
        live.add(cookie);
        return void res.writeHead(200, { 'set-cookie': `${cookie}; Path=/; HttpOnly; SameSite=Lax` }).end('OK');
      }
      const back = await fetch(svc.url + req.url, { method: req.method, headers: { cookie: String(req.headers.cookie ?? '') } });
      res.writeHead(back.status, { 'content-type': back.headers.get('content-type') ?? '' }).end(Buffer.from(await back.arrayBuffer()));
    });
  }) as ReturnType<typeof createServer> & { status?: number };
  const signIns: { body: string; type: string }[] = [];
  await new Promise<void>((r) => door.listen(0, '127.0.0.1', r));
  return {
    svc,
    live,
    state,
    signIns,
    door,
    url: `http://127.0.0.1:${(door.address() as AddressInfo).port}`,
    async close() {
      door.closeAllConnections();
      await new Promise((r) => door.close(r));
      await svc.close();
    },
  };
}

let dz: Awaited<ReturnType<typeof fakeDozzle>>;
let extra: FakeService | undefined;
beforeEach(async () => {
  dz = await fakeDozzle();
});
afterEach(async () => {
  vi.useRealTimers();
  await dz.close();
  await extra?.close();
  extra = undefined;
});

const context = (password = PASSWORD, address = dz.url) => contextFor(address, { username: USER, password }, dozzle);
const run = (ctx: ReturnType<typeof context>) => dozzle.fetch.run(ctx) as Promise<DozzleData>;

describe('the Dozzle module', () => {
  it('is recognised by its page, without signing in, and nothing else is', async () => {
    const found = async () => {
      const d = new AppDetector([dozzle]);
      await d.look(dz.url);
      return d.appAt(dz.url);
    };
    expect(await found()).toBe('dozzle');
    expect(dz.signIns).toHaveLength(0);
    dz.svc.set('GET /', { status: 200, type: 'text/html', body: Buffer.from('<title>Dozzle</title>') });
    expect(await found()).toBeUndefined();
    dz.svc.set('GET /', html({ authProvider: 'simple' }, 'Grafana'));
    expect(await found()).toBeUndefined();
  });

  it('keeps a path it lives under, but not its login page', () => {
    expect(dozzle.apiBase!('http://192.0.2.10:8888/')).toBe('http://192.0.2.10:8888');
    expect(dozzle.apiBase!('http://192.0.2.10:8888/login?redirectUrl=%2F')).toBe('http://192.0.2.10:8888');
    expect(dozzle.apiBase!('https://nas.example.lan/dozzle/')).toBe('https://nas.example.lan/dozzle');
  });

  it('tests the connection by signing in, and gives the version', async () => {
    expect(await dozzle.test(context())).toEqual({ ok: true, version: '11.6.7' });
    expect(dz.signIns).toEqual([{ body: `username=${USER}&password=${PASSWORD}`, type: 'application/x-www-form-urlencoded' }]);
  });

  it('says why it could not connect', async () => {
    await expect(dozzle.test(context('wrong-one'))).rejects.toThrow(/^password refused$/);
    dz.state.version = 'v11.2.9';
    await expect(dozzle.test(context())).rejects.toThrow('needs version 11.3 or later');
    await expect(run(context())).rejects.toThrow('needs version 11.3 or later');
    dz.state.version = 'v12.0.0';
    expect(await dozzle.test(context())).toEqual({ ok: true, version: '12.0.0' });
    dz.svc.set('GET /', html({ authProvider: 'oidc' }));
    await expect(dozzle.test(context())).rejects.toThrow("sign-in isn't Dozzle's own");
  });

  it('never sends the password to another app, or to a Dozzle with no sign-in', async () => {
    dz.svc.set('GET /', { status: 200, type: 'text/html', body: Buffer.from('<title>Dozzle</title>') });
    await expect(dozzle.test(context())).rejects.toThrow("doesn't look like Dozzle");
    dz.svc.set('GET /', html({ authProvider: 'none', version: 'v11.6.7', hosts: HOSTS }));
    expect(await dozzle.test(context(''))).toEqual({ ok: true, version: '11.6.7' });
    expect(dz.signIns).toHaveLength(0);
  });

  it('counts errors and lines by the hour, the most errors first', async () => {
    const d = await run(context());
    expect(d).toEqual({
      version: '11.6.7',
      machines: [
        { name: 'nas', up: true },
        { name: 'docker-pi', up: true },
      ],
      containers: [
        { name: 'jellyfin', host: 'nas', errors: 27, lines: 600, partial: true, hours: at({ 2: 15, 14: 12 }) },
        { name: 'immich', host: 'nas', errors: 2, lines: 100, partial: false, hours: at({ 1: 2 }) },
        { name: 'mealie', host: 'docker-pi', errors: 0, lines: 9000, partial: false, hours: [] },
      ],
      unread: 0,
    });
    expect(JSON.stringify(d)).not.toMatch(/made-up|made\/up|token|homelabhome/);
  });

  it('asks for 24 whole hours, ending with the one going on', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-02T10:25:00Z') });
    await run(context());
    const { query } = dz.svc.requests.find((r) => r.path.endsWith('/logs/histogram'))!;
    expect(Object.fromEntries(query)).toEqual({ from: '2026-01-01T11:00:00.000Z', to: '2026-01-02T11:00:00.000Z', buckets: '24' });
  });

  it('only ever reads counts, never a log line', async () => {
    await run(context());
    expect(dz.svc.requests.every((r) => r.method === 'GET')).toBe(true);
    for (const r of dz.svc.requests) expect(r.path).toMatch(/^\/$|^\/api\/events\/stream$|\/logs\/histogram$/);
  });

  it('draws the busiest two when nothing has errors', async () => {
    for (const [h, c, n] of [['h1', 'c1', 5], ['h1', 'c2', 70], ['h2', 'c3', 9]] as const) dz.svc.set(`GET /api/hosts/${h}/containers/${c}/logs/histogram`, { total: at({ 3: n }), errors: at({}) });
    const d = await run(context());
    expect(d.containers.map((c) => [c.name, c.hours.length])).toEqual([['jellyfin', 24], ['mealie', 24], ['immich', 0]]);
    expect(d.containers[0].hours).toEqual(at({ 3: 70 }));
  });

  it('keeps the tile when one log cannot be counted, and says so when none can', async () => {
    dz.svc.set('GET /api/hosts/h1/containers/c1/logs/histogram', { status: 501 });
    const d = await run(context());
    expect(d.unread).toBe(1);
    expect(d.containers.map((c) => c.name)).toEqual(['jellyfin', 'mealie']);
    dz.svc.set('GET /api/hosts/h1/containers/c2/logs/histogram', { status: 500 });
    dz.svc.set('GET /api/hosts/h2/containers/c3/logs/histogram', { status: 500 });
    await expect(run(context())).rejects.toThrow('answered 50');
  });

  it('says which machine is out of reach, and copes with no containers', async () => {
    dz.state.hosts = [HOSTS[0], { ...HOSTS[1], available: false }];
    dz.state.containers = [];
    expect(await run(context())).toMatchObject({ machines: [{ up: true }, { name: 'docker-pi', up: false }], containers: [], unread: 0 });
  });

  it('reads the containers from a stream that arrives in pieces and never ends', async () => {
    const text = stream(CONTAINERS.slice(1, 2)).body.toString();
    let closed = false;
    const open = createServer((req, res) => {
      if (req.url === '/') return void res.writeHead(200).end(html({ authProvider: 'none', version: 'v11.6.7', hosts: HOSTS }).body);
      if (req.url !== '/api/events/stream') return void res.writeHead(200).end('{"total":[1],"errors":[1]}');
      res.on('close', () => (closed = true));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(text.slice(0, 90));
      setTimeout(() => res.write(text.slice(90)), 20);
    });
    await new Promise<void>((r) => open.listen(0, '127.0.0.1', r));
    const d = await run(context('', `http://127.0.0.1:${(open.address() as AddressInfo).port}`));
    expect(d.containers).toMatchObject([{ name: 'jellyfin', errors: 1, hours: at({ 23: 1 }) }]);
    await vi.waitFor(() => expect(closed).toBe(true));
    open.closeAllConnections();
    await new Promise((r) => open.close(r));
  });

  it('uses one session for every run, and signs in again, once, when it has run out', async () => {
    const ctx = context();
    for (let i = 0; i < 3; i++) await run(ctx);
    expect(dz.signIns).toHaveLength(1);
    dz.live.clear();
    expect((await run(ctx)).containers).toHaveLength(3);
    expect(dz.signIns).toHaveLength(2);
  });

  it('does not keep trying a refused password', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const ctx = context('wrong-one');
    for (let i = 0; i < 4; i++) await expect(run(ctx)).rejects.toThrow('password refused');
    expect(dz.signIns).toHaveLength(1);
    vi.setSystemTime(Date.now() + 301_000);
    await expect(run(ctx)).rejects.toThrow('password refused');
    expect(dz.signIns).toHaveLength(2);
  });

  it('does not sign in on every run when new sessions are refused too', async () => {
    const ctx = context();
    dz.svc.set('GET /', html({ authProvider: 'simple' }));
    for (let i = 0; i < 4; i++) await expect(run(ctx)).rejects.toThrow('signed out');
    expect(dz.signIns).toHaveLength(2);
  });

  it('tries again on the next run after a server error', async () => {
    const ctx = context();
    dz.door.status = 503;
    await expect(run(ctx)).rejects.toThrow('answered 503');
    dz.door.status = undefined;
    expect((await run(ctx)).containers).toHaveLength(3);
  });

  it('shortens the names Docker Compose makes up, and only those', () => {
    const named = (name: string, project: string, service: string) => shortName({ name, labels: compose(project, service) });
    expect(named('ix-pihole-pihole-1', 'ix-pihole', 'pihole')).toBe('pihole');
    expect(named('teslamate-database-1', 'teslamate', 'database')).toBe('teslamate-database');
    expect(named('web_app_2', 'web', 'app')).toBe('web-app-2');
    expect(named('my-own-name', 'web', 'app')).toBe('my-own-name');
    expect(shortName({ name: 'plain-1', labels: null })).toBe('plain-1');
  });
});

describe('the Dozzle tile', () => {
  const c = (name: string, errors: number, lines = 100): DozzleContainer => ({ name, host: 'nas', errors, lines, partial: false, hours: [] });
  const d: DozzleData = { version: '11.6.7', machines: [{ name: 'nas', up: true }], containers: [c('a', 40), c('b', 2), c('c', 1), c('d', 0)], unread: 0 };

  it('counts the errors, and is orange only for a machine out of reach', () => {
    expect(dozzleSummary(d)).toBe('43 errors · 24 h');
    expect(dozzleSummary({ ...d, containers: [c('a', 1)] })).toBe('1 error · 24 h');
    expect(dozzleSummary({ ...d, containers: [c('a', 0)] })).toBe('no errors · 24 h');
    expect(worthALook(d)).toBe(false);
    const gone = { ...d, machines: [{ name: 'nas', up: true }, { name: 'docker-pi', up: false }] };
    expect(worthALook(gone)).toBe(true);
    expect(dozzleSummary(gone)).toBe('docker-pi not answering');
    expect(dozzleSummary({ ...d, machines: [{ name: 'x', up: false }, { name: 'y', up: false }] })).toBe('2 machines not answering');
  });

  it('shows two with errors and counts the rest, or the busiest when there are none', () => {
    expect(tileRows(d).map((x) => x.name)).toEqual(['a', 'b']);
    expect(dozzleView.more!(d)).toBe('+1 more');
    const one = { ...d, containers: [c('a', 5), c('b', 0)] };
    expect(tileRows(one).map((x) => x.name)).toEqual(['a']);
    expect(dozzleView.more!(one)).toBeNull();
    const none = { ...d, containers: [c('a', 0), c('b', 0), c('e', 0)] };
    expect(tileRows(none).map((x) => x.name)).toEqual(['a', 'b']);
    expect(dozzleView.more!(none)).toBeNull();
  });

  it('says how long since the last error, in whole hours', () => {
    expect(lastSeen(at({ 1: 4, 23: 1 }))).toBe('this hour');
    expect(lastSeen(at({ 1: 4, 20: 1 }))).toBe('3h ago');
    expect(lastSeen(at({}))).toBe('');
  });
});
