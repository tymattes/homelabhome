import type { PortainerContainer, PortainerData, PortainerEnvironment } from '../../shared/integrations/portainer.js';
import { defineModule, IntegrationError, type IntegrationContext } from './types.js';

// Portainer 2.x: its own API lists the environments, and passes Docker's API through for each
// (/api/endpoints/<id>/docker/…). Only GETs are sent. Docker's answers hold labels and
// environment variables, so everything returned from here is picked out by name.

interface Endpoint {
  Id: number;
  Name: string;
  Type: number;
}

/** The parts of a line of `GET /containers/json` that are read. */
export interface DockerContainer {
  Id: string;
  Names?: string[];
  Labels?: Record<string, string> | null;
  /** Unix seconds. */
  Created?: number;
  State?: string;
  /** "Up 2 hours (healthy)", "Exited (137) 3 days ago" */
  Status?: string;
}

interface DockerDetail {
  RestartCount?: number;
  State?: { OOMKilled?: boolean };
}

/** Docker directly, through an agent, and through an edge agent. The others are Azure and Kubernetes. */
const DOCKER_TYPES = [1, 2, 4];
/** The role of Portainer's administrators, who see every environment. */
const ADMIN = 1;
/** 0, and stopped by the signal `docker stop` sends, which many apps don't turn into a 0. */
const STOPPED_ON_PURPOSE = [0, 143];
/** A container running for no longer than this may be between two crashes. */
const JUST_STARTED = 60;
/** This many restarts by Docker itself make it a loop, not one crash it got over. */
const LOOP = 2;
/** How many containers one run asks about one by one. */
const DETAILS = 12;

const UNIT: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 };

/** Docker's own words for a length of time, as seconds: "About an hour" → 3600. Null when there are none. */
export function secondsIn(status: string): number | null {
  if (/less than a second/i.test(status)) return 0;
  const m = /(\d+|about an?) (second|minute|hour|day|week|month|year)s?/i.exec(status);
  return m ? (Number(m[1]) || 1) * UNIT[m[2].toLowerCase()] : null;
}

/** The same rounding Docker does, so two of its times can be compared. */
function rounded(seconds: number): number {
  const hours = Math.floor(seconds / 3600 + 0.5);
  if (seconds < 60) return Math.floor(seconds);
  if (seconds < 3600) return Math.floor(seconds / 60) * 60;
  if (hours < 48) return hours * 3600;
  for (const [unit, below] of [['day', 24 * 14], ['week', 24 * 60], ['month', 24 * 730]] as const) {
    if (hours < below) return Math.floor((hours * 3600) / UNIT[unit]) * UNIT[unit];
  }
  return Math.floor(seconds / UNIT.year) * UNIT.year;
}

/** "media-sonarr-1" in the stack "media" → "sonarr". A second copy keeps its number. */
export function shortName(name: string, stack: string): string {
  if (!stack || !(name.startsWith(`${stack}-`) || name.startsWith(`${stack}_`))) return name;
  return name.slice(stack.length + 1).replace(/[-_]1$/, '') || name;
}

export function readContainer(c: DockerContainer, now = Date.now()): PortainerContainer {
  const status = c.Status ?? '';
  const stack = c.Labels?.['com.docker.compose.project'] ?? c.Labels?.['com.docker.stack.namespace'] ?? '';
  const since = secondsIn(status);
  const sinceMade = c.Created ? Math.max(0, now / 1000 - c.Created) : null;
  const age = since ?? sinceMade;
  const base = {
    name: shortName((c.Names?.[0] ?? c.Id.slice(0, 12)).replace(/^\//, ''), stack),
    stack,
    age: age === null ? null : Math.round(age),
    // It starts a little after it is made: allow two minutes, for the stack's others to come up first.
    made: since === null || (sinceMade !== null && [sinceMade, sinceMade - 120].some((s) => rounded(Math.max(0, s)) <= since)),
  };
  switch (c.State) {
    case 'running':
      if (/\(unhealthy\)/i.test(status)) return { ...base, state: 'unhealthy', problem: { reason: 'failing health check', tone: 'warn' } };
      return { ...base, state: 'running' };
    case 'restarting':
      return { ...base, state: 'restarting', problem: { reason: 'restarting', tone: 'warn' } };
    case 'exited': {
      const code = Number(/^Exited \((-?\d+)\)/i.exec(status)?.[1] ?? 0);
      if (STOPPED_ON_PURPOSE.includes(code)) return { ...base, made: false, state: 'stopped' };
      return { ...base, made: false, state: 'exited', problem: { reason: `exited, code ${code}`, tone: 'bad' } };
    }
    case 'dead':
      return { ...base, made: false, state: 'dead', problem: { reason: 'dead', tone: 'bad' } };
    case 'paused':
      return { ...base, state: 'paused' };
    case 'created':
      return { ...base, state: 'created' };
    default:
      return { ...base, made: false, state: 'stopped' };
  }
}

const as = (ctx: IntegrationContext, timeoutMs?: number) => ({ headers: { 'X-API-Key': ctx.fields.token }, timeoutMs });

async function statusOf(ctx: IntegrationContext): Promise<string> {
  const s = await ctx.json<{ Version?: unknown; InstanceID?: unknown } | null>('/api/system/status', { timeoutMs: 5000 });
  if (typeof s?.Version !== 'string' || typeof s.InstanceID !== 'string') throw new IntegrationError("answered, but doesn't look like Portainer");
  return s.Version;
}

/** Why there is no Docker to read, naming the token's user: it is easily made while signed in as another. */
async function whyNone(ctx: IntegrationContext, others: number): Promise<string> {
  if (others) return 'the environments this token sees are not Docker';
  const me = await ctx.json<{ Username?: string; Role?: number } | null>('/api/users/me', as(ctx, 5000)).catch(() => null);
  if (me?.Role === ADMIN) return 'Portainer has no environments yet';
  return `${me?.Username ? `the user "${me.Username}"` : "this token's user"} has no access to an environment in Portainer`;
}

async function environmentsOf(ctx: IntegrationContext): Promise<Endpoint[]> {
  const all = await ctx.json<Endpoint[] | null>('/api/endpoints?excludeSnapshots=true', as(ctx));
  if (!Array.isArray(all)) throw new IntegrationError("answered, but doesn't look like Portainer");
  const docker = all.filter((e) => DOCKER_TYPES.includes(e.Type));
  if (!docker.length) throw new IntegrationError(await whyNone(ctx, all.length));
  return docker;
}

/** Asks Docker about the containers in trouble, for the reason its list leaves out. */
async function explain(ctx: IntegrationContext, docker: string, listed: DockerContainer[], read: PortainerContainer[]) {
  // One that crashes in a loop reads "running" between two crashes.
  const between = (c: PortainerContainer) => c.state === 'running' && !c.made && c.age !== null && c.age <= JUST_STARTED;
  const newest = (a: PortainerContainer, b: PortainerContainer) => (a.age ?? Infinity) - (b.age ?? Infinity);
  const asked = read.filter((c) => c.state === 'restarting' || c.state === 'exited' || between(c)).sort(newest).slice(0, DETAILS);
  await Promise.all(
    asked.map(async (c) => {
      const id = encodeURIComponent(listed[read.indexOf(c)].Id);
      const detail = await ctx.json<DockerDetail>(`${docker}/containers/${id}/json`, as(ctx, 5000)).catch(() => null);
      const restarts = detail?.RestartCount ?? 0;
      if (c.state === 'running' && restarts < LOOP) return;
      if (c.state === 'running') Object.assign(c, { state: 'restarting', problem: { reason: 'restarting', tone: 'warn' } });
      if (detail?.State?.OOMKilled) c.problem = { reason: 'out of memory', tone: 'bad' };
      else if (c.state === 'restarting' && restarts > 0) c.problem!.reason = restarts === 1 ? 'restarted once' : `restarted ${restarts} times`;
    }),
  );
}

async function readEnvironment(ctx: IntegrationContext, e: Endpoint): Promise<PortainerEnvironment> {
  const docker = `/api/endpoints/${Number(e.Id)}/docker`;
  let listed: DockerContainer[];
  try {
    listed = await ctx.json<DockerContainer[]>(`${docker}/containers/json?all=true`, as(ctx, 6000));
    if (!Array.isArray(listed)) throw new IntegrationError('not a list');
  } catch {
    return { name: e.Name, reachable: false, containers: [], hidden: 0 };
  }
  const containers = listed.map((c) => readContainer(c));
  // Portainer leaves out what the user has no access to without a word; Docker's own total gives it away.
  const [hidden] = await Promise.all([
    ctx
      .every(`hidden:${e.Id}`, 300, async () => {
        const info = await ctx.json<{ Containers?: number }>(`${docker}/info`, as(ctx, 5000));
        return Math.max(0, (info.Containers ?? 0) - listed.length);
      })
      .catch(() => 0),
    explain(ctx, docker, listed, containers),
  ]);
  return { name: e.Name, reachable: true, containers, hidden };
}

export const portainer = defineModule<PortainerData>({
  id: 'portainer',
  name: 'Portainer',
  logo: 'portainer',
  pitch: 'Connect it and the tile names the containers in trouble and why, and the latest to start or stop.',
  fields: [
    {
      id: 'token',
      label: 'Access token',
      kind: 'secret',
      required: true,
      hint: "In Portainer: your name at the top right › My account › Access tokens. It can do what its user can; HomeLabHome only reads.",
    },
  ],
  tile: { size: 'small' },

  detect: {
    page: (page) => /portainer/i.test(page.title) || /ng-app="portainer"/i.test(page.html),
    ask: async (ctx) => !!(await statusOf(ctx)),
  },

  async test(ctx) {
    if (!ctx.fields.token) return { ok: false, error: 'Enter the access token first.' };
    // Asked first, so the token is never sent to another app.
    const version = await statusOf(ctx);
    await environmentsOf(ctx);
    return { ok: true, version };
  },

  fetch: {
    intervalSeconds: 30,
    async run(ctx) {
      const [version, environments] = await Promise.all([
        ctx.every('version', 3600, () => statusOf(ctx)).catch(() => ''),
        environmentsOf(ctx).then((list) => Promise.all(list.map((e) => readEnvironment(ctx, e)))),
      ]);
      if (environments.every((e) => !e.reachable)) {
        throw new IntegrationError(environments.length === 1 ? `it can't reach ${environments[0].name}` : "it can't reach any environment", true);
      }
      return { version, environments };
    },
  },
});
