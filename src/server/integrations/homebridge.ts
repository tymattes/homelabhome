import type { BridgeState, HomebridgeBridge, HomebridgeData, HomebridgeUpdate } from '../../shared/integrations/homebridge.js';
import { defineModule, IntegrationError, type IntegrationContext } from './types.js';

// Homebridge, through the API of its UI (homebridge-config-ui-x, 5.x), which documents itself at
// /swagger-json. A user name and password buy a token, good for the UI's session timeout (8 h by
// default). One is kept between runs and bought again when it is refused.
//
// Only ever read. Its API can restart Homebridge, update plugins and rewrite its config; none of that is
// asked. The child bridges' answer also carries each one's pairing PIN, setup code and MAC address:
// only the name, plugin and state go on.
//
// Not signed out at the end: with a token, signing out ends every session that user has, in every
// browser, and a token runs out by itself. Tokens cost Homebridge nothing to keep.

interface Settings {
  env?: { packageName?: string; homebridgeVersion?: string };
  /** False when the UI has its sign-in turned off. */
  formAuth?: boolean;
}

interface Package {
  name?: string;
  displayName?: string;
  installedVersion?: string;
  latestVersion?: string | null;
  updateAvailable?: boolean;
}

interface Child {
  status?: string;
  name?: string;
  plugin?: string;
  manuallyStopped?: boolean;
}

const UI = 'homebridge-config-ui-x';
const SESSION = 'session';
const ATTEMPT = 'sign-in';
/** After a refused sign-in, how long before the next. Homebridge locks a user out for 5 min after 10. */
const HOLD_OFF_SECONDS = 300;

const notHomebridge = () => new IntegrationError("answered, but doesn't look like Homebridge");

const isHomebridge = (s: Settings | null) => s?.env?.packageName === UI && typeof s.env.homebridgeVersion === 'string';

/** Asked without signing in: the UI's own name, and whether it wants a password at all. */
async function settings(ctx: IntegrationContext): Promise<Settings> {
  const s = await ctx.json<Settings | null>('/api/auth/settings');
  if (!s || !isHomebridge(s)) throw notHomebridge();
  return s;
}

async function signIn(ctx: IntegrationContext): Promise<string> {
  // Checked first, so a password is only ever sent to Homebridge.
  const open = (await settings(ctx)).formAuth === false;
  let answer: { access_token?: unknown };
  try {
    answer = await ctx.json(open ? '/api/auth/noauth' : '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: open ? '{}' : JSON.stringify({ username: ctx.fields.username, password: ctx.fields.password }),
    });
  } catch (e) {
    const status = e instanceof IntegrationError ? e.status : undefined;
    if (status === 401 || status === 403) throw new IntegrationError('password refused', false, status);
    if (status === 412) throw new IntegrationError('it wants a 2FA code', false, status);
    if (status === 429) throw new IntegrationError('too many sign-ins', false, status);
    throw e;
  }
  if (typeof answer?.access_token !== 'string' || !answer.access_token) throw notHomebridge();
  return answer.access_token;
}

/** The kept token, or a new one. A refusal is kept for a while too, so a wrong password isn't sent every run. */
function session(ctx: IntegrationContext): Promise<string> {
  return ctx.every(SESSION, Infinity, async () => {
    const attempt = await ctx.every<{ token: string } | { refused: string }>(ATTEMPT, HOLD_OFF_SECONDS, async () => {
      try {
        return { token: await signIn(ctx) };
      } catch (e) {
        // No reply says nothing about the password, so that is tried again on the next run.
        if (e instanceof IntegrationError && e.status && !e.temporary) return { refused: e.message };
        throw e;
      }
    });
    if ('refused' in attempt) throw new IntegrationError(attempt.refused);
    ctx.forget(ATTEMPT);
    return attempt.token;
  });
}

const as = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

function stateOf(status: string | undefined, stopped = false): BridgeState {
  if (status === 'ok') return 'up';
  if (status === 'pending') return 'starting';
  return stopped ? 'stopped' : 'down';
}

const update = (name: string, p: Package | null): HomebridgeUpdate[] =>
  p?.updateAvailable && p.latestVersion ? [{ name, installed: p.installedVersion ?? '', latest: p.latestVersion }] : [];

async function read(ctx: IntegrationContext, token: string): Promise<HomebridgeData> {
  const a = as(token);
  // Whether it runs is the tile; the rest are extras, so one of them failing never blanks it.
  const extra = <T,>(p: Promise<T>) => p.catch(() => null);
  const [main, children, homebridge, plugins, node] = await Promise.all([
    ctx.json<{ status?: string } | null>('/api/status/homebridge', a),
    extra(ctx.json<Child[] | null>('/api/status/homebridge/child-bridges', a)),
    // Versions and updates change slowly, and the UI asks npm and nodejs.org for them.
    extra(ctx.every('version', 1800, () => ctx.json<Package | null>('/api/status/homebridge-version', a))),
    extra(ctx.every('plugins', 1800, () => ctx.json<Package[] | null>('/api/plugins', a))),
    extra(ctx.every('node', 3600, () => ctx.json<{ currentVersion?: string; latestVersion?: string; updateAvailable?: boolean } | null>('/api/status/nodejs', a))),
  ]);
  if (typeof main?.status !== 'string') throw notHomebridge();

  const list = Array.isArray(plugins) ? plugins : null;
  const ui = list?.find((p) => p.name === UI) ?? null;
  const others = list?.filter((p) => p.name !== UI) ?? [];
  const bridges: HomebridgeBridge[] = [
    { name: 'Homebridge', plugin: null, state: stateOf(main.status) },
    ...(Array.isArray(children) ? children : []).map((c) => ({
      name: c.name || c.plugin || 'Child bridge',
      plugin: c.plugin ?? null,
      state: stateOf(c.status, c.manuallyStopped === true),
    })),
  ];
  return {
    version: homebridge?.installedVersion ?? '',
    ui: ui?.installedVersion ?? '',
    node: node?.currentVersion?.replace(/^v/, '') ?? '',
    plugins: list ? others.length : null,
    bridges,
    updates: [
      ...update('Homebridge', homebridge),
      ...update('Homebridge UI', ui),
      ...others.flatMap((p) => update(p.displayName || p.name || 'a plugin', p)),
      ...(node?.updateAvailable && node.latestVersion ? [{ name: 'Node.js', installed: node.currentVersion?.replace(/^v/, '') ?? '', latest: node.latestVersion.replace(/^v/, '') }] : []),
    ],
  };
}

export const homebridge = defineModule<HomebridgeData>({
  id: 'homebridge',
  name: 'Homebridge',
  logo: 'homebridge',
  pitch: 'Connect it and the tile shows whether Homebridge and each child bridge are running, and which updates are waiting. It never restarts or updates anything.',
  fields: [
    {
      id: 'username',
      label: 'User name',
      kind: 'text',
      required: true,
      hint: 'Best a user of its own: in Homebridge, User Accounts, then Add User, with Administrator off. That is enough to read all of this. A user with 2FA on can\'t be used.',
    },
    { id: 'password', label: 'Password', kind: 'secret', required: true, hint: "That user's password." },
  ],
  tile: { size: 'small' },

  // The UI and its API share the address; nothing lives under a path of its own.
  apiBase: (address) => new URL(address).origin,

  detect: {
    page: (page) => /homebridge/i.test(page.title),
    // The page it shows before signing in asks this first, so it needs no password.
    ask: async (ctx) => isHomebridge(await ctx.json<Settings | null>('/api/auth/settings', { timeoutMs: 5000 })),
  },

  async test(ctx) {
    if (!ctx.fields.username || !ctx.fields.password) return { ok: false, error: 'Enter the user name and password first.' };
    const token = await signIn(ctx);
    const v = await ctx.json<Package | null>('/api/status/homebridge-version', as(token));
    if (typeof v?.installedVersion !== 'string') throw notHomebridge();
    return { ok: true, version: v.installedVersion };
  },

  fetch: {
    intervalSeconds: 30,
    async run(ctx) {
      const expired = (e: unknown) => e instanceof IntegrationError && e.status === 401;
      try {
        return await read(ctx, await session(ctx));
      } catch (e) {
        if (!expired(e)) throw e;
      }
      // It ran out, Homebridge restarted with a new secret, or the password changed: sign in again, once.
      ctx.forget(SESSION);
      const token = await session(ctx);
      try {
        return await read(ctx, token);
      } catch (e) {
        if (expired(e)) {
          // A new token refused at once: hold off, rather than sign in on every run.
          ctx.forget(SESSION);
          await ctx.every(ATTEMPT, HOLD_OFF_SECONDS, async () => ({ refused: (e as Error).message }));
        }
        throw e;
      }
    },
  },

  // Nothing to hand back: see the top of this file.
  async close(ctx) {
    ctx.forget(SESSION);
  },
});
