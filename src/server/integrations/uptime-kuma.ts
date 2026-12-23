import type { KumaData, KumaMonitor, MonitorState } from '../../shared/integrations/uptime-kuma.js';
import { defineModule, IntegrationError, type IntegrationContext } from './types.js';

// Uptime Kuma 1.21 and later, over /metrics: the one thing an API key opens. It is Prometheus
// text, with a line for each monitor's status and another for its response time. Paused monitors
// are left out of it, and it doesn't say why one is down or since when.

/** One line of Prometheus text. */
export interface Sample {
  name: string;
  labels: Record<string, string>;
  value: number;
}

const LABEL = /\s*([a-zA-Z_]\w*)\s*=\s*"((?:[^"\\]|\\.)*)"\s*,?/y;
const NAME = /^[a-zA-Z_:][\w:]*/;

const unescape = (s: string) => s.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c));

/** One line, or null for a comment or anything else that isn't a sample. */
export function readSample(line: string): Sample | null {
  const name = NAME.exec(line)?.[0];
  if (!name) return null;
  const labels: Record<string, string> = {};
  let at = name.length;
  if (line[at] === '{') {
    LABEL.lastIndex = ++at;
    // A label's value may hold a brace or a comma, so the end is wherever the labels stop.
    for (let m = LABEL.exec(line); m; m = LABEL.exec(line)) {
      labels[m[1]] = unescape(m[2]);
      at = LABEL.lastIndex;
    }
    while (line[at] === ' ') at++;
    if (line[at++] !== '}') return null;
  }
  // A timestamp may follow the value.
  const value = line.slice(at).trim().split(/\s+/)[0];
  return value ? { name, labels, value: Number(value) } : null;
}

const STATES: Record<number, MonitorState> = { 0: 'down', 1: 'up', 2: 'pending', 3: 'maintenance' };
const ORDER: MonitorState[] = ['down', 'pending', 'maintenance', 'up'];

/** Kuma's names for its kinds of check, where they aren't already words. */
const TYPES: Record<string, string> = {
  http: 'HTTP',
  keyword: 'HTTP keyword',
  'json-query': 'JSON query',
  'real-browser': 'browser',
  'grpc-keyword': 'gRPC',
  port: 'TCP port',
  dns: 'DNS',
  mqtt: 'MQTT',
  smtp: 'SMTP',
  snmp: 'SNMP',
  docker: 'Docker',
  mysql: 'MySQL',
  postgres: 'PostgreSQL',
  sqlserver: 'SQL Server',
  mongodb: 'MongoDB',
  redis: 'Redis',
  radius: 'RADIUS',
  rabbitmq: 'RabbitMQ',
  'kafka-producer': 'Kafka',
  'tailscale-ping': 'Tailscale ping',
  gamedig: 'game server',
  steam: 'Steam server',
};

/**
 * Which monitor a line is about. Kuma 2 numbers them. Kuma 1 doesn't, so there it is everything the
 * line says: two monitors may share a name, and are told apart by what they watch.
 */
const monitorOf = (l: Record<string, string>) =>
  l.monitor_id ?? JSON.stringify([l.monitor_name, l.monitor_type, l.monitor_url, l.monitor_hostname, l.monitor_port]);

/** What the metrics say, or an error when they aren't Uptime Kuma's. */
export function readMetrics(text: string): KumaData {
  let version: string | undefined;
  // It describes its metrics even with no monitors to report.
  let described = false;
  const found = new Map<string, KumaMonitor>();
  const times = new Map<string, number>();
  for (const line of text.split('\n')) {
    if (line.startsWith('# HELP monitor_status Monitor Status')) described = true;
    if (!line.startsWith('monitor_') && !line.startsWith('app_version')) continue;
    const s = readSample(line);
    if (!s) continue;
    if (s.name === 'app_version') version = s.labels.version;
    if (s.name === 'monitor_response_time') times.set(monitorOf(s.labels), s.value);
    if (s.name !== 'monitor_status') continue;
    const state = STATES[s.value];
    const type = s.labels.monitor_type ?? '';
    // A group is down when something in it is, so it would be counted twice.
    if (!state || type === 'group') continue;
    found.set(monitorOf(s.labels), { name: s.labels.monitor_name ?? '', type: TYPES[type] ?? type, state, ms: null });
  }
  if (!described) throw notKuma();
  for (const [id, m] of found) {
    const ms = times.get(id);
    // Kuma writes -1 for none.
    if (ms !== undefined && ms >= 0) m.ms = Math.round(ms);
  }
  const monitors = [...found.values()].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.name.localeCompare(b.name));
  return { version: version ?? '', monitors };
}

const notKuma = () => new IntegrationError("answered, but doesn't look like Uptime Kuma");

async function read(ctx: IntegrationContext): Promise<KumaData> {
  // The key is the password; there is no user name.
  const { body } = await ctx.bytes('/metrics', { headers: { Authorization: `Basic ${Buffer.from(`:${ctx.fields.apiKey}`).toString('base64')}` } });
  return readMetrics(new TextDecoder().decode(body));
}

export const uptimeKuma = defineModule<KumaData>({
  id: 'uptime-kuma',
  name: 'Uptime Kuma',
  logo: 'uptime-kuma',
  pitch: 'Connect it and the tile names the monitors that are down, and counts those that are up, pending or in maintenance.',
  fields: [
    {
      id: 'apiKey',
      label: 'API key',
      kind: 'secret',
      required: true,
      hint: 'In Uptime Kuma: Settings › API Keys › Add API Key. It can only read the metrics. Once there is a key, they no longer open with your user name and password.',
    },
  ],
  tile: { size: 'small' },

  // The tile may open …/dashboard or a status page; the metrics are at the root.
  apiBase: (address) => new URL(address).origin,

  detect: {
    // Its home page can be a status page, which has a title of its own.
    page: (page) => /uptime kuma/i.test(page.html) || /id="preload-data"/.test(page.html),
    ask: async (ctx) => {
      const entry = await ctx.json<{ type?: unknown } | null>('/api/entry-page', { timeoutMs: 5000 });
      return entry?.type === 'entryPage' || entry?.type === 'statusPageMatchedDomain';
    },
  },

  async test(ctx) {
    if (!ctx.fields.apiKey) return { ok: false, error: 'Enter the API key first.' };
    return { ok: true, version: (await read(ctx)).version };
  },

  // Kuma allows 60 requests a minute with a key, from everyone together.
  fetch: { intervalSeconds: 30, run: read },
});
