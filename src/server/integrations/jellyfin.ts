import type { JellyfinData, JellyfinItem, JellyfinStream } from '../../shared/integrations/jellyfin.js';
import { defaultApiBase } from './http.js';
import { defineModule, IntegrationError, type IntegrationContext } from './types.js';

// Jellyfin's API, as its own OpenAPI document (/api-docs/openapi.json) describes it.
// Checked against 12.4; the fields read here are the same back to 10.9.

interface Item {
  Id: string;
  Name?: string;
  Type?: string;
  SeriesName?: string;
  SeriesId?: string;
  ParentIndexNumber?: number;
  IndexNumber?: number;
  RunTimeTicks?: number;
  UserData?: { LastPlayedDate?: string | null };
  ImageTags?: Record<string, string>;
  SeriesPrimaryImageTag?: string;
}

interface User {
  Id: string;
  Name?: string;
  LastActivityDate?: string | null;
  Policy?: { IsDisabled?: boolean };
}

interface Session {
  Id: string;
  UserName?: string;
  DeviceName?: string;
  Client?: string;
  NowPlayingItem?: Item;
  PlayState?: { PositionTicks?: number; IsPaused?: boolean; PlayMethod?: 'Transcode' | 'DirectStream' | 'DirectPlay' };
  TranscodingInfo?: { HardwareAccelerationType?: string | null; TranscodeReasons?: string[] | string | null; IsVideoDirect?: boolean };
}

interface Task {
  Key?: string;
  State?: 'Idle' | 'Cancelling' | 'Running';
  CurrentProgressPercentage?: number | null;
}

const TICKS_PER_SECOND = 10_000_000;

/** Some reasons read better rewritten; the rest are split from their CamelCase name. */
const REASON_WORDS: Record<string, string> = {
  ContainerBitrateExceedsLimit: "over the device's bitrate limit",
  VideoBitrateNotSupported: "video over the device's bitrate limit",
  AudioBitrateNotSupported: "audio over the device's bitrate limit",
  SubtitleCodecNotSupported: 'subtitles burned in',
  VideoRangeTypeNotSupported: 'HDR not supported',
  AudioIsExternal: 'external audio track',
  DirectPlayError: 'direct play failed',
  StreamCountExceedsLimit: 'too many streams',
  UnknownVideoStreamInfo: 'unknown video format',
  UnknownAudioStreamInfo: 'unknown audio format',
};

export function reasonWords(reason: string): string {
  return REASON_WORDS[reason] ?? reason.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

/** Jellyfin item ids are GUIDs: 32 hex digits, sometimes with dashes. */
const ITEM_ID = /^[0-9a-f]{32}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function auth(ctx: IntegrationContext) {
  // The documented form; X-Emby-Token is off by default from 10.11.
  return { headers: { Authorization: `MediaBrowser Token="${ctx.fields.apiKey}"` } };
}

/** The poster to show: the show's for an episode, else the item's own. */
function posterOf(item: Item): string | undefined {
  if (item.Type === 'Episode' && item.SeriesId && item.SeriesPrimaryImageTag) return item.SeriesId;
  if (item.ImageTags?.Primary) return item.Id;
  return undefined;
}

function episodeOf(item: Item): string | undefined {
  if (item.Type !== 'Episode') return undefined;
  const se = [item.ParentIndexNumber != null ? `S${item.ParentIndexNumber}` : '', item.IndexNumber != null ? `E${item.IndexNumber}` : '']
    .filter(Boolean)
    .join(' ');
  return [se, item.Name].filter(Boolean).join(' · ') || undefined;
}

export function streamOf(s: Session): JellyfinStream | null {
  const item = s.NowPlayingItem;
  if (!item) return null;
  const pos = s.PlayState?.PositionTicks ?? 0;
  const len = item.RunTimeTicks ?? 0;
  const transcoding = s.PlayState?.PlayMethod === 'Transcode';
  const raw = s.TranscodingInfo?.TranscodeReasons;
  // An array from 10.9 on; a comma-separated string before.
  const reasons = (Array.isArray(raw) ? raw : (raw ?? '').split(',')).map((r) => r.trim()).filter(Boolean);
  const accel = s.TranscodingInfo?.HardwareAccelerationType;
  return {
    id: s.Id,
    title: (item.Type === 'Episode' && item.SeriesName) || item.Name || 'Something',
    episode: episodeOf(item),
    user: s.UserName || 'someone',
    device: s.DeviceName || s.Client || 'a device',
    progress: len > 0 ? Math.min(1, Math.max(0, pos / len)) : 0,
    remaining: len > 0 ? Math.max(0, Math.round((len - pos) / TICKS_PER_SECOND)) : null,
    paused: !!s.PlayState?.IsPaused,
    transcode: transcoding
      ? { reasons: reasons.map(reasonWords), hardware: accel == null ? null : accel !== 'none' }
      : null,
    poster: posterOf(item),
  };
}

/** Transcodes first: they are the ones that cost the server. Then whoever is furthest along. */
export function sortStreams(streams: JellyfinStream[]): JellyfinStream[] {
  return [...streams].sort((a, b) => Number(!!b.transcode) - Number(!!a.transcode) || b.progress - a.progress);
}

/** Everyone's plays as one list, the last first, with one entry per show or movie. */
export function playedOf(people: { user?: string; items: Item[] }[], limit = 5): JellyfinItem[] {
  // Jellyfin sorts what was never played after what was, and sends it too.
  const plays = people.flatMap(({ user, items }) => items.flatMap((it) => (it.UserData?.LastPlayedDate ? [{ it, user, at: it.UserData.LastPlayedDate }] : [])));
  plays.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const seen = new Set<string>();
  const out: JellyfinItem[] = [];
  for (const { it, user, at } of plays) {
    const key = it.Type === 'Episode' ? (it.SeriesId ?? it.Id) : it.Id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: key, title: (it.Type === 'Episode' && it.SeriesName) || it.Name || 'Untitled', played: at, ...(user ? { user } : {}), poster: posterOf(it) });
    if (out.length === limit) break;
  }
  return out;
}

/** Jellyfin keeps plays per person, so each is asked: the ten most recently active are plenty for five items. */
async function recentlyPlayed(ctx: IntegrationContext): Promise<JellyfinItem[]> {
  const a = auth(ctx);
  const users = (await ctx.json<User[]>('/Users', a)).filter((u) => !u.Policy?.IsDisabled);
  users.sort((x, y) => (Date.parse(y.LastActivityDate ?? '') || 0) - (Date.parse(x.LastActivityDate ?? '') || 0));
  const people = await Promise.all(
    users.slice(0, 10).map(async (u) => {
      const res = await ctx.json<{ Items?: Item[] }>(
        `/Items?userId=${encodeURIComponent(u.Id)}&sortBy=DatePlayed&sortOrder=Descending&includeItemTypes=Movie,Episode&recursive=true&limit=40&enableTotalRecordCount=false&enableUserData=true`,
        a,
      );
      return { user: users.length > 1 ? u.Name : undefined, items: res.Items ?? [] };
    }),
  );
  return playedOf(people);
}

const isJellyfin = (info: { ProductName?: string } | null) => /jellyfin/i.test(info?.ProductName ?? '');

export const jellyfin = defineModule<JellyfinData>({
  id: 'jellyfin',
  name: 'Jellyfin',
  logo: 'jellyfin',
  pitch: 'Connect it and the tile shows what is playing, who is watching and why a stream is transcoding.',
  fields: [
    {
      id: 'apiKey',
      label: 'API key',
      kind: 'secret',
      required: true,
      hint: 'In Jellyfin: Dashboard › API Keys, then +. Give it a name like HomeLabHome.',
    },
  ],
  tile: { size: 'small' },

  // The tile may open the web app (…/web/#/home); the API is the part before /web.
  apiBase: (address) => defaultApiBase(address).replace(/\/web(\/.*)?$/i, ''),

  detect: {
    page: (page) => /jellyfin/i.test(page.html),
    // Public, so it needs no key. Emby has the same path but doesn't call itself Jellyfin.
    async ask(ctx) {
      return isJellyfin(await ctx.json('/System/Info/Public', { timeoutMs: 5000 }));
    },
  },

  async test(ctx) {
    if (!ctx.fields.apiKey) return { ok: false, error: 'Enter the API key first.' };
    const info = await ctx.json<{ Version?: string; ProductName?: string }>('/System/Info', auth(ctx));
    if (!info.Version || !isJellyfin(info)) throw new IntegrationError("answered, but doesn't look like Jellyfin");
    return { ok: true, version: info.Version };
  },

  fetch: {
    intervalSeconds: 10,
    async run(ctx) {
      const a = auth(ctx);
      // Streams are the tile; the rest are extras, so one of them failing never blanks it.
      const extra = <T,>(p: Promise<T>) => p.catch(() => null);
      const [info, sessions, tasks, counts, played] = await Promise.all([
        // What rarely changes is asked for every few minutes, not every 10 s.
        ctx.every('info', 300, () => ctx.json<{ Version?: string }>('/System/Info', a)),
        ctx.json<Session[]>('/Sessions?activeWithinSeconds=960', a),
        extra(ctx.json<Task[]>('/ScheduledTasks?isHidden=false', a)),
        extra(ctx.every('counts', 300, () => ctx.json<{ MovieCount?: number; SeriesCount?: number; EpisodeCount?: number }>('/Items/Counts', a))),
        extra(ctx.every('played', 120, () => recentlyPlayed(ctx))),
      ]);
      const scan = tasks?.find((t) => t.Key === 'RefreshLibrary' && t.State === 'Running');
      return {
        version: info.Version ?? '',
        streams: sortStreams(sessions.map(streamOf).filter((s): s is JellyfinStream => !!s)),
        scan: scan ? { percent: Math.round(scan.CurrentProgressPercentage ?? 0) } : null,
        counts: counts && { movies: counts.MovieCount ?? 0, series: counts.SeriesCount ?? 0, episodes: counts.EpisodeCount ?? 0 },
        played: played ?? [],
      };
    },
  },

  async image(ctx, ref) {
    if (!ITEM_ID.test(ref)) throw new IntegrationError('not an item id');
    return ctx.bytes(`/Items/${ref}/Images/Primary?fillHeight=160&quality=85`, auth(ctx));
  },
});
