import type { PiholeData } from '../../shared/integrations/pihole.js';
import { defaultApiBase } from './http.js';
import { defineModule, IntegrationError, type IntegrationContext } from './types.js';

// Pi-hole's v6 API, as each Pi-hole documents its own at /api/docs. v5's (/admin/api.php) is
// a different one and is not read.
//
// It has no key to send along: a password buys a session, and there are only a few of those
// (16 by default, shared with everyone signed in to its pages). So one session is kept
// between runs, renewed only when Pi-hole refuses it, and handed back at the end.

interface Auth {
  session?: { valid?: boolean; sid?: string | null };
}

const SESSION = 'session';
const ATTEMPT = 'sign-in';
/** After a refused sign-in, how long before the next: each one counts against Pi-hole's rate limit. */
const HOLD_OFF_SECONDS = 300;
const TOP = 5;

const notPihole = () => new IntegrationError("answered, but doesn't look like Pi-hole");

/** Signs in and returns the session id, which is empty on a Pi-hole that has no password. */
async function signIn(ctx: IntegrationContext): Promise<string> {
  let auth: Auth;
  try {
    auth = await ctx.json<Auth>('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: ctx.fields.password }),
    });
  } catch (e) {
    const status = e instanceof IntegrationError ? e.status : undefined;
    if (status === 401) throw new IntegrationError('password refused', false, status);
    // The web password with two-factor sign-in on also wants a code; an app password doesn't.
    if (status === 400) throw new IntegrationError('it wants a two-factor code: use an app password', false, status);
    if (status === 429) throw new IntegrationError('too many sign-ins, or no free session', false, status);
    throw e;
  }
  if (typeof auth?.session?.valid !== 'boolean') throw notPihole();
  if (!auth.session.valid) throw new IntegrationError('password refused', false, 401);
  return auth.session.sid ?? '';
}

/** The kept session, or a new one. A refusal is kept for a while too, so a wrong password isn't sent every few seconds. */
function session(ctx: IntegrationContext): Promise<string> {
  return ctx.every(SESSION, Infinity, async () => {
    const attempt = await ctx.every<{ sid: string } | { refused: string }>(ATTEMPT, HOLD_OFF_SECONDS, async () => {
      try {
        return { sid: await signIn(ctx) };
      } catch (e) {
        // No reply says nothing about the password, so that is tried again on the next run.
        if (e instanceof IntegrationError && e.status && !e.temporary) return { refused: e.message };
        throw e;
      }
    });
    if ('refused' in attempt) throw new IntegrationError(attempt.refused);
    ctx.forget(ATTEMPT);
    return attempt.sid;
  });
}

const as = (sid: string) => (sid ? { headers: { 'X-FTL-SID': sid } } : {});

/** Never throws: a session that can't be handed back runs out by itself. */
async function signOut(ctx: IntegrationContext, sid: string | undefined) {
  if (!sid) return;
  await ctx.bytes('/api/auth', { method: 'DELETE', ...as(sid), timeoutMs: 3000 }).catch(() => {});
}

async function versionOf(ctx: IntegrationContext, sid: string): Promise<string> {
  const { version } = await ctx.json<{ version?: { core?: { local?: { version?: string | null } } } }>('/api/info/version', as(sid));
  if (!version?.core) throw notPihole();
  return version.core.local?.version ?? '';
}

async function read(ctx: IntegrationContext, sid: string): Promise<PiholeData> {
  const a = as(sid);
  // Blocking and the counts are the tile; the rest are extras, so one of them failing never blanks it.
  const extra = <T,>(p: Promise<T>) => p.catch(() => null);
  const [blocking, summary, version, domains, clients] = await Promise.all([
    ctx.json<{ blocking?: PiholeData['blocking']; timer?: number | null }>('/api/dns/blocking', a),
    ctx.json<{ queries?: { total?: number; blocked?: number; percent_blocked?: number } }>('/api/stats/summary', a),
    extra(ctx.every('version', 3600, () => versionOf(ctx, sid))),
    extra(ctx.every('domains', 120, () => ctx.json<{ domains?: { domain: string; count: number }[] }>(`/api/stats/top_domains?blocked=true&count=${TOP}`, a))),
    extra(ctx.every('clients', 120, () => ctx.json<{ clients?: { ip: string; name?: string; count: number }[] }>(`/api/stats/top_clients?count=${TOP}`, a))),
  ]);
  return {
    version: version ?? '',
    blocking: blocking.blocking ?? 'unknown',
    timer: blocking.timer ?? null,
    queries: summary.queries?.total ?? 0,
    blocked: summary.queries?.blocked ?? 0,
    percent: summary.queries?.percent_blocked ?? 0,
    topBlocked: (domains?.domains ?? []).map((d) => ({ name: d.domain, count: d.count })),
    topClients: (clients?.clients ?? []).map((c) => ({ name: c.name || c.ip, count: c.count })),
  };
}

export const pihole = defineModule<PiholeData>({
  id: 'pihole',
  name: 'Pi-hole',
  logo: 'pi-hole',
  pitch: 'Connect it and the tile shows whether it is blocking, how many queries it answered and how many it blocked.',
  fields: [
    {
      id: 'password',
      label: 'App password',
      kind: 'secret',
      required: true,
      hint: 'In Pi-hole 6: Settings › Web interface / API, switch Basic to Expert, then Configure app password. There is only one: a new one replaces it.',
    },
  ],
  tile: { size: 'small' },

  // The tile opens …/admin; the API is beside it, at …/api.
  apiBase: (address) => defaultApiBase(address).replace(/\/admin(\/.*)?$/i, ''),

  detect: {
    page: (page) => /pi-?hole/i.test(page.title) || /pi-hole\.net/i.test(page.html),
    // What its sign-in page asks first, so it needs no password. New in v6.
    async ask(ctx) {
      const info = await ctx.json<{ dns?: unknown; https_port?: unknown } | null>('/api/info/login', { timeoutMs: 5000 });
      return typeof info?.dns === 'boolean' && typeof info.https_port === 'number';
    },
  },

  async test(ctx) {
    if (!ctx.fields.password) return { ok: false, error: 'Enter the app password first.' };
    const sid = await signIn(ctx);
    try {
      return { ok: true, version: await versionOf(ctx, sid) };
    } finally {
      await signOut(ctx, sid);
    }
  },

  fetch: {
    intervalSeconds: 15,
    async run(ctx) {
      const expired = (e: unknown) => e instanceof IntegrationError && e.status === 401;
      try {
        return await read(ctx, await session(ctx));
      } catch (e) {
        if (!expired(e)) throw e;
      }
      // It ran out, Pi-hole restarted, or its password changed: sign in again, once.
      ctx.forget(SESSION);
      const sid = await session(ctx);
      try {
        return await read(ctx, sid);
      } catch (e) {
        if (expired(e)) {
          // A new session refused at once: hold off, rather than use up another every run.
          await signOut(ctx, ctx.forget<string>(SESSION));
          await ctx.every(ATTEMPT, HOLD_OFF_SECONDS, async () => ({ refused: (e as Error).message }));
        }
        throw e;
      }
    },
  },

  close: (ctx) => signOut(ctx, ctx.forget<string>(SESSION)),
});
