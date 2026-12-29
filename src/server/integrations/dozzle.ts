import { HOURS, type DozzleContainer, type DozzleData } from '../../shared/integrations/dozzle.js';
import { defaultApiBase, request } from './http.js';
import { defineModule, IntegrationError, type IntegrationContext } from './types.js';

// Dozzle 11.3 or later. It has no documented API; these are the requests its own page makes:
//   - its page carries its settings as JSON: how it signs in and, once signed in, its version and machines;
//   - /api/events/stream (server-sent events) starts with every container;
//   - /api/hosts/…/logs/histogram counts a container's lines and errors by the hour. It came with 11.3.
//
// Only ever read, and never a log line: those can hold secrets, and the board has no login. The
// containers come with their labels, commands and mounts; only names and machines go on.
//
// Not signed out at the end: Dozzle keeps no list of sessions, so there is nothing to hand back.

interface Settings {
  authProvider?: string;
  /** Only when signed in, or when it has no sign-in. */
  version?: string;
  hosts?: { id: string; name: string; available?: boolean }[];
}

export interface Container {
  id: string;
  name: string;
  host: string;
  labels?: Record<string, string> | null;
}

interface Histogram {
  total?: number[];
  errors?: number[];
  scannedFrom?: string;
}

const SESSION = 'session';
const ATTEMPT = 'sign-in';
/** After a refused sign-in, how long before the next. */
const HOLD_OFF_SECONDS = 300;
/** Containers counted at once. Dozzle itself reads two logs at a time. */
const AT_ONCE = 4;
const HOUR = 3_600_000;
const TOO_OLD = 'needs version 11.3 or later';

const notDozzle = () => new IntegrationError("answered, but doesn't look like Dozzle");
const signedOut = () => new IntegrationError('signed out', false, 401);

/** Dozzle can live under a path (DOZZLE_BASE), so only its login page's own is dropped. */
const apiBase = (address: string) => defaultApiBase(address).replace(/\/login$/, '');

const as = (cookie: string): Record<string, string> => (cookie ? { Cookie: cookie } : {});

/** The settings its page carries. Signed out, that is the login page, which says only how it signs in. */
async function settings(ctx: IntegrationContext, cookie = '', timeoutMs?: number): Promise<Settings> {
  const { body } = await ctx.bytes('/', { headers: as(cookie), timeoutMs });
  const json = /<script[^>]*\bid="config__json"[^>]*>([\s\S]*?)<\/script>/.exec(Buffer.from(body).toString('utf8'))?.[1];
  let s: Settings | null = null;
  try {
    s = JSON.parse(json ?? 'null') as Settings | null;
  } catch {
    // not Dozzle's
  }
  if (typeof s?.authProvider !== 'string') throw notDozzle();
  return s;
}

/** The session cookie, or '' for a Dozzle with no sign-in. */
async function signIn(ctx: IntegrationContext): Promise<string> {
  // Asked first, so a password is only ever sent to Dozzle, and only when it wants one.
  const { authProvider } = await settings(ctx);
  if (authProvider === 'none') return '';
  if (authProvider !== 'simple') throw new IntegrationError("its sign-in isn't Dozzle's own", false, 401);
  let res: Response;
  try {
    res = await request(ctx.fetch, apiBase(ctx.address), '/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username: ctx.fields.username ?? '', password: ctx.fields.password ?? '' }).toString(),
    });
  } catch (e) {
    if (e instanceof IntegrationError && e.status === 401) throw new IntegrationError('password refused', false, 401);
    throw e;
  }
  await res.body?.cancel();
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (!cookie) throw notDozzle();
  return cookie;
}

/** The kept cookie, or a new one. A refusal is kept for a while too, so a wrong password isn't sent every run. */
function session(ctx: IntegrationContext): Promise<string> {
  return ctx.every(SESSION, Infinity, async () => {
    const attempt = await ctx.every<{ cookie: string } | { refused: string }>(ATTEMPT, HOLD_OFF_SECONDS, async () => {
      try {
        return { cookie: await signIn(ctx) };
      } catch (e) {
        // No reply says nothing about the password, so that is tried again on the next run.
        if (e instanceof IntegrationError && e.status && !e.temporary) return { refused: e.message };
        throw e;
      }
    });
    if ('refused' in attempt) throw new IntegrationError(attempt.refused);
    ctx.forget(ATTEMPT);
    return attempt.cookie;
  });
}

/** Every container: the first thing its event stream says. The stream never ends, so it is dropped after that. */
async function containers(ctx: IntegrationContext, cookie: string): Promise<Container[]> {
  const res = await request(ctx.fetch, apiBase(ctx.address), '/api/events/stream', { headers: { ...as(cookie), Accept: 'text/event-stream' } });
  const reader = res.body?.getReader();
  if (!reader) throw notDozzle();
  const decoder = new TextDecoder();
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      text += decoder.decode(value, { stream: !done });
      // An event ends with an empty line; what follows the last one may still be arriving.
      const events = text.split(/\r?\n\r?\n/);
      text = events.pop() ?? '';
      for (const event of events) {
        const lines = event.split(/\r?\n/);
        if (!lines.some((l) => /^event: ?containers-changed$/.test(l))) continue;
        const list = JSON.parse(lines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('\n')) as Container[] | null;
        return Array.isArray(list) ? list : [];
      }
      if (done) throw notDozzle();
    }
  } catch (e) {
    if (e instanceof IntegrationError) throw e;
    // The time ran out, or the connection was dropped, part way.
    throw new IntegrationError((e as Error).name === 'SyntaxError' ? "answered, but doesn't look like Dozzle" : 'no reply', true);
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** "ix-pihole-pihole-1" → "pihole": a name Docker Compose made up, without what it repeats. One somebody chose is kept. */
export function shortName(c: Pick<Container, 'name' | 'labels'>): string {
  const project = c.labels?.['com.docker.compose.project'];
  const service = c.labels?.['com.docker.compose.service'];
  if (!project || !service) return c.name;
  const made = [`${project}-${service}-`, `${project}_${service}_`].find((p) => c.name.startsWith(p) && /^\d+$/.test(c.name.slice(p.length)));
  if (!made) return c.name;
  const nth = c.name.slice(made.length);
  // TrueNAS puts "ix-" before the name of each of its apps.
  const app = project.replace(/^ix-/, '');
  return `${app === service ? service : `${app}-${service}`}${nth === '1' ? '' : `-${nth}`}`;
}

function tooOld(version: string): boolean {
  const [, major, minor] = /^v?(\d+)\.(\d+)/.exec(version) ?? [];
  // A build of someone's own has no number; its requests will tell.
  return major !== undefined && (Number(major) < 11 || (Number(major) === 11 && Number(minor) < 3));
}

/** `HOURS` numbers, whatever came. */
const hourly = (v: number[] | undefined): number[] => {
  const known = (Array.isArray(v) ? v : []).slice(-HOURS).map((n) => Number(n) || 0);
  return [...Array<number>(HOURS - known.length).fill(0), ...known];
};
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

type Counted = Omit<DozzleContainer, 'hours'> & { byError: number[]; byLine: number[] };

async function read(ctx: IntegrationContext, cookie: string): Promise<DozzleData> {
  const s = await settings(ctx, cookie);
  // Signed in, it always has its machines; without them this is the login page.
  if (!Array.isArray(s.hosts)) throw signedOut();
  if (tooOld(s.version ?? '')) throw new IntegrationError(TOO_OLD);

  const machines = new Map(s.hosts.map((h) => [h.id, { name: h.name || 'a machine', up: h.available !== false }]));
  const list = await containers(ctx, cookie);

  // Whole hours by the clock, so a bar never changes once its hour is over.
  const end = (Math.floor(Date.now() / HOUR) + 1) * HOUR;
  const range = `from=${new Date(end - HOURS * HOUR).toISOString()}&to=${new Date(end).toISOString()}&buckets=${HOURS}`;
  const counted: Counted[] = [];
  let unread = 0;
  let failure: unknown;
  const queue = [...list];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        try {
          const h = await ctx.json<Histogram | null>(`/api/hosts/${encodeURIComponent(c.host)}/containers/${encodeURIComponent(c.id)}/logs/histogram?${range}`, { headers: as(cookie) });
          const byError = hourly(h?.errors);
          const byLine = hourly(h?.total);
          counted.push({ name: shortName(c), host: machines.get(c.host)?.name ?? '', errors: sum(byError), lines: sum(byLine), partial: !!h?.scannedFrom, byError, byLine });
        } catch (e) {
          // One log that can't be counted (its container just went, say) never blanks the tile.
          unread++;
          failure = e;
        }
      }
    }),
  );
  if (list.length && !counted.length) throw failure;

  counted.sort((a, b) => b.errors - a.errors || b.lines - a.lines || a.name.localeCompare(b.name));
  const quiet = !counted.some((c) => c.errors);
  return {
    version: (s.version ?? '').replace(/^v/, ''),
    machines: [...machines.values()],
    containers: counted.map(({ byError, byLine, ...c }, i) => ({ ...c, hours: c.errors ? byError : quiet && i < 2 ? byLine : [] })),
    unread,
  };
}

export const dozzle = defineModule<DozzleData>({
  id: 'dozzle',
  name: 'Dozzle',
  logo: 'dozzle',
  pitch: 'Connect it and the tile shows which containers are logging errors, and when they started. Errors are only counted: no log line reaches the board.',
  fields: [
    {
      id: 'username',
      label: 'User name',
      kind: 'text',
      required: true,
      hint: "Best a user of its own in Dozzle's users.yml, with roles: none, which can read logs and nothing else. If your Dozzle has no sign-in, any name will do.",
    },
    { id: 'password', label: 'Password', kind: 'secret', required: false, hint: "That user's password. Leave it empty if your Dozzle has no sign-in." },
  ],
  tile: { size: 'small' },

  apiBase,

  detect: {
    page: (page) => /dozzle/i.test(page.title),
    ask: async (ctx) => !!(await settings(ctx, '', 5000)),
  },

  async test(ctx) {
    const cookie = await signIn(ctx);
    const s = await settings(ctx, cookie);
    if (!Array.isArray(s.hosts)) throw new IntegrationError('signed in, but was signed out again');
    if (tooOld(s.version ?? '')) throw new IntegrationError(TOO_OLD);
    return { ok: true, version: (s.version ?? '').replace(/^v/, '') };
  },

  fetch: {
    // The bars are an hour wide, so there is no hurry.
    intervalSeconds: 120,
    async run(ctx) {
      const expired = (e: unknown) => e instanceof IntegrationError && e.status === 401;
      try {
        return await read(ctx, await session(ctx));
      } catch (e) {
        if (!expired(e)) throw e;
      }
      // It ran out, or the password changed: sign in again, once.
      ctx.forget(SESSION);
      const cookie = await session(ctx);
      try {
        return await read(ctx, cookie);
      } catch (e) {
        if (expired(e)) {
          // A new session refused at once: hold off, rather than sign in on every run.
          ctx.forget(SESSION);
          await ctx.every(ATTEMPT, HOLD_OFF_SECONDS, async () => ({ refused: (e as Error).message }));
        }
        throw e;
      }
    },
  },
});
