import type { DeviceGroup, UnifiData, UnifiDevice } from '../../shared/integrations/unifi.js';
import { defineModule, IntegrationError, type IntegrationContext } from './types.js';

// UniFi Network on a UniFi OS console, over its official local API: the console serves that API's
// document at /proxy/network/api-docs/integration.json. It has the devices and the clients. How the
// internet is doing is only in the older API that UniFi's own pages use, which takes the same key but
// is documented nowhere, so the tile does without it when it fails. Every request here only reads.

const NETWORK = '/proxy/network';
const API = `${NETWORK}/integration/v1`;
/** The most UniFi gives at once. */
const PAGE = 200;

interface Page<T> {
  totalCount?: number;
  data?: T[];
}
interface Site {
  id: string;
  name?: string;
  /** What the older API calls it. */
  internalReference?: string;
}
interface Device {
  id: string;
  name?: string;
  model?: string;
  state?: string;
  firmwareUpdatable?: boolean;
}
interface Client {
  type?: string;
  uplinkDeviceId?: string;
}
/** The parts of a line of the older API's health that are read. */
interface Health {
  subsystem?: string;
  status?: string;
  uptime?: number;
  latency?: number;
}

/** Every state the API's document lists. */
const STATES: Record<string, [DeviceGroup, string]> = {
  ONLINE: ['online', 'online'],
  OFFLINE: ['offline', 'offline'],
  CONNECTION_INTERRUPTED: ['trouble', 'interrupted'],
  ISOLATED: ['trouble', 'isolated'],
  U5G_INCORRECT_TOPOLOGY: ['trouble', 'wrong topology'],
  UPDATING: ['updating', 'updating'],
  GETTING_READY: ['updating', 'getting ready'],
  ADOPTING: ['updating', 'adopting'],
  PENDING_ADOPTION: ['updating', 'not adopted'],
  DELETING: ['updating', 'being removed'],
};
const ORDER: DeviceGroup[] = ['offline', 'trouble', 'updating', 'online'];

const notUnifi = () => new IntegrationError("answered, but doesn't look like UniFi Network");

const get = <T>(ctx: IntegrationContext, path: string, timeoutMs?: number) =>
  ctx.json<T>(path, { headers: { 'X-API-KEY': ctx.fields.apiKey, Accept: 'application/json' }, timeoutMs });

/** A whole list, however many pages it takes. */
async function all<T>(ctx: IntegrationContext, path: string): Promise<T[]> {
  const found: T[] = [];
  for (;;) {
    const page = await get<Page<T> | null>(ctx, `${path}?offset=${found.length}&limit=${PAGE}`);
    if (!Array.isArray(page?.data)) throw notUnifi();
    found.push(...page.data);
    if (!page.data.length || found.length >= (page.totalCount ?? 0)) return found;
  }
}

async function versionOf(ctx: IntegrationContext): Promise<string> {
  // The first request after a while can take the console longer than usual.
  const info = await get<{ applicationVersion?: unknown } | null>(ctx, `${API}/info`, 15_000);
  if (typeof info?.applicationVersion !== 'string') throw notUnifi();
  return info.applicationVersion;
}

/** The site to show: the one asked for, or the only one. */
async function siteOf(ctx: IntegrationContext): Promise<Site> {
  const sites = await all<Site>(ctx, `${API}/sites`);
  const names = sites.map((s) => s.name || s.internalReference || s.id).join(', ');
  const wanted = ctx.fields.site?.trim().toLowerCase();
  if (wanted) {
    const site = sites.find((s) => s.name?.toLowerCase() === wanted) ?? sites.find((s) => s.internalReference?.toLowerCase() === wanted);
    if (!site) throw new IntegrationError(`no site called "${ctx.fields.site.trim()}", only ${names || 'none'}`);
    return site;
  }
  if (!sites.length) throw new IntegrationError('the key can see no sites');
  if (sites.length > 1) throw new IntegrationError(`has several sites, so enter one: ${names}`);
  return sites[0];
}

/** The internet, from the older API's health. Null when it doesn't say. */
export function readInternet(health: Health[] | undefined): UnifiData['internet'] {
  const of = (name: string) => (Array.isArray(health) ? health.find((h) => h.subsystem === name) : undefined);
  const www = of('www');
  const states = [www?.status, of('wan')?.status];
  const down = states.includes('error');
  // "warning" is a connection too. "unknown" is what a site with no gateway says.
  if (!down && www?.status !== 'ok' && www?.status !== 'warning') return null;
  const number = (n: unknown) => (!down && typeof n === 'number' && n > 0 ? n : null);
  return { up: !down, upSeconds: number(www?.uptime), ms: number(www?.latency) };
}

export function readNetwork(devices: Device[], clients: Client[]): Pick<UnifiData, 'devices' | 'clients'> {
  const through = new Map<string, number>();
  for (const { uplinkDeviceId: id } of clients) if (id) through.set(id, (through.get(id) ?? 0) + 1);
  const count = (...types: string[]) => clients.filter((c) => types.includes(c.type ?? '')).length;
  return {
    devices: devices
      .map((d): UnifiDevice => {
        // A state newer than this list is shown as it is, and isn't called a problem.
        const [group, state] = STATES[d.state ?? ''] ?? ['updating', (d.state ?? 'unknown').toLowerCase().replaceAll('_', ' ')];
        return { name: d.name || d.model || 'a device', model: d.model ?? '', group, state, clients: through.get(d.id) ?? 0, update: d.firmwareUpdatable === true };
      })
      .sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || a.name.localeCompare(b.name)),
    clients: { total: clients.length, wireless: count('WIRELESS'), wired: count('WIRED'), vpn: count('VPN', 'TELEPORT') },
  };
}

async function read(ctx: IntegrationContext): Promise<UnifiData> {
  const extra = <T,>(p: Promise<T>) => p.catch(() => null);
  const site = await ctx.every('site', 3600, () => siteOf(ctx));
  const at = `${API}/sites/${encodeURIComponent(site.id)}`;
  const [devices, clients, version, health] = await Promise.all([
    all<Device>(ctx, `${at}/devices`),
    all<Client>(ctx, `${at}/clients`),
    extra(ctx.every('version', 3600, () => versionOf(ctx))),
    site.internalReference ? extra(get<{ data?: Health[] } | null>(ctx, `${NETWORK}/api/s/${encodeURIComponent(site.internalReference)}/stat/health`)) : null,
  ]);
  return { version: version ?? '', internet: readInternet(health?.data), ...readNetwork(devices, clients) };
}

export const unifi = defineModule<UnifiData>({
  id: 'unifi',
  name: 'UniFi',
  logo: 'unifi',
  pitch: 'Connect it and the tile shows how many clients are on, whether the internet is up, and which devices are offline.',
  fields: [
    {
      id: 'apiKey',
      label: 'API key',
      kind: 'secret',
      required: true,
      hint: "Made in UniFi Network's settings, under Integrations. It can change things in UniFi too, though HomeLabHome only reads with it. It is only sent over HTTPS.",
    },
    { id: 'site', label: 'Site (optional)', kind: 'text', required: false, hint: 'Only if UniFi has several. Test connection lists them.' },
  ],
  tile: { size: 'small' },
  secure: true,

  // The tile may open …/network/default/dashboard; the API is at the root.
  apiBase: (address) => new URL(address).origin,

  detect: {
    page: (page) => /unifi/i.test(page.title) || /UNIFI_OS_MANIFEST/.test(page.html),
    // UniFi OS runs other apps too. Only with Network does it want a key here; without, it sends its own page.
    ask: async (ctx) => {
      try {
        await ctx.json(`${API}/info`, { timeoutMs: 5000 });
      } catch (e) {
        if (e instanceof IntegrationError && e.temporary) throw e;
        return e instanceof IntegrationError && e.status === 401;
      }
      return false;
    },
  },

  async test(ctx) {
    if (!ctx.fields.apiKey) return { ok: false, error: 'Enter the API key first.' };
    const version = await versionOf(ctx);
    await siteOf(ctx);
    return { ok: true, version };
  },

  fetch: {
    intervalSeconds: 60,
    async run(ctx) {
      try {
        return await read(ctx);
      } catch (e) {
        // It may be the site that is gone: look again next time.
        ctx.forget('site');
        throw e;
      }
    },
  },
});
