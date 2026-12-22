import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TruenasData, TruenasPool } from '../src/shared/integrations/truenas';
import type { Board } from '../src/shared/types';
import { AppDetector } from '../src/server/detect';
import { secureBase } from '../src/server/integrations/http';
import { openSocket } from '../src/server/integrations/socket';
import { readAlerts, readPool, sickDisks, truenas, wordsOf, type NasAlert, type NasPool } from '../src/server/integrations/truenas';
import { contextFor, LiveRunner, type RunCache } from '../src/server/live';
import { bytes } from '../src/client/integrations/format';
import { buttonLabel, percentUsed, problems, scanWords, truenasSummary, truenasView } from '../src/client/integrations/truenas';
import { fakeService } from './helpers/fake-service';
import { fakeSocketService, type FakeSocket } from './helpers/fake-socket-service';

const KEY = '1-made-up-key';
const TIB = 1024 ** 4;
const DAY = 86_400_000;
const PAGE = '<html><head><title id="main-page-title"></title></head></html>';

const pool = (name: string, more: Partial<NasPool> = {}): NasPool => ({
  name,
  status: 'ONLINE',
  healthy: true,
  warning: false,
  status_code: null,
  status_detail: null,
  size: 40 * TIB,
  free: 25 * TIB,
  scan: { function: 'SCRUB', state: 'FINISHED', end_time: { $date: Date.now() - 6 * DAY }, percentage: 100, errors: 0, total_secs_left: null },
  topology: { data: [{ type: 'MIRROR', status: 'ONLINE', children: [{ type: 'DISK', status: 'ONLINE', disk: 'sda', stats: { read_errors: 0 } }] }] },
  ...more,
});
const alert = (more: Partial<NasAlert>): NasAlert => ({ klass: 'Other', level: 'WARNING', dismissed: false, formatted: 'Something', datetime: { $date: Date.now() - DAY }, args: null, ...more });

type Api = 'json-rpc' | 'older';
interface Options {
  /** Answers by method. A function may also misbehave with the socket, and then return SILENT. */
  methods?: Record<string, unknown>;
  pages?: Record<string, unknown>;
}
const SILENT = Symbol('silent');
const refuse = (errno: number) => ({ refuse: errno });

/** A TrueNAS of either age: it answers nothing until a good key has signed the connection in. */
async function fakeTruenas(api: Api, { methods = {}, pages }: Options = {}) {
  const calls: { method: string; params: unknown[] }[] = [];
  const signedIn = new WeakSet<FakeSocket>();
  const table: Record<string, unknown> = {
    'pool.query': [pool('tank'), pool('fast', { size: 2 * TIB, free: TIB })],
    'alert.list': [],
    'system.info': { version: api === 'older' ? 'TrueNAS-SCALE-24.10.2' : '25.10.4', uptime_seconds: 43 * 86_400 + 60 },
    'pool.dataset.query': [{ id: 'tank', used: { parsed: 10 * TIB }, available: { parsed: 18 * TIB } }],
    ...methods,
  };
  const answer = (method: string, params: unknown[], socket: FakeSocket): unknown => {
    calls.push({ method, params });
    if (method === 'auth.login_with_api_key' && !(method in table)) {
      if (params[0] === KEY) signedIn.add(socket);
      return params[0] === KEY;
    }
    if (method !== 'auth.login_with_api_key' && !signedIn.has(socket)) return refuse(207);
    const a = table[method];
    return typeof a === 'function' ? (a as (s: FakeSocket) => unknown)(socket) : a;
  };
  const refused = (a: unknown): number | undefined => (a as { refuse?: number } | null)?.refuse;
  const svc = await fakeSocketService(pages ?? (api === 'json-rpc' ? { '/': PAGE, '/api/versions': ['v25.04.0', 'v25.10.0'] } : { '/': PAGE, '/api/versions': PAGE, '/api/docs/': '<title>TrueNAS API Documentation</title>' }), {
    [api === 'json-rpc' ? '/api/current' : '/websocket']: (m: { id: string; msg?: string; method: string; params: unknown[]; jsonrpc?: string }, socket) => {
      if (api === 'older' && m.msg === 'connect') return socket.send({ msg: 'connected', session: 's' });
      if (api === 'json-rpc' ? m.jsonrpc !== '2.0' : m.msg !== 'method') return;
      const a = answer(m.method, m.params, socket);
      if (a === SILENT) return;
      const errno = refused(a);
      if (api === 'json-rpc') socket.send(errno ? { jsonrpc: '2.0', id: m.id, error: { code: -32001, message: 'Method call error', data: { error: errno, reason: 'made-up' } } } : { jsonrpc: '2.0', id: m.id, result: a });
      else socket.send(errno ? { id: m.id, msg: 'result', error: { error: errno, reason: 'made-up' } } : { id: m.id, msg: 'result', result: a });
    },
  });
  const count = (method: string) => calls.filter((c) => c.method === method).length;
  return { svc, table, calls, count, signIns: () => count('auth.login_with_api_key') };
}

let open: { close(): Promise<void> }[] = [];
let contexts: ReturnType<typeof contextFor>[] = [];
beforeEach(() => {
  open = [];
  contexts = [];
});
afterEach(async () => {
  vi.useRealTimers();
  for (const c of contexts) await truenas.close!(c);
  await Promise.all(open.map((o) => o.close()));
});
async function start(api: Api, options?: Options) {
  const nas = await fakeTruenas(api, options);
  open.push(nas.svc);
  return nas;
}
function context(url: string, apiKey = KEY, cache?: RunCache) {
  const ctx = contextFor(url, { apiKey }, truenas, cache);
  contexts.push(ctx);
  return ctx;
}
const run = (ctx: ReturnType<typeof context>) => truenas.fetch.run(ctx) as Promise<TruenasData>;
const until = (ok: () => boolean) => vi.waitFor(() => expect(ok()).toBe(true), { timeout: 4000 });

describe.each<Api>(['json-rpc', 'older'])('the TrueNAS module, over the %s API', (api) => {
  it('tests the key, gives the version and hangs up', async () => {
    const nas = await start(api);
    expect(await truenas.test(context(`${nas.svc.url}/ui/`))).toEqual({ ok: true, version: api === 'older' ? '24.10.2' : '25.10.4' });
    await until(() => nas.svc.open() === 0);
  });

  it('says when the key is refused, or missing', async () => {
    const nas = await start(api);
    await expect(truenas.test(context(nas.svc.url, 'wrong'))).rejects.toThrow('key refused');
    await until(() => nas.svc.open() === 0);
    expect(await truenas.test(context(nas.svc.url, ''))).toMatchObject({ ok: false });
  });

  it('says what a key may not read', async () => {
    const nas = await start(api, { methods: { 'pool.query': refuse(13) } });
    await expect(truenas.test(context(nas.svc.url))).rejects.toThrow('the key may not read pools');
  });

  it('reads the pools, with the room files have rather than the raw disks', async () => {
    const nas = await start(api);
    const d = await run(context(nas.svc.url));
    expect(d.pools.map((p) => [p.name, p.free! / TIB, p.size! / TIB])).toEqual([['tank', 18, 28], ['fast', 1, 2]]);
    expect(d.pools[0].scan).toMatchObject({ kind: 'scrub', state: 'finished', errors: 0 });
    expect(d.version).toBe(api === 'older' ? '24.10.2' : '25.10.4');
    expect((Date.now() - d.upSince!) / DAY).toBeCloseTo(43, 1);
  });

  it('only calls methods that read', async () => {
    const nas = await start(api);
    await run(context(nas.svc.url));
    expect(new Set(nas.calls.map((c) => c.method))).toEqual(new Set(['auth.login_with_api_key', 'pool.query', 'alert.list', 'system.info', 'pool.dataset.query']));
  });

  it('keeps one connection, and the slow parts, between runs', async () => {
    const nas = await start(api);
    const ctx = context(nas.svc.url);
    await run(ctx);
    await run(ctx);
    expect([nas.signIns(), nas.count('pool.query'), nas.count('system.info'), nas.count('pool.dataset.query')]).toEqual([1, 2, 1, 1]);
    expect(nas.svc.open()).toBe(1);
  });

  it('connects again, once, when the connection is dropped in the middle of a run', async () => {
    let drops = 1;
    const nas = await start(api, { methods: { 'alert.list': (s: FakeSocket) => (drops-- > 0 ? (s.cut(), SILENT) : []) } });
    expect((await run(context(nas.svc.url))).pools).toHaveLength(2);
    expect(nas.signIns()).toBe(2);
    // and it doesn't go on for ever
    const bad = await start(api, { methods: { 'alert.list': (s: FakeSocket) => (s.cut(), SILENT) } });
    await expect(run(context(bad.svc.url))).rejects.toThrow('connection lost');
    expect(bad.signIns()).toBe(2);
  });

  it('connects again when TrueNAS closed it between runs, or signed it out', async () => {
    let socket: FakeSocket | undefined;
    let out = false;
    const nas = await start(api, { methods: { 'alert.list': (s: FakeSocket) => ((socket = s), out ? ((out = false), refuse(207)) : []) } });
    const ctx = context(nas.svc.url);
    await run(ctx);
    socket!.cut();
    await until(() => nas.svc.open() === 0);
    await run(ctx);
    expect(nas.signIns()).toBe(2);
    out = true;
    await run(ctx);
    expect(nas.signIns()).toBe(3);
  });

  it('close hangs up', async () => {
    const nas = await start(api);
    const ctx = context(nas.svc.url);
    await run(ctx);
    expect(nas.svc.open()).toBe(1);
    await truenas.close!(ctx);
    await until(() => nas.svc.open() === 0);
  });
});

describe('the TrueNAS module', () => {
  it('is recognised without a key, on either API, and nothing else is', async () => {
    const found = async (url: string) => {
      const d = new AppDetector([truenas]);
      await d.look(url);
      return d.appAt(url);
    };
    for (const api of ['json-rpc', 'older'] as const) {
      const nas = await start(api);
      expect(await found(nas.svc.url)).toBe('truenas');
      expect(nas.calls).toEqual([]);
    }
    const other = await start('json-rpc', { pages: { '/': '<title>TrueNAS notes</title>', '/api/versions': PAGE, '/api/docs/': PAGE } });
    expect(await found(other.svc.url)).toBeUndefined();
  });

  it('is recognised at a plain HTTP address too, as that sends no key', async () => {
    const web = await fakeService({ 'GET /': { status: 200, body: Buffer.from(PAGE), type: 'text/html' }, 'GET /api/versions': ['v25.10.0'] });
    open.push(web);
    const d = new AppDetector([truenas]);
    await d.look(web.url);
    expect(d.appAt(web.url)).toBe('truenas');
  });

  it('never sends the key to another app', async () => {
    const other = await start('json-rpc', { pages: { '/': 'hello' } });
    await expect(truenas.test(context(other.svc.url))).rejects.toThrow("doesn't look like TrueNAS");
    expect(other.calls).toEqual([]);
  });

  it('refuses a plain HTTP address in words, and sends nothing there', async () => {
    const web = await fakeService({ 'GET /api/versions': ['v25.10.0'] });
    open.push(web);
    await expect(truenas.test(context(web.url))).rejects.toThrow('needs an https:// address');
    await expect(run(context(web.url))).rejects.toThrow('needs an https:// address');
    expect(web.requests).toEqual([]);
  });

  it('uses HTTPS on the same host for an http:// address with no port', () => {
    expect(secureBase('http://192.0.2.10')).toBe('https://192.0.2.10');
    expect(secureBase('http://192.0.2.10:80')).toBe('https://192.0.2.10');
    expect(secureBase('https://nas.example.lan:8443')).toBe('https://nas.example.lan:8443');
    expect(() => secureBase('http://192.0.2.10:81')).toThrow('needs an https:// address');
  });

  it('does not send a refused key again for five minutes', async () => {
    const nas = await start('json-rpc');
    const ctx = context(nas.svc.url, 'wrong');
    await expect(run(ctx)).rejects.toThrow('key refused');
    await expect(run(ctx)).rejects.toThrow('key refused');
    expect(nas.signIns()).toBe(1);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 301_000 });
    await expect(run(ctx)).rejects.toThrow('key refused');
    expect(nas.signIns()).toBe(2);
  });

  it('says so when there are too many sign-ins, and tries again next time', async () => {
    const nas = await start('json-rpc', { methods: { 'auth.login_with_api_key': refuse(16) } });
    const ctx = context(nas.svc.url);
    await expect(run(ctx)).rejects.toThrow('too many sign-ins');
    await expect(run(ctx)).rejects.toThrow('too many sign-ins');
    expect(nas.signIns()).toBe(2);
  });

  it('still draws when the extras fail', async () => {
    const nas = await start('json-rpc', { methods: { 'system.info': refuse(13), 'pool.dataset.query': refuse(13) } });
    const d = await run(context(nas.svc.url));
    expect(d).toMatchObject({ version: '', upSince: null });
    expect(d.pools[0]).toMatchObject({ free: 25 * TIB, size: 40 * TIB });
  });

  it('takes a slow reply, and calls silence "no reply" on a connection it then gives up', async () => {
    let wait = 60;
    const nas = await start('json-rpc');
    const socket = await openSocket(nas.svc.url, '/api/current');
    const ask = (method: string, ms: number) => socket.ask<{ id: string; result: unknown }>({ jsonrpc: '2.0', id: method, method, params: [KEY] }, (m) => m.id === method, ms);
    expect((await ask('auth.login_with_api_key', 2000)).result).toBe(true);
    nas.table.slow = (s: FakeSocket) => (setTimeout(() => s.send({ id: 'slow', result: 'late' }), wait), SILENT);
    expect((await ask('slow', 2000)).result).toBe('late');
    wait = 400;
    await expect(ask('slow', 50)).rejects.toMatchObject({ message: 'no reply', temporary: true });
    socket.close();
    await expect(ask('slow', 50)).rejects.toThrow('connection lost');
    expect(socket.open).toBe(false);
  });

  it('is hung up by the runner when it stops', async () => {
    const nas = await start('json-rpc');
    const runner = new LiveRunner([truenas]);
    const service = { id: 'nas', name: 'NAS', url: nas.svc.url, kind: 'tracked', integration: { type: 'truenas', fields: { apiKey: KEY } } };
    runner.sync({ name: 'Demo Homelab', sections: [{ name: 'Hosting', services: [service] }] } as unknown as Board);
    await until(() => !!runner.snapshot().nas);
    expect(runner.snapshot().nas).toMatchObject({ ok: true });
    expect(JSON.stringify(runner.snapshot())).not.toContain(KEY);
    await runner.stop();
    await until(() => nas.svc.open() === 0);
  });
});

describe('what is wrong', () => {
  const faulted = pool('tank', {
    status: 'DEGRADED',
    healthy: false,
    status_detail: 'One or more devices are faulted.',
    topology: {
      data: [{ type: 'MIRROR', status: 'DEGRADED', children: [{ type: 'DISK', status: 'ONLINE', disk: 'sda' }, { type: 'DISK', status: 'FAULTED', disk: 'sdd', stats: { read_errors: 14, write_errors: 0, checksum_errors: 1 } }] }],
      spare: [{ type: 'DISK', status: 'AVAIL', disk: 'sdz' }],
    },
  });

  it('names the disk and its errors, and leaves waiting spares out', () => {
    expect(sickDisks(faulted.topology)).toEqual(['sdd faulted, 14 read errors, 1 checksum error']);
    expect(sickDisks({ data: [{ type: 'DISK', status: 'UNAVAIL', disk: null, unavail_disk: { model: 'Made-up 8TB', serial: 'X1' } }] })).toEqual(['Made-up 8TB X1 unavail']);
    expect(readPool(faulted).problem).toEqual({ reason: 'degraded', detail: 'sdd faulted, 14 read errors, 1 checksum error', tone: 'bad' });
  });

  it('says how far a resilver is, and ignores features not turned on yet', () => {
    expect(readPool({ ...faulted, scan: { function: 'RESILVER', state: 'SCANNING', percentage: 62.7 } }).problem?.detail).toBe('resilvering, 62%');
    expect(readPool(pool('tank', { warning: true, status_code: 'FEAT_DISABLED' })).problem).toBeUndefined();
    expect(readPool(pool('tank', { warning: true, status_detail: 'An error was corrected.' })).problem).toEqual({ reason: 'warning', detail: 'An error was corrected.', tone: 'warn' });
  });

  it('folds an alert about a pool into its row, and leaves out dismissed ones', () => {
    const pools = [readPool(faulted), readPool(pool('backup'))];
    const alerts = readAlerts(
      [
        alert({ klass: 'VolumeStatus', level: 'CRITICAL', args: { volume: 'tank' }, formatted: 'Pool tank state is DEGRADED: x<br>The following devices are not healthy:<ul><li>Disk 1</li><li>Disk 2</li></ul>' }),
        alert({ klass: 'ZpoolCapacityWarning', args: { volume: 'backup', capacity: 91 }, formatted: 'Space usage for pool &quot;backup&quot; is 91%.' }),
        alert({ klass: 'ReplicationFailed', level: 'ERROR', formatted: 'Replication "nightly" failed' }),
        alert({ klass: 'HasUpdate', level: 'INFO', formatted: 'An update is available' }),
        alert({ level: 'CRITICAL', dismissed: true }),
      ],
      pools,
    );
    expect(alerts.map((a) => [a.level, a.tone, a.pool])).toEqual([['critical', 'bad', 'tank'], ['warning', 'warn', 'backup'], ['error', 'warn', undefined], ['info', undefined, undefined]]);
    expect(alerts[0].text).toBe('Pool tank state is DEGRADED: x The following devices are not healthy: Disk 1; Disk 2');
    const d: TruenasData = { version: '', upSince: null, pools, alerts };
    expect(problems(d).map((p) => [p.name, p.reason])).toEqual([['tank', 'degraded'], ['backup', '91% full'], ['Replication "nightly" failed', 'error']]);
    expect(truenasSummary(d)).toBe('3 want a look');
    expect(truenasView.warn!(d)).toBe(true);
    expect([buttonLabel(d, 3), buttonLabel(d, 2)]).toEqual(['Pools and alerts', '+1 more']);
  });

  it('keeps a pool alert of its own when the pool has no row: the boot pool', () => {
    const [a] = readAlerts([alert({ klass: 'ZpoolCapacityWarning', args: { volume: 'boot-pool', capacity: 85 } })], [readPool(pool('tank'))]);
    expect(a).toMatchObject({ tone: 'warn' });
    expect(a.pool).toBeUndefined();
  });

  it('turns markup into words', () => {
    expect(wordsOf('a &lt;b&gt; &amp; <script>x</script> it&#39;s')).toBe("a <b> & x it's");
  });
});

describe('the TrueNAS view', () => {
  const p = (name: string, free: number, size: number): TruenasPool => ({ name, free, size, disks: [], scan: null });
  const d = (n: number): TruenasData => ({ version: '', upSince: null, alerts: [], pools: Array.from({ length: n }, (_, i) => p(`p${i}`, 1, 2)) });

  it('sums up an ordinary day, and counts the pools it leaves out', () => {
    expect(truenasSummary(d(1))).toBe('all well');
    expect([buttonLabel(d(3), 3), buttonLabel(d(3), 2), buttonLabel(d(5), 3)]).toEqual(['Pools and alerts', 'All 3 pools', 'All 5 pools']);
    expect(percentUsed(p('tank', 1, 4))).toBe(75);
    expect(percentUsed({ ...p('tank', 1, 4), size: null })).toBeNull();
  });

  it('writes sizes and scrubs in words', () => {
    expect([bytes(18.4 * TIB), bytes(29 * TIB), bytes(512), bytes(250 * 1024 ** 3), bytes(0)]).toEqual(['18.4 TiB', '29 TiB', '512 B', '250 GiB', '0 B']);
    const now = 10 * DAY;
    const scan = { kind: 'scrub', state: 'finished', percent: 100, secondsLeft: null, errors: 0, endedAt: 4 * DAY } as const;
    expect(scanWords(null)).toBe('Never scrubbed');
    expect(scanWords(scan, now)).toBe('Scrubbed 6 days ago, no errors');
    expect(scanWords({ ...scan, errors: 1 }, now)).toBe('Scrubbed 6 days ago, 1 error');
    expect(scanWords({ ...scan, state: 'running', percent: 62.4, secondsLeft: 1500 }, now)).toBe('Scrubbing now, 62%, about 25m left');
    expect(scanWords({ ...scan, kind: 'resilver', state: 'cancelled' }, now)).toBe('Last resilver was cancelled');
  });
});
