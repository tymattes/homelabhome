import { afterEach, describe, expect, it } from 'vitest';
import type { KumaData, KumaMonitor, MonitorState } from '../src/shared/integrations/uptime-kuma';
import type { HomePage } from '../src/server/integrations/types';
import { readMetrics, readSample, uptimeKuma } from '../src/server/integrations/uptime-kuma';
import { contextFor } from '../src/server/live';
import { buttonLabel, kumaSummary, nameAmong, uptimeKumaView } from '../src/client/integrations/uptime-kuma';
import { fakeService, type FakeService } from './helpers/fake-service';

const KEY = 'uk1_made-up-key';
const HEAD = `# HELP process_cpu_user_seconds_total Total user CPU time spent in seconds.
process_cpu_user_seconds_total 12.5
# HELP monitor_response_time Monitor Response Time (ms)
# TYPE monitor_response_time gauge
# HELP monitor_status Monitor Status (1 = UP, 0= DOWN, 2= PENDING, 3= MAINTENANCE)
# TYPE monitor_status gauge
`;
const VERSION = 'app_version{version="2.0.2",major="2",minor="0",patch="2"} 1\n';

/** One monitor's two lines, as Kuma 2 writes them, or as Kuma 1 does without an id. */
function lines(id: number | null, name: string, status: number, ms = 20, more: { type?: string; url?: string } = {}) {
  const labels = `${id === null ? '' : `monitor_id="${id}",`}monitor_name="${name}",monitor_type="${more.type ?? 'http'}",monitor_url="${more.url ?? 'http://192.0.2.10'}",monitor_hostname="null",monitor_port="null"`;
  return `monitor_response_time{${labels}} ${ms}\nmonitor_status{${labels}} ${status}\n`;
}

let svc: FakeService | undefined;
afterEach(async () => {
  await svc?.close();
  svc = undefined;
});
const text = (body: string, type = 'text/plain; version=0.0.4') => ({ status: 200, body: Buffer.from(body), type });
async function kuma(metrics: string) {
  const good = `Basic ${Buffer.from(`:${KEY}`).toString('base64')}`;
  svc = await fakeService({
    'GET /api/entry-page': { type: 'entryPage', entryPage: 'dashboard' },
    'GET /metrics': (r: { headers: { authorization?: string } }) => (r.headers.authorization === good ? text(metrics) : { status: 401 }),
  });
  return svc;
}
const ctx = (url: string, apiKey = KEY) => contextFor(url, { apiKey }, uptimeKuma);

describe('reading Prometheus text', () => {
  it('reads quotes, backslashes, commas, braces and new lines inside a label', () => {
    const s = readSample(String.raw`monitor_status{monitor_name="a \"b\", {c} = \\n} 0",monitor_type="http"} 1`);
    expect(s).toEqual({ name: 'monitor_status', labels: { monitor_name: String.raw`a "b", {c} = \n} 0`, monitor_type: 'http' }, value: 1 });
    expect(readSample(String.raw`m{a="x\ny",b="ends in \\"} 2`)?.labels).toEqual({ a: 'x\ny', b: 'ends in \\' });
  });

  it('reads a line with no labels, a trailing comma or a timestamp, and nothing from the rest', () => {
    expect(readSample('up 1')).toEqual({ name: 'up', labels: {}, value: 1 });
    expect(readSample('m{a="1",} 3 1700000000000')).toEqual({ name: 'm', labels: { a: '1' }, value: 3 });
    for (const bad of ['', '# HELP m words', 'm{a="1"', 'm{a="open} 1', 'm']) expect(readSample(bad)).toBeNull();
  });
});

describe("reading Kuma's metrics", () => {
  it('puts problems first, then goes by name', () => {
    const d = readMetrics(HEAD + VERSION + lines(1, 'Router', 1, 2) + lines(2, 'Gitea', 1, 27) + lines(3, 'Wiki', 3) + lines(4, 'Door', 2) + lines(5, 'Photos', 0, -1));
    expect(d.version).toBe('2.0.2');
    expect(d.monitors.map((m) => [m.name, m.state, m.ms])).toEqual([
      ['Photos', 'down', null],
      ['Door', 'pending', 20],
      ['Wiki', 'maintenance', 20],
      ['Gitea', 'up', 27],
      ['Router', 'up', 2],
    ]);
  });

  it('keeps two monitors with one name apart, each with its own response time', () => {
    const v2 = readMetrics(HEAD + lines(1, 'DNS', 1, 5) + lines(2, 'DNS', 0, 9));
    expect(v2.monitors.map((m) => [m.state, m.ms])).toEqual([['down', 9], ['up', 5]]);
    // Kuma 1 has no id: what they watch tells them apart
    const v1 = readMetrics(HEAD + lines(null, 'DNS', 1, 5) + lines(null, 'DNS', 0, 9, { url: 'http://192.0.2.11' }));
    expect(v1.monitors.map((m) => [m.state, m.ms])).toEqual([['down', 9], ['up', 5]]);
  });

  it('leaves groups out, and says the kind of check in words', () => {
    const d = readMetrics(HEAD + lines(1, 'All of it', 0, -1, { type: 'group' }) + lines(2, 'A', 1, 1, { type: 'port' }) + lines(3, 'B', 1, 1, { type: 'brand-new' }));
    expect(d.monitors.map((m) => m.type)).toEqual(['TCP port', 'brand-new']);
  });

  it('never hands on an address', () => {
    const d = readMetrics(HEAD + lines(1, 'Heartbeat', 1, 5, { url: 'https://ping.example.com/a-secret' }));
    expect(JSON.stringify(d)).not.toContain('a-secret');
    expect(Object.keys(d.monitors[0]).sort()).toEqual(['ms', 'name', 'state', 'type']);
  });
});

describe('the Uptime Kuma module', () => {
  const page = (html: string, title = ''): HomePage => ({ title, html });

  it('knows Kuma by its page and what only it answers, status pages included', async () => {
    expect(uptimeKuma.detect.page!(page('<title>Uptime Kuma</title>', 'Uptime Kuma'))).toBe(true);
    expect(uptimeKuma.detect.page!(page('<title>Status</title><script id="preload-data" data-json="{}">', 'Status'))).toBe(true);
    expect(uptimeKuma.detect.page!(page('<title>Grafana</title>', 'Grafana'))).toBe(false);
    const { url, set, requests } = await kuma(HEAD);
    expect(await uptimeKuma.detect.ask!(contextFor(`${url}/status/home`, {}, uptimeKuma))).toBe(true);
    expect(requests[0].headers.authorization).toBeUndefined();
    set('GET /api/entry-page', { type: 'statusPageMatchedDomain', statusPageSlug: 'home' });
    expect(await uptimeKuma.detect.ask!(ctx(url))).toBe(true);
    set('GET /api/entry-page', { page: 1 });
    expect(await uptimeKuma.detect.ask!(ctx(url))).toBe(false);
  });

  it('connects with the key as the password, at the root whatever the tile opens', async () => {
    const { url, requests } = await kuma(HEAD + VERSION + lines(1, 'Gitea', 1));
    expect(await uptimeKuma.test(ctx(`${url}/dashboard`))).toEqual({ ok: true, version: '2.0.2' });
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual(['GET /metrics']);
    expect(Buffer.from(requests[0].headers.authorization!.slice(6), 'base64').toString()).toBe(`:${KEY}`);
  });

  it('connects to a Kuma with no monitors', async () => {
    const { url } = await kuma(HEAD + VERSION);
    expect(await uptimeKuma.test(ctx(url))).toEqual({ ok: true, version: '2.0.2' });
    expect(await uptimeKuma.fetch.run(ctx(url))).toEqual({ version: '2.0.2', monitors: [] });
  });

  it('refuses a wrong key, no key, and metrics or pages that are not Kuma', async () => {
    const { url, set } = await kuma(HEAD);
    await expect(uptimeKuma.test(ctx(url, 'wrong'))).rejects.toThrow('key refused');
    expect(await uptimeKuma.test(ctx(url, ''))).toMatchObject({ ok: false });
    for (const other of ['# HELP up Whether it is up\nup 1\n' + VERSION, '<!doctype html><title>Some app</title>', '']) {
      set('GET /metrics', text(other));
      await expect(uptimeKuma.test(ctx(url))).rejects.toThrow("doesn't look like Uptime Kuma");
    }
  });
});

describe('the Uptime Kuma view', () => {
  const some = (state: MonitorState, n: number): KumaMonitor[] => Array.from({ length: n }, (_, i) => ({ name: `${state}${i}`, type: 'HTTP', state, ms: 1 }));
  const d = (...monitors: KumaMonitor[][]): KumaData => ({ version: '', monitors: monitors.flat() });

  it('turns orange only for what is down', () => {
    const cases: [KumaData, string, boolean][] = [
      [d(), 'none active', false],
      [d(some('up', 3)), 'all up', false],
      [d(some('pending', 1), some('up', 3)), 'none down', false],
      [d(some('maintenance', 1)), 'none down', false],
      [d(some('down', 2), some('up', 3)), '2 down', true],
    ];
    for (const [data, words, warn] of cases) expect([kumaSummary(data), uptimeKumaView.warn!(data)]).toEqual([words, warn]);
  });

  it('counts the down it has no row for, and never claims a total', () => {
    expect([buttonLabel(d(some('up', 23)), 2), buttonLabel(d(some('up', 1)), 2)]).toEqual(['23 monitors', '1 monitor']);
    const bad = d(some('down', 2), some('up', 3));
    expect([buttonLabel(bad, 2), buttonLabel(bad, 1)]).toEqual(['5 monitors', '+1 more']);
  });

  it('adds the kind of check to a name that is used twice', () => {
    const [http, dns, other]: KumaMonitor[] = [
      { name: 'Pi-hole', type: 'HTTP', state: 'up', ms: 1 },
      { name: 'Pi-hole', type: 'DNS', state: 'down', ms: null },
      { name: 'Gitea', type: 'HTTP', state: 'up', ms: 1 },
    ];
    expect([http, other].map((m) => nameAmong(m, [http, dns, other]))).toEqual(['Pi-hole · HTTP', 'Gitea']);
  });
});
