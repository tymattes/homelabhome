import type { DoorState, RatgdoData } from '../../shared/integrations/ratgdo.js';
import { defineModule, IntegrationError, type IntegrationContext } from './types.js';

// A ratgdo garage door controller with the HomeKit firmware (homekit-ratgdo, homekit-ratgdo32),
// over /status.json, which needs no key. The ESPHome and MQTT firmwares have other APIs, and aren't
// covered. Only ever read: the same device opens the door.

interface Status {
  gitRepo?: string;
  model?: string;
  firmwareVersion?: string;
  /** All in milliseconds, and the last three as "this long ago". */
  upTime?: number;
  doorUpdateAt?: number;
  doorOpenAt?: number;
  doorCloseAt?: number;
  garageDoorState?: string;
  garageLockState?: string;
  garageLightOn?: boolean;
  garageObstructed?: boolean;
}

const DOORS: Record<string, DoorState> = { Open: 'open', Closed: 'closed', Opening: 'opening', Closing: 'closing', Stopped: 'stopped' };

const isRatgdo = (s: Status | null) => typeof s?.garageDoorState === 'string' && /ratgdo/i.test(`${s.gitRepo} ${s.model}`);

async function read(ctx: IntegrationContext): Promise<Status> {
  const s = await ctx.json<Status | null>('/status.json');
  if (!s || !isRatgdo(s)) throw new IntegrationError("answered, but doesn't look like a ratgdo with the HomeKit firmware");
  // What it says in place of the state with "Protect sensitive status values" on. The rest is then made up too.
  if (s.garageDoorState === 'Auth required') throw new IntegrationError('its status is protected');
  return s;
}

/** Seconds ago, or null when it doesn't know: it then gives the time since it restarted. */
function secondsAgo(ms: number | undefined, upTime: number | undefined): number | null {
  return typeof ms === 'number' && ms >= 0 && ms !== upTime ? Math.floor(ms / 1000) : null;
}

export const ratgdo = defineModule<RatgdoData>({
  id: 'ratgdo',
  name: 'ratgdo',
  logo: 'ratgdo',
  pitch: 'The tile can show whether the garage door is shut and since when, if something is in its way, and its light. It never moves the door.',
  fields: [],
  tile: { size: 'small' },

  apiBase: (address) => new URL(address).origin,

  detect: {
    page: (page) => /ratgdo|garage door/i.test(page.html),
    ask: async (ctx) => isRatgdo(await ctx.json<Status | null>('/status.json', { timeoutMs: 5000 })),
  },

  async test(ctx) {
    return { ok: true, version: (await read(ctx)).firmwareVersion ?? '' };
  },

  // A door takes about 12 s to move, and this is a very small computer.
  fetch: {
    intervalSeconds: 10,
    async run(ctx) {
      const s = await read(ctx);
      return {
        door: DOORS[s.garageDoorState!] ?? 'unknown',
        since: secondsAgo(s.doorUpdateAt, s.upTime),
        lastOpen: secondsAgo(s.doorOpenAt, s.upTime),
        lastClosed: secondsAgo(s.doorCloseAt, s.upTime),
        obstructed: s.garageObstructed === true,
        light: s.garageLightOn === true,
        remotes: s.garageLockState === 'Enabled' ? true : s.garageLockState === 'Disabled' ? false : null,
      };
    },
  },
});
