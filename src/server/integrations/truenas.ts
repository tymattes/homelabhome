import type { Tone, TruenasAlert, TruenasData, TruenasPool } from '../../shared/integrations/truenas.js';
import { CONNECTION_LOST } from './socket.js';
import { defineModule, IntegrationError, type IntegrationContext, type JsonSocket } from './types.js';

// TrueNAS 24.10 and later, over its WebSocket API: the REST one is deprecated in 25.04 and gone
// in 27. From 25.04 that is JSON-RPC at /api/current; 24.10 has only the older messages at
// /websocket. The methods and their answers are the same, so only `Nas.call` knows the difference.
//
// Every method called here only reads. One connection is kept between runs: TrueNAS writes each
// sign-in to its audit log and allows an address 20 a minute. From 25.04 it revokes a key that
// arrives over plain HTTP, which `secure` prevents.

/** TrueNAS writes a date as { $date: ms }. */
type When = { $date?: number } | string | null | undefined;

interface Vdev {
  type?: string;
  status?: string | null;
  disk?: string | null;
  device?: string | null;
  stats?: { read_errors?: number; write_errors?: number; checksum_errors?: number } | null;
  unavail_disk?: { name?: string; model?: string; serial?: string } | null;
  children?: Vdev[];
}

/** The parts of a line of `pool.query` that are read. */
export interface NasPool {
  name: string;
  status: string;
  healthy: boolean;
  warning: boolean;
  status_code?: string | null;
  status_detail?: string | null;
  size?: number | null;
  free?: number | null;
  scan?: { function?: string | null; state?: string | null; end_time?: When; percentage?: number | null; errors?: number | null; total_secs_left?: number | null } | null;
  topology?: Record<string, Vdev[]> | null;
}

/** The parts of a line of `alert.list` that are read. */
export interface NasAlert {
  klass?: string;
  level?: string;
  dismissed?: boolean;
  formatted?: string | null;
  text?: string;
  datetime?: When;
  args?: unknown;
}

interface Dataset {
  id: string;
  used?: { parsed?: number | null };
  available?: { parsed?: number | null };
}

interface Reply {
  id?: unknown;
  msg?: string;
  result?: unknown;
  error?: { error?: number; reason?: string; message?: string; data?: { error?: number; reason?: string } | null };
}

const CONNECTION = 'connection';
const ATTEMPT = 'sign-in';
/** After a refused key, how long before it is sent again. */
const HOLD_OFF_SECONDS = 300;
/** Numbers TrueNAS gives its errors: EACCES, EBUSY (too many sign-ins) and its own "not authenticated". */
const NOT_ALLOWED = 13;
const BUSY = 16;
const NOT_SIGNED_IN = 207;

/** TrueNAS's levels that want a look. INFO and NOTICE don't. */
const TONES: Record<string, Tone> = { WARNING: 'warn', ERROR: 'warn', CRITICAL: 'bad', ALERT: 'bad', EMERGENCY: 'bad' };

/** What each method reads, for a key that may not. */
const READS: Record<string, string> = { 'alert.list': 'alerts', 'pool.query': 'pools', 'system.info': 'the version' };

const notTruenas = () => new IntegrationError("answered, but doesn't look like TrueNAS");

/** Which of the two APIs it has. Asked without the key, so the key is never sent to another app. */
async function apiOf(ctx: IntegrationContext): Promise<'json-rpc' | 'older'> {
  try {
    const versions = await ctx.json<unknown>('/api/versions', { timeoutMs: 5000 });
    if (Array.isArray(versions) && versions.some((v) => /^v\d\d\.\d/.test(String(v)))) return 'json-rpc';
  } catch (e) {
    // 24.10 sends any address it doesn't know to its own page.
    if (e instanceof IntegrationError && e.temporary) throw e;
  }
  const docs = await ctx.bytes('/api/docs/', { timeoutMs: 5000 }).catch((e: unknown) => {
    // Only an answer says something about the app; no reply, or a refused address, says it itself.
    throw e instanceof IntegrationError && (e.temporary || !e.status) ? e : notTruenas();
  });
  if (!/<title>\s*TrueNAS API/i.test(new TextDecoder().decode(docs.body))) throw notTruenas();
  return 'older';
}

/** A signed-in connection. */
class Nas {
  private last = 0;

  private constructor(
    private socket: JsonSocket,
    private api: 'json-rpc' | 'older',
  ) {}

  static async connect(ctx: IntegrationContext): Promise<Nas> {
    const api = await apiOf(ctx);
    const socket = await ctx.socket(api === 'json-rpc' ? '/api/current' : '/websocket');
    const nas = new Nas(socket, api);
    try {
      if (api === 'older') {
        const hello = await socket.ask<Reply>({ msg: 'connect', version: '1', support: ['1'] }, (m) => m.msg === 'connected' || m.msg === 'failed');
        if (hello.msg !== 'connected') throw notTruenas();
      }
      if ((await nas.call('auth.login_with_api_key', [ctx.fields.apiKey])) !== true) throw new IntegrationError('key refused', false, 401);
      return nas;
    } catch (e) {
      nas.close();
      throw e;
    }
  }

  get open() {
    return this.socket.open;
  }

  close() {
    this.socket.close();
  }

  async call<T>(method: string, params: unknown[] = []): Promise<T> {
    const id = String(++this.last);
    const message = this.api === 'json-rpc' ? { jsonrpc: '2.0', id, method, params } : { id, msg: 'method', method, params };
    const { error, result } = await this.socket.ask<Reply>(message, (m) => m.id === id && ('result' in m || 'error' in m));
    if (!error) return result as T;
    const code = error.data?.error ?? error.error;
    if (code === NOT_SIGNED_IN) throw new IntegrationError('signed out', true, 401);
    if (code === NOT_ALLOWED) throw new IntegrationError(`the key may not read ${READS[method] ?? method}`, false, 403);
    if (code === BUSY && method.startsWith('auth.')) throw new IntegrationError('too many sign-ins', true);
    // Its own words can repeat what was sent, so they are left out.
    throw new IntegrationError(`${method} failed`, true);
  }
}

/** The kept connection, or a new one. A refusal is kept for a while too, so a wrong key isn't sent every minute. */
function connection(ctx: IntegrationContext): Promise<Nas> {
  return ctx.every(CONNECTION, Infinity, async () => {
    const attempt = await ctx.every<{ nas: Nas } | { refused: string }>(ATTEMPT, HOLD_OFF_SECONDS, async () => {
      try {
        return { nas: await Nas.connect(ctx) };
      } catch (e) {
        if (e instanceof IntegrationError && e.status === 401 && !e.temporary) return { refused: e.message };
        throw e;
      }
    });
    if ('refused' in attempt) throw new IntegrationError(attempt.refused);
    ctx.forget(ATTEMPT);
    return attempt.nas;
  });
}

function drop(ctx: IntegrationContext) {
  ctx.forget<Nas>(CONNECTION)?.close();
  // It may be gone because TrueNAS restarted, or was updated.
  ctx.forget('info');
}

function msOf(when: When): number | null {
  const ms = typeof when === 'string' ? Date.parse(when) : when?.$date;
  return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The disks that aren't well, each in words. Spares are left out: they wait in a state of their own. */
export function sickDisks(topology: NasPool['topology']): string[] {
  const found: string[] = [];
  const look = (v: Vdev) => {
    v.children?.forEach(look);
    if (v.children?.length || (v.type && v.type !== 'DISK')) return;
    const s = v.stats;
    const errors = [
      s?.read_errors && plural(s.read_errors, 'read error'),
      s?.write_errors && plural(s.write_errors, 'write error'),
      s?.checksum_errors && plural(s.checksum_errors, 'checksum error'),
    ].filter(Boolean);
    const state = v.status && v.status !== 'ONLINE' ? v.status.toLowerCase() : '';
    if (!state && !errors.length) return;
    const gone = v.unavail_disk;
    const name = v.disk ?? v.device ?? gone?.name ?? ([gone?.model, gone?.serial].filter(Boolean).join(' ') || 'a disk');
    found.push([`${name}${state && ` ${state}`}`, ...errors].join(', '));
  };
  for (const [group, vdevs] of Object.entries(topology ?? {})) if (group !== 'spare') vdevs?.forEach(look);
  return found;
}

function scanOf(scan: NasPool['scan']): TruenasPool['scan'] {
  if (!scan?.function || !scan.state) return null;
  return {
    kind: scan.function === 'RESILVER' ? 'resilver' : 'scrub',
    state: scan.state === 'SCANNING' ? 'running' : scan.state === 'FINISHED' ? 'finished' : 'cancelled',
    percent: scan.percentage ?? 0,
    secondsLeft: scan.total_secs_left ?? null,
    errors: scan.errors ?? 0,
    endedAt: msOf(scan.end_time),
  };
}

export function readPool(p: NasPool, space?: Dataset): TruenasPool {
  const used = space?.used?.parsed;
  const free = space?.available?.parsed;
  const known = typeof used === 'number' && typeof free === 'number';
  // The same test TrueNAS makes: features not turned on yet are no problem.
  const unwell = !p.healthy || (p.warning && p.status_code !== 'FEAT_DISABLED');
  const disks = unwell ? sickDisks(p.topology) : [];
  const scan = scanOf(p.scan);
  const online = p.status === 'ONLINE';
  const mending = scan?.kind === 'resilver' && scan.state === 'running' ? `resilvering, ${Math.floor(scan.percent)}%` : '';
  return {
    name: p.name,
    free: known ? free : (p.free ?? null),
    size: known ? used + free : (p.size ?? null),
    disks,
    scan,
    ...(unwell
      ? { problem: { reason: online ? 'warning' : p.status.toLowerCase(), detail: mending || disks[0] || p.status_detail || '', tone: online ? ('warn' as const) : ('bad' as const) } }
      : {}),
  };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#34': '"', '#39': "'", '#x27': "'", nbsp: ' ' };

/** TrueNAS writes some alerts in HTML. The page shows only words. */
export function wordsOf(html: string): string {
  return html
    .replace(/<\/li>\s*<li[^>]*>/gi, '; ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#?\w+);/g, (all, name: string) => ENTITIES[name.toLowerCase()] ?? all)
    .replace(/\s+/g, ' ')
    .trim();
}

/** Those nobody has dismissed. One about a pool on the tile is told in that pool's own row. */
export function readAlerts(alerts: NasAlert[], pools: TruenasPool[]): TruenasAlert[] {
  return alerts
    .filter((a) => !a.dismissed)
    .map((a) => {
      const level = a.level ?? 'INFO';
      const tone = TONES[level];
      const args = (a.args && typeof a.args === 'object' ? a.args : {}) as { volume?: unknown; capacity?: unknown };
      const pool = pools.find((p) => p.name === args.volume);
      const full = !!tone && !!pool && !!a.klass?.startsWith('ZpoolCapacity');
      if (full && !pool.problem) {
        const percent = Number(args.capacity);
        pool.problem = { reason: percent ? `${percent}% full` : 'nearly full', detail: '', tone };
      }
      const told = !!pool?.problem && (full || a.klass?.startsWith('VolumeStatus'));
      return { text: wordsOf(a.formatted || a.text || a.klass || ''), level: level.toLowerCase(), at: msOf(a.datetime), ...(tone ? { tone } : {}), ...(told ? { pool: pool.name } : {}) };
    });
}

interface Info {
  version: string;
  upSince: number | null;
}

async function infoOf(nas: Nas): Promise<Info> {
  const info = await nas.call<{ version?: string; uptime_seconds?: number } | null>('system.info');
  if (typeof info?.version !== 'string') throw notTruenas();
  return {
    // "TrueNAS-SCALE-24.10.2" on some versions, "25.10.4" on others
    version: info.version.replace(/^TrueNAS-(SCALE-)?/i, ''),
    upSince: typeof info.uptime_seconds === 'number' ? Date.now() - Math.round(info.uptime_seconds * 1000) : null,
  };
}

const poolsOf = async (nas: Nas) => {
  const pools = await nas.call<NasPool[]>('pool.query');
  if (!Array.isArray(pools)) throw notTruenas();
  return pools;
};
const alertsOf = async (nas: Nas) => {
  const alerts = await nas.call<NasAlert[]>('alert.list');
  if (!Array.isArray(alerts)) throw notTruenas();
  return alerts;
};

async function read(ctx: IntegrationContext, nas: Nas): Promise<TruenasData> {
  const extra = <T,>(p: Promise<T>) => p.catch(() => null);
  const [found, alerts, info] = await Promise.all([poolsOf(nas), alertsOf(nas), extra(ctx.every('info', 3600, () => infoOf(nas)))]);
  // A pool's own size counts what its redundancy takes; its root dataset's doesn't.
  const space = await extra(
    ctx.every('space', 300, () =>
      nas.call<Dataset[]>('pool.dataset.query', [[['id', 'in', found.map((p) => p.name)]], { extra: { retrieve_children: false, properties: ['used', 'available'] } }]),
    ),
  );
  const pools = found.map((p) => readPool(p, Array.isArray(space) ? space.find((d) => d.id === p.name) : undefined));
  return { version: info?.version ?? '', upSince: info?.upSince ?? null, alerts: readAlerts(alerts, pools), pools };
}

export const truenas = defineModule<TruenasData>({
  id: 'truenas',
  name: 'TrueNAS',
  logo: 'truenas',
  pitch: 'Connect it and the tile shows how much room each pool has left, and names what is wrong: the pool, the disk or the alert.',
  fields: [
    {
      id: 'apiKey',
      label: 'API key',
      kind: 'secret',
      required: true,
      hint: 'In TrueNAS 25.04 or later: give a user the Read-Only Administrator privilege, then Credentials › Users › that user › View API Keys › Add. On 24.10 a key can do anything, unless it is made as docs/live-tiles.md says. It is only sent over HTTPS: if a proxy is in front, add the IP as the secondary address.',
    },
  ],
  tile: { size: 'small' },
  secure: true,

  // The tile opens …/ui/; the API is beside it.
  apiBase: (address) => new URL(address).origin,

  detect: {
    // Its page has an empty title until its script runs.
    page: (page) => /truenas/i.test(page.title) || /id="main-page-title"/i.test(page.html),
    ask: async (ctx) => !!(await apiOf(ctx)),
  },

  async test(ctx) {
    if (!ctx.fields.apiKey) return { ok: false, error: 'Enter the API key first.' };
    const nas = await Nas.connect(ctx);
    try {
      // What the tile can't do without, so a key that may not read it is refused now.
      const [info] = await Promise.all([infoOf(nas), poolsOf(nas), alertsOf(nas)]);
      return { ok: true, version: info.version };
    } finally {
      nas.close();
    }
  },

  fetch: {
    intervalSeconds: 60,
    async run(ctx) {
      let nas = await connection(ctx);
      if (!nas.open) {
        drop(ctx);
        nas = await connection(ctx);
      }
      try {
        return await read(ctx, nas);
      } catch (e) {
        const again = e instanceof IntegrationError && (e.message === CONNECTION_LOST || e.status === 401);
        // After any other silence the connection can't be trusted either: the next run makes a new one.
        if (again || (e instanceof IntegrationError && e.message === 'no reply')) drop(ctx);
        if (!again) throw e;
      }
      return read(ctx, await connection(ctx));
    },
  },

  close: async (ctx) => drop(ctx),
});
