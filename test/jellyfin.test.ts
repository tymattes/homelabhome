import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { JellyfinData } from '../src/shared/integrations/jellyfin';
import { createApp } from '../src/server/app';
import { AppDetector } from '../src/server/detect';
import { jellyfin, playedOf, reasonWords, sortStreams, streamOf } from '../src/server/integrations/jellyfin';
import { contextFor, LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { Store } from '../src/server/store';
import { jellyfinMore, jellyfinSummary, transcodeLine } from '../src/client/integrations/jellyfin';
import { fakeService, type FakeService } from './helpers/fake-service';

const MOVIE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const SHOW = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const EP = 'cccccccccccccccccccccccccccccccc';
const T = 10_000_000; // ticks per second

const sessions = [
  // direct play, an episode
  {
    Id: 's1',
    UserName: 'alex',
    DeviceName: 'Living room TV',
    NowPlayingItem: { Id: EP, Type: 'Episode', Name: 'The Long Night', SeriesName: 'Northern Lights', SeriesId: SHOW, SeriesPrimaryImageTag: 't', ParentIndexNumber: 2, IndexNumber: 4, RunTimeTicks: 3000 * T },
    PlayState: { PositionTicks: 1500 * T, IsPaused: false, PlayMethod: 'DirectPlay' },
  },
  // transcoding a movie, on the GPU
  {
    Id: 's2',
    UserName: 'sam',
    DeviceName: 'iPad',
    NowPlayingItem: { Id: MOVIE, Type: 'Movie', Name: 'The Quiet Harbor', ImageTags: { Primary: 't' }, RunTimeTicks: 6000 * T },
    PlayState: { PositionTicks: 600 * T, IsPaused: false, PlayMethod: 'Transcode' },
    TranscodingInfo: { HardwareAccelerationType: 'vaapi', TranscodeReasons: ['AudioCodecNotSupported', 'ContainerBitrateExceedsLimit'] },
  },
  // connected, playing nothing
  { Id: 's3', UserName: 'jo', DeviceName: 'Phone' },
];

function routes() {
  return {
    'GET /System/Info': { Version: '10.11.5', ProductName: 'Jellyfin Server' },
    'GET /Sessions': sessions,
    'GET /ScheduledTasks': [
      { Key: 'RefreshLibrary', State: 'Running', CurrentProgressPercentage: 41.6 },
      { Key: 'CleanCache', State: 'Idle' },
    ],
    'GET /Items/Counts': { MovieCount: 1284, SeriesCount: 96, EpisodeCount: 4310 },
    'GET /Users': [
      { Id: 'u1', Name: 'alex', LastActivityDate: '2026-12-20T00:00:00Z' },
      { Id: 'u2', Name: 'sam', LastActivityDate: '2026-12-19T00:00:00Z' },
      { Id: 'u3', Name: 'gone', Policy: { IsDisabled: true } },
    ],
    'GET /Items': (req: { query: URLSearchParams }) => ({
      Items:
        req.query.get('userId') === 'u1'
          ? [
              { Id: 'e1', Type: 'Episode', Name: 'Ep 2', SeriesName: 'Bluebird', SeriesId: SHOW, SeriesPrimaryImageTag: 't', UserData: { LastPlayedDate: '2026-12-19T10:00:00Z' } },
              { Id: 'e2', Type: 'Episode', Name: 'Ep 1', SeriesName: 'Bluebird', SeriesId: SHOW, SeriesPrimaryImageTag: 't', UserData: { LastPlayedDate: '2026-12-19T09:00:00Z' } },
              { Id: 'never', Type: 'Movie', Name: 'Never Played', UserData: {} },
            ]
          : [
              { Id: MOVIE, Type: 'Movie', Name: 'Paper Moons', ImageTags: { Primary: 't' }, UserData: { LastPlayedDate: '2026-12-20T09:00:00Z' } },
              { Id: 'e1', Type: 'Episode', Name: 'Ep 2', SeriesName: 'Bluebird', SeriesId: SHOW, UserData: { LastPlayedDate: '2026-12-01T09:00:00Z' } },
            ],
    }),
    [`GET /Items/${MOVIE}/Images/Primary`]: { status: 200, body: Buffer.from('png-bytes'), type: 'image/png' },
  };
}

let svc: FakeService | undefined;
afterEach(async () => {
  await svc?.close();
  svc = undefined;
});

describe('the Jellyfin module', () => {
  it('is recognised by its own public info, without a key, whatever page the tile opens', async () => {
    const page = { status: 200, body: Buffer.from('<title>Jellyfin</title>'), type: 'text/html' };
    svc = await fakeService({ 'GET /': page, 'GET /web/': page, 'GET /System/Info/Public': { ProductName: 'Jellyfin Server', Version: '10.11.5' } });
    const found = async (address: string) => {
      const d = new AppDetector([jellyfin]);
      await d.look(address);
      return d.appAt(address);
    };
    expect(await found(svc.url)).toBe('jellyfin');
    expect(await found(`${svc.url}/web/#/home`)).toBe('jellyfin');
    expect(svc.requests.some((r) => r.headers.authorization)).toBe(false);
    // Emby answers the same path; a dashboard may only mention Jellyfin
    svc.set('GET /System/Info/Public', { ServerName: 'den', Version: '4.9' });
    expect(await found(svc.url)).toBeUndefined();
    svc.set('GET /System/Info/Public', page);
    expect(await found(svc.url)).toBeUndefined();
  });

  it('does not connect to a server that is not Jellyfin, even one that takes the key', async () => {
    svc = await fakeService({ 'GET /System/Info': { Version: '4.9', ServerName: 'den' } });
    await expect(jellyfin.test(contextFor(svc.url, { apiKey: 'k' }, jellyfin))).rejects.toThrow("doesn't look like Jellyfin");
  });

  it('tests the connection with the key in the documented header, and gives the version', async () => {
    svc = await fakeService(routes());
    const result = await jellyfin.test(contextFor(svc.url, { apiKey: 'k1' }, jellyfin));
    expect(result).toEqual({ ok: true, version: '10.11.5' });
    expect(svc.requests[0].headers.authorization).toBe('MediaBrowser Token="k1"');
  });

  it('says "key refused" in words when Jellyfin turns the key down', async () => {
    svc = await fakeService({ 'GET /System/Info': { status: 401 } });
    await expect(jellyfin.test(contextFor(svc.url, { apiKey: 'bad' }, jellyfin))).rejects.toThrow('key refused');
  });

  it('finds the API from an address that opens the web app', async () => {
    svc = await fakeService(routes());
    const result = await jellyfin.test(contextFor(`${svc.url}/web/#/home.html`, { apiKey: 'k' }, jellyfin));
    expect(result.ok).toBe(true);
    expect(svc.requests[0].path).toBe('/System/Info');
  });

  it('fetches streams, transcodes first, with why; the scan; counts; and what anyone played last, one per show', async () => {
    svc = await fakeService(routes());
    const data = (await jellyfin.fetch.run(contextFor(svc.url, { apiKey: 'k' }, jellyfin))) as JellyfinData;
    expect(data.version).toBe('10.11.5');
    expect(data.streams.map((s) => s.user)).toEqual(['sam', 'alex']);
    expect(data.streams[0]).toMatchObject({
      title: 'The Quiet Harbor',
      device: 'iPad',
      progress: 0.1,
      remaining: 5400,
      transcode: { reasons: ['audio codec not supported', "over the device's bitrate limit"], hardware: true },
      poster: MOVIE,
    });
    expect(data.streams[1]).toMatchObject({ title: 'Northern Lights', episode: 'S2 E4 · The Long Night', progress: 0.5, transcode: null, poster: SHOW });
    expect(data.scan).toEqual({ percent: 42 });
    expect(data.counts).toEqual({ movies: 1284, series: 96, episodes: 4310 });
    expect(data.played.map((i) => [i.title, i.user, i.played.slice(0, 10)])).toEqual([
      ['Paper Moons', 'sam', '2026-12-20'],
      ['Bluebird', 'alex', '2026-12-19'],
    ]);
    expect(data.played[1].poster).toBe(SHOW);
  });

  it('keeps the tile when only the extras fail', async () => {
    svc = await fakeService({ ...routes(), 'GET /Items/Counts': { status: 500 }, 'GET /ScheduledTasks': { status: 403 }, 'GET /Items': { status: 400 } });
    const data = (await jellyfin.fetch.run(contextFor(svc.url, { apiKey: 'k' }, jellyfin))) as JellyfinData;
    expect(data.streams).toHaveLength(2);
    expect(data).toMatchObject({ scan: null, counts: null, played: [] });
  });

  it('asks for what changes slowly every few minutes, not every run', async () => {
    svc = await fakeService(routes());
    const cache = new Map();
    for (let i = 0; i < 3; i++) await jellyfin.fetch.run(contextFor(svc.url, { apiKey: 'k' }, jellyfin, cache));
    expect(svc.count('/Sessions')).toBe(3);
    expect(svc.count('/Items/Counts')).toBe(1);
    expect(svc.count('/Users')).toBe(1);
    expect(svc.count('/Items')).toBe(2); // one for each person, not the disabled one
    expect(svc.count('/System/Info')).toBe(1);
  });

  it('reads the reasons as Jellyfin sent them before 10.9, and plain words otherwise', () => {
    const s = streamOf({ ...sessions[1], TranscodingInfo: { TranscodeReasons: 'VideoCodecNotSupported, AudioChannelsNotSupported' } } as never);
    expect(s?.transcode).toEqual({ reasons: ['video codec not supported', 'audio channels not supported'], hardware: null });
    expect(reasonWords('SubtitleCodecNotSupported')).toBe('subtitles burned in');
    expect(streamOf({ Id: 'x' } as never)).toBeNull();
  });

  it('sorts transcodes first, then by progress', () => {
    const mk = (id: string, progress: number, t: boolean) => ({ id, progress, transcode: t ? { reasons: [], hardware: null } : null }) as never;
    expect(sortStreams([mk('a', 0.9, false), mk('b', 0.1, true), mk('c', 0.5, false)]).map((s: { id: string }) => s.id)).toEqual(['b', 'a', 'c']);
  });

  it('caps recently played, and names nobody when there is one person', () => {
    const items = Array.from({ length: 9 }, (_, i) => ({ Id: `m${i}`, Type: 'Movie', Name: `M${i}`, UserData: { LastPlayedDate: `2026-12-0${i + 1}T00:00:00Z` } }));
    const out = playedOf([{ items }]);
    expect(out.map((i) => i.title)).toEqual(['M8', 'M7', 'M6', 'M5', 'M4']);
    expect(out[0]).not.toHaveProperty('user');
  });

  it('only fetches images by item id', async () => {
    svc = await fakeService(routes());
    const ctx = contextFor(svc.url, { apiKey: 'k' }, jellyfin);
    await expect(jellyfin.image!(ctx, '../System/Info')).rejects.toThrow('not an item id');
    const img = await jellyfin.image!(ctx, MOVIE);
    expect(img.type).toBe('image/png');
    expect(Buffer.from(img.body).toString()).toBe('png-bytes');
  });
});

describe('the Jellyfin tile', () => {
  const base: JellyfinData = { version: '1', streams: [], scan: null, counts: null, played: [] };
  const stream = (id: string) => ({ id, title: id, user: 'u', device: 'd', progress: 0, remaining: 60, paused: false, transcode: null });

  it('says what is playing, and offers the rest when two do not fit', () => {
    expect(jellyfinSummary(base)).toBe('nothing playing');
    expect(jellyfinSummary({ ...base, scan: { percent: 66 } })).toBe('scanning 66%');
    expect(jellyfinSummary({ ...base, scan: { percent: 66 }, streams: [stream('a')] })).toBe('1 playing');
    expect(jellyfinMore({ ...base, streams: [stream('a'), stream('b')] })).toBeNull();
    const five = { ...base, streams: ['a', 'b', 'c', 'd', 'e'].map(stream) };
    expect(jellyfinSummary(five)).toBe('5 playing');
    expect(jellyfinMore(five)).toBe('+3 more');
  });

  it('has no header button when idle', () => {
    const items = [1, 2].map((i) => ({ id: `${i}`, title: `${i}`, played: '' }));
    // the tile's body has its own, beside what was last played
    expect(jellyfinMore({ ...base, played: items })).toBeNull();
  });

  it('says why a stream is transcoding, and on what', () => {
    expect(transcodeLine({ ...stream('a'), transcode: { reasons: ['audio codec not supported'], hardware: true } })).toBe(
      'Transcoding: audio codec not supported · hardware',
    );
    expect(transcodeLine({ ...stream('a'), transcode: { reasons: [], hardware: false } })).toBe('Transcoding: no reason given · CPU');
    expect(transcodeLine(stream('a'))).toBeNull();
  });
});

describe('a connected Jellyfin on the board', () => {
  it('runs on its interval, and serves its posters through the server with the saved key', async () => {
    svc = await fakeService(routes());
    const dir = mkdtempSync(join(tmpdir(), 'hlh-jf-'));
    const store = new Store(join(dir, 'services.yaml'));
    const live = new LiveRunner([jellyfin]);
    const app = createApp({ store, monitor: new StatusMonitor(), logos: new LogoResolver(dir), live, modules: [jellyfin] });
    store.update('jellyfin', { name: 'Jellyfin', url: svc.url, kind: 'tracked', section: 'Media', integration: { type: 'jellyfin', fields: { apiKey: 'secret-key' } } });
    await app.request('/api/state');
    live.sync(store.board);
    await new Promise((r) => setTimeout(r, 100));
    expect(live.snapshot().jellyfin).toMatchObject({ ok: true, data: { streams: [{ user: 'sam' }, { user: 'alex' }] } });

    const img = await app.request(`/api/live/jellyfin/image/${MOVIE}`);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(svc.requests.at(-1)?.headers.authorization).toBe('MediaBrowser Token="secret-key"');
    expect((await app.request('/api/live/jellyfin/image/not-an-id')).status).toBe(404);
    expect((await app.request(`/api/live/nobody/image/${MOVIE}`)).status).toBe(404);

    const state = await (await app.request('/api/state')).json();
    expect(JSON.stringify(state)).not.toContain('secret-key');
    live.stop();
    store.close();
  });
});
