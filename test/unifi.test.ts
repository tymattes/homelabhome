import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DeviceGroup, UnifiData, UnifiDevice } from '../src/shared/integrations/unifi';
import { createApp } from '../src/server/app';
import { readInternet, readNetwork, unifi } from '../src/server/integrations/unifi';
import { contextFor, LiveRunner, type RunCache } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { Store } from '../src/server/store';
import { busiest, buttonLabel, clientWords, footWords, problems, unifiSummary, unifiView } from '../src/client/integrations/unifi';
import { fakeService, type FakeAnswer, type FakeRequest, type FakeService } from './helpers/fake-service';

const KEY = 'made-up-key';
const API = '/proxy/network/integration/v1';
const site = (n: number, name: string) => ({ id: `site-${n}`, internalReference: n === 1 ? 'default' : `ref${n}`, name });
const device = (id: string, name: string, state = 'ONLINE', more = {}) => ({ id, name, model: 'U6 Lite', state, firmwareUpdatable: false, macAddress: '00:00:5e:00:53:01', ipAddress: '192.0.2.2', ...more });
const client = (n: number, type = 'WIRELESS', uplinkDeviceId = 'd1') => ({ id: `c${n}`, name: `Somebody's phone ${n}`, type, uplinkDeviceId, macAddress: '00:00:5e:00:53:02', ipAddress: '192.0.2.99' });
const HEALTH = { data: [{ subsystem: 'wan', status: 'ok', wan_ip: '198.51.100.7', isp_name: 'Made Up ISP' }, { subsystem: 'www', status: 'ok', uptime: 1_036_800, latency: 21 }] };

let svc: FakeService | undefined;
afterEach(async () => {
  await svc?.close();
  svc = undefined;
});

/** UniFi's own paging: `limit` lines from `offset`, with the total beside them. */
const paged = (rows: unknown[]) => (r: FakeRequest) => {
  const [offset, limit] = [Number(r.query.get('offset') ?? 0), Number(r.query.get('limit') ?? 25)];
  const data = rows.slice(offset, offset + limit);
  return { offset, limit, count: data.length, totalCount: rows.length, data };
};

async function console_({ sites = [site(1, 'Default')], devices = [device('d1', 'Hallway AP')], clients = [client(1)], more = {} }: { sites?: unknown[]; devices?: unknown[]; clients?: unknown[]; more?: Record<string, FakeAnswer> } = {}) {
  const routes: Record<string, FakeAnswer> = {
    [`GET ${API}/info`]: { applicationVersion: '9.1.120' },
    [`GET ${API}/sites`]: paged(sites),
    [`GET ${API}/sites/site-1/devices`]: paged(devices),
    [`GET ${API}/sites/site-1/clients`]: paged(clients),
    'GET /proxy/network/api/s/default/stat/health': HEALTH,
    ...more,
  };
  const guarded = Object.entries(routes).map(([route, answer]) => [route, (r: FakeRequest) => (r.headers['x-api-key'] === KEY ? (typeof answer === 'function' ? answer(r) : answer) : { status: 401, body: { error: { code: 401 } } })]);
  return (svc = await fakeService(Object.fromEntries(guarded), { https: true }));
}
const ctx = (url: string, fields: Record<string, string> = { apiKey: KEY }, cache?: RunCache) => contextFor(url, fields, unifi, cache);
const run = (url: string, cache?: RunCache) => unifi.fetch.run(ctx(url, undefined, cache)) as Promise<UnifiData>;

describe('the UniFi module', () => {
  it('knows a console with Network by the key it wants, and no other app of theirs', async () => {
    const page = (title: string, html = '') => unifi.detect.page!({ title, html });
    expect([page('UniFi OS'), page('Home', '<script>window.UNIFI_OS_MANIFEST = {}</script>'), page('Grafana')]).toEqual([true, true, false]);
    const { url, set, requests } = await console_();
    expect(await unifi.detect.ask!(ctx(url, {}))).toBe(true);
    expect(requests[0].headers['x-api-key']).toBeUndefined();
    // Without Network, UniFi OS answers the same path with its own page
    set(`GET ${API}/info`, { status: 200, body: Buffer.from('<title>UniFi OS</title>'), type: 'text/html' });
    expect(await unifi.detect.ask!(ctx(url, {}))).toBe(false);
    set(`GET ${API}/info`, { status: 404 });
    expect(await unifi.detect.ask!(ctx(url, {}))).toBe(false);
    set(`GET ${API}/info`, { status: 502 });
    await expect(unifi.detect.ask!(ctx(url, {}))).rejects.toThrow('answered 502');
  });

  it('connects at the root whatever the tile opens, with the key in its header, and only reads', async () => {
    const { url, requests } = await console_();
    expect(await unifi.test(ctx(`${url}/network/default/dashboard`))).toEqual({ ok: true, version: '9.1.120' });
    await run(url);
    expect(new Set(requests.map((r) => r.method))).toEqual(new Set(['GET']));
    expect(new Set(requests.map((r) => r.headers['x-api-key']))).toEqual(new Set([KEY]));
  });

  it('refuses a wrong key, no key, another app and plain HTTP', async () => {
    const { url, set } = await console_();
    await expect(unifi.test(ctx(url, { apiKey: 'wrong' }))).rejects.toThrow('key refused');
    expect(await unifi.test(ctx(url, {}))).toMatchObject({ ok: false });
    set(`GET ${API}/info`, { version: '1' });
    await expect(unifi.test(ctx(url))).rejects.toThrow("doesn't look like UniFi Network");
    await expect(unifi.test(ctx('http://192.0.2.1:8080'))).rejects.toThrow('needs an https:// address');
  });

  it('asks which site when there are several, and takes the one it is given', async () => {
    const { url } = await console_({ sites: [site(1, 'Home'), site(2, 'Cabin')], more: { [`GET ${API}/sites/site-2/devices`]: paged([device('x', 'Cabin AP')]), [`GET ${API}/sites/site-2/clients`]: paged([]) } });
    await expect(unifi.test(ctx(url))).rejects.toThrow('has several sites, so enter one: Home, Cabin');
    await expect(unifi.test(ctx(url, { apiKey: KEY, site: 'Boat' }))).rejects.toThrow('no site called "Boat", only Home, Cabin');
    expect(await unifi.test(ctx(url, { apiKey: KEY, site: 'cabin' }))).toMatchObject({ ok: true });
    expect(((await unifi.fetch.run(ctx(url, { apiKey: KEY, site: 'cabin' }))) as UnifiData).devices[0].name).toBe('Cabin AP');
  });

  it('reads every page of a long list', async () => {
    const clients = Array.from({ length: 450 }, (_, i) => client(i, i < 400 ? 'WIRELESS' : 'WIRED'));
    const { url, requests } = await console_({ clients });
    expect((await run(url)).clients).toEqual({ total: 450, wireless: 400, wired: 50, vpn: 0 });
    expect(requests.filter((r) => r.path.endsWith('/clients')).map((r) => r.query.get('offset'))).toEqual(['0', '200', '400']);
  });

  it('hands on counts, never who the clients are, or any address', async () => {
    const { url } = await console_();
    const data = await run(url);
    expect(data).toEqual({
      version: '9.1.120',
      devices: [{ name: 'Hallway AP', model: 'U6 Lite', group: 'online', state: 'online', clients: 1, update: false }],
      clients: { total: 1, wireless: 1, wired: 0, vpn: 0 },
      internet: { up: true, upSeconds: 1_036_800, ms: 21 },
    });
    for (const secret of ['Somebody', '192.0.2.', '198.51.100', '00:00:5e', 'ISP', KEY]) expect(JSON.stringify(data)).not.toContain(secret);
  });

  it('draws without the older API and the version, and not without the devices', async () => {
    const { url, set } = await console_({ more: { 'GET /proxy/network/api/s/default/stat/health': { status: 404 }, [`GET ${API}/info`]: { status: 500 } } });
    expect(await run(url)).toMatchObject({ version: '', internet: null, clients: { total: 1 } });
    set(`GET ${API}/sites/site-1/devices`, { status: 500 });
    await expect(run(url)).rejects.toThrow('answered 500');
  });

  it('keeps the site and the version, and looks for the site again after a failure', async () => {
    const { url, set, count } = await console_();
    const cache: RunCache = new Map();
    await run(url, cache);
    await run(url, cache);
    expect([count(`${API}/sites`), count(`${API}/info`)]).toEqual([1, 1]);
    set(`GET ${API}/sites/site-1/clients`, { status: 404 });
    await expect(run(url, cache)).rejects.toThrow('not found');
    set(`GET ${API}/sites/site-1/clients`, paged([]));
    await run(url, cache);
    expect(count(`${API}/sites`)).toBe(2);
  });
});

describe('reading UniFi', () => {
  it('puts problems first, says states in words, and counts clients by device', () => {
    const { devices } = readNetwork(
      [device('a', 'Attic AP'), device('b', 'Switch', 'GETTING_READY'), device('c', 'Garden AP', 'OFFLINE'), device('d', 'Shed AP', 'ISOLATED'), device('e', 'New', 'BRAND_NEW'), device('f', '', 'ONLINE', { firmwareUpdatable: true })],
      [client(1, 'WIRELESS', 'a'), client(2, 'WIRED', 'a'), { type: 'VPN' }],
    );
    expect(devices.map((d) => [d.name, d.group, d.state, d.clients, d.update])).toEqual([
      ['Garden AP', 'offline', 'offline', 0, false],
      ['Shed AP', 'trouble', 'isolated', 0, false],
      ['New', 'updating', 'brand new', 0, false],
      ['Switch', 'updating', 'getting ready', 0, false],
      ['Attic AP', 'online', 'online', 2, false],
      ['U6 Lite', 'online', 'online', 0, true],
    ]);
  });

  it('says how the internet is only when UniFi does', () => {
    const www = (status: string, more = {}) => [{ subsystem: 'www', status, uptime: 100, latency: 9, ...more }];
    expect(readInternet(www('ok'))).toEqual({ up: true, upSeconds: 100, ms: 9 });
    expect(readInternet(www('warning', { uptime: undefined, latency: 0 }))).toEqual({ up: true, upSeconds: null, ms: null });
    expect(readInternet(www('error'))).toEqual({ up: false, upSeconds: null, ms: null });
    expect(readInternet([...www('ok'), { subsystem: 'wan', status: 'error' }])?.up).toBe(false);
    for (const nothing of [undefined, [], www('unknown'), {} as never]) expect(readInternet(nothing)).toBeNull();
  });
});

describe('the UniFi view', () => {
  const some = (group: DeviceGroup, n: number): UnifiDevice[] => Array.from({ length: n }, (_, i) => ({ name: `${group}${i}`, model: 'U6 Lite', group, state: group, clients: i, update: false }));
  const d = (devices: UnifiDevice[], up: boolean | null = true): UnifiData => ({ version: '', devices, clients: { total: 46, wireless: 34, wired: 12, vpn: 0 }, internet: up === null ? null : { up, upSeconds: null, ms: null } });

  it('sums up, in orange for what wants a look', () => {
    const cases: [UnifiData, string, boolean][] = [
      [d(some('online', 3)), 'all online', false],
      [d([...some('updating', 1), ...some('online', 3)]), 'none offline', false],
      [d([]), 'no devices', false],
      [d(some('offline', 2)), '2 offline', true],
      [d(some('trouble', 1)), '1 wants a look', true],
      [d([...some('offline', 1), ...some('trouble', 1)]), '2 want a look', true],
      [d(some('online', 3), false), 'internet down', true],
    ];
    for (const [data, words, warn] of cases) expect([unifiSummary(data), unifiView.warn!(data)]).toEqual([words, warn]);
  });

  it('puts the internet over the devices, and counts what has no row', () => {
    const bad = d([...some('offline', 2), ...some('trouble', 1), ...some('online', 1)], false);
    expect(problems(bad).map((p) => p.name)).toEqual(['Internet', 'offline0', 'offline1', 'trouble0']);
    expect([buttonLabel(bad, 2), buttonLabel(bad, 1), buttonLabel(d(some('online', 1)), 2)]).toEqual(['+2 more', '+3 more', '1 device']);
  });

  it('says in the foot what lost its row', () => {
    const words = (x: UnifiData) => [footWords(x, false), footWords(x, true)];
    expect(words(d(some('online', 2)))).toEqual(['', 'internet up']);
    expect(words(d(some('offline', 1)))).toEqual(['internet up', '46 clients']);
    expect(words(d(some('offline', 2)))).toEqual(['46 clients', '46 clients']);
    expect(words(d(some('online', 2), false))).toEqual(['', '46 clients']);
    expect(words(d(some('online', 2), null))).toEqual(['', '']);
  });

  it('splits the clients, and finds the busiest device', () => {
    const x = d(some('online', 3));
    expect(clientWords(x)).toBe('34 wireless, 12 wired');
    expect(clientWords({ ...x, clients: { ...x.clients, vpn: 2 } })).toBe('34 wireless, 12 wired, 2 VPN');
    expect([busiest(x)?.name, busiest(d(some('online', 1)))]).toEqual(['online2', undefined]);
  });
});

describe('a field that is optional', () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  it('can be emptied again, while an empty secret keeps the saved one', async () => {
    const { url } = await console_({ sites: [site(1, 'Home')] });
    const dir = mkdtempSync(join(tmpdir(), 'homelabhome-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'services.yaml'), `sections:\n  - name: A\n    services:\n      - { name: Net, url: "${url}", integration: { type: unifi, apiKey: ${KEY}, site: Home } }\n`);
    const store = new Store(join(dir, 'services.yaml'));
    const app = createApp({ store, monitor: new StatusMonitor(), logos: new LogoResolver(join(dir, 'logos')), live: new LiveRunner([unifi]), modules: [unifi] });
    const put = (fields: Record<string, string>) =>
      app.request('/api/services/net', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Net', url, section: 'A', integration: { type: 'unifi', fields } }) });
    const saved = () => store.board.sections[0].services[0].integration?.fields;
    expect((await put({ apiKey: '' })).status).toBe(200);
    expect(saved()).toEqual({ apiKey: KEY, site: 'Home' });
    expect((await put({ apiKey: '', site: '' })).status).toBe(200);
    expect(saved()).toEqual({ apiKey: KEY });
  });
});
