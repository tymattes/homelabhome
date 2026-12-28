import type { HdhrData, HdhrTuner } from '../../shared/integrations/hdhomerun.js';
import { defineModule, IntegrationError, type IntegrationContext } from './types.js';

// An HDHomeRun network tuner, over the JSON it serves on port 80. None of it needs a key.
// /discover.json also holds a DeviceAuth token, which is never handed on.

interface Discover {
  FriendlyName?: string;
  ModelNumber?: string;
  DeviceID?: string;
  FirmwareVersion?: string;
  /** Only there when there is one. */
  UpgradeAvailable?: string;
  /** Not there on a DVR with no tuners of its own. */
  TunerCount?: number;
}

/** One of /status.json. A free tuner has only its Resource. */
interface Resource {
  Resource?: string;
  VctNumber?: string;
  VctName?: string;
  Frequency?: number;
  SignalQualityPercent?: number;
}

const isTuner = (d: Discover | null) => typeof d?.DeviceID === 'string' && typeof d.TunerCount === 'number' && d.TunerCount > 0;

async function discover(ctx: IntegrationContext): Promise<Discover> {
  const d = await ctx.json<Discover | null>('/discover.json');
  if (!d || !isTuner(d)) throw new IntegrationError("answered, but doesn't look like an HDHomeRun tuner");
  return d;
}

/** What it is tuned to. An app can tune to a bare frequency, which has no channel number. */
function channelOf(r: Resource): HdhrTuner['channel'] {
  if (r.VctNumber) return { number: r.VctNumber, name: r.VctName ?? '' };
  if (r.Frequency) return { number: `${Math.round(r.Frequency / 1e6)}`, name: 'MHz' };
  return null;
}

export const hdhomerun = defineModule<HdhrData>({
  id: 'hdhomerun',
  name: 'HDHomeRun',
  logo: 'hdhomerun',
  pitch: 'The tile can show which tuners are free, and the channel each of the others is on.',
  fields: [],
  tile: { size: 'small' },

  apiBase: (address) => new URL(address).origin,

  detect: {
    page: (page) => /hdhomerun/i.test(page.html),
    ask: async (ctx) => isTuner(await ctx.json<Discover | null>('/discover.json', { timeoutMs: 5000 })),
  },

  async test(ctx) {
    return { ok: true, version: (await discover(ctx)).FirmwareVersion ?? '' };
  },

  fetch: {
    intervalSeconds: 10,
    async run(ctx) {
      const [d, status, channels] = await Promise.all([
        ctx.every('discover', 3600, () => discover(ctx)),
        ctx.json<Resource[]>('/status.json'),
        ctx.every('lineup', 3600, async () => (await ctx.json<unknown[]>('/lineup.json')).length).catch(() => null),
      ]);
      if (!Array.isArray(status)) throw new IntegrationError("answered, but didn't list its tuners");
      const tuners: HdhrTuner[] = [];
      for (const r of status) {
        const n = /^tuner(\d+)$/.exec(r.Resource ?? '')?.[1];
        if (n === undefined) continue;
        const channel = channelOf(r);
        tuners.push({ n: Number(n), channel, quality: channel ? (r.SignalQualityPercent ?? null) : null });
      }
      tuners.sort((a, b) => Number(!a.channel) - Number(!b.channel) || a.n - b.n);
      return { model: d.FriendlyName ?? 'HDHomeRun', firmware: d.FirmwareVersion ?? '', update: !!d.UpgradeAvailable, tuners, channels: channels ?? null };
    },
  },
});
