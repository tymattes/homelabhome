import { afterEach, describe, expect, it } from 'vitest';
import type { DoorState, RatgdoData } from '../src/shared/integrations/ratgdo';
import { ratgdo } from '../src/server/integrations/ratgdo';
import { contextFor } from '../src/server/live';
import { doorDetail, extras, lastOther, ratgdoSummary, ratgdoView } from '../src/client/integrations/ratgdo';
import { fakeService, type FakeService } from './helpers/fake-service';

// As homekit-ratgdo 2.2 answers, less what the tile doesn't read.
const UP = 520_834_427;
const STATUS = {
  gitRepo: 'homekit-ratgdo',
  upTime: UP,
  model: 'ratgdo',
  userName: 'admin',
  firmwareVersion: '2.2.7',
  macAddress: '00:00:5E:00:53:01',
  wifiSSID: 'demo-wifi',
  garageDoorState: 'Closed',
  garageLockState: 'Enabled',
  garageLightOn: false,
  garageObstructed: false,
  doorUpdateAt: 40_863_232,
  doorOpenAt: 50_941_376,
  doorCloseAt: 40_863_232,
  qrPayload: 'X-HM://DEMO',
};

let svc: FakeService | undefined;
afterEach(async () => {
  await svc?.close();
  svc = undefined;
});
async function device(over: object = {}) {
  svc = await fakeService({ 'GET /status.json': { ...STATUS, ...over } });
  return svc;
}
const ctx = (url: string) => contextFor(url, {}, ratgdo);
const run = async (over: object = {}) => {
  const { url } = await device(over);
  const data = (await ratgdo.fetch.run(ctx(url))) as RatgdoData;
  await svc!.close();
  svc = undefined;
  return data;
};

describe('the ratgdo module', () => {
  it('knows a ratgdo by its page and its status, and no other app', async () => {
    expect(ratgdo.detect.page!({ title: '', html: '<title>HomeKit Garage Door Opener</title>' })).toBe(true);
    expect(ratgdo.detect.page!({ title: '', html: '<title>Grafana</title>' })).toBe(false);
    const { url, set } = await device();
    expect(await ratgdo.detect.ask!(ctx(url))).toBe(true);
    for (const other of [{ status: 'ok' }, { garageDoorState: 'Closed', model: 'other' }, [], null]) {
      set('GET /status.json', { status: 200, body: other });
      expect(await ratgdo.detect.ask!(ctx(url))).toBe(false);
      await expect(ratgdo.test(ctx(url))).rejects.toThrow("doesn't look like a ratgdo");
    }
  });

  it('connects with no key, and only ever reads its status', async () => {
    const { url, requests } = await device();
    expect(await ratgdo.test(ctx(`${url}/index.html`))).toEqual({ ok: true, version: '2.2.7' });
    await ratgdo.fetch.run(ctx(url));
    expect(new Set(requests.map((r) => `${r.method} ${r.url}`))).toEqual(new Set(['GET /status.json']));
  });

  it('hands on the door and nothing else', async () => {
    expect(await run()).toEqual({ door: 'closed', since: 40_863, lastOpen: 50_941, lastClosed: 40_863, obstructed: false, light: false, remotes: true });
    expect(await run({ garageDoorState: 'Opening', garageObstructed: true, garageLightOn: true, garageLockState: 'Disabled' })).toMatchObject({ door: 'opening', obstructed: true, light: true, remotes: false });
    expect(await run({ garageDoorState: 'Unknown', garageLockState: 'Unknown' })).toMatchObject({ door: 'unknown', remotes: null });
  });

  it("doesn't take the time since a restart for the time since the door moved", async () => {
    expect(await run({ doorUpdateAt: UP, doorOpenAt: UP, doorCloseAt: UP })).toMatchObject({ since: null, lastOpen: null, lastClosed: null });
    // with a clock it remembers through one
    expect(await run({ doorUpdateAt: UP + 5000 })).toMatchObject({ since: Math.floor((UP + 5000) / 1000) });
  });

  it('says so when the door is hidden behind a password, and never guesses', async () => {
    const { url } = await device({ garageDoorState: 'Auth required' });
    expect(await ratgdo.detect.ask!(ctx(url))).toBe(true);
    await expect(ratgdo.test(ctx(url))).rejects.toThrow('its status is protected');
    await expect(ratgdo.fetch.run(ctx(url))).rejects.toThrow('its status is protected');
  });
});

describe('the ratgdo view', () => {
  const d = (door: DoorState, over: Partial<RatgdoData> = {}): RatgdoData => ({ door, since: 1500, lastOpen: 50_941, lastClosed: 1560, obstructed: false, light: false, remotes: true, ...over });

  it('is orange for anything but shut or moving freely', () => {
    const cases: [RatgdoData, string, boolean][] = [
      [d('closed'), 'closed', false],
      [d('closing'), 'closing', false],
      [d('open'), 'open', true],
      [d('stopped'), 'stopped', true],
      [d('unknown'), 'state unknown', true],
      [d('closing', { obstructed: true }), 'obstructed', true],
    ];
    for (const [data, words, warn] of cases) expect([ratgdoSummary(data), ratgdoView.warn!(data)]).toEqual([words, warn]);
  });

  it('says since when, and when it was last the other way', () => {
    expect([doorDetail(d('open')), lastOther(d('open'))]).toEqual(['for 25 min', 'last closed 26 min ago']);
    expect([doorDetail(d('closed')), lastOther(d('closed'))]).toEqual(['for 25 min', 'last open 14 h ago']);
    expect([doorDetail(d('closed', { since: null })), lastOther(d('closed', { lastOpen: null }))]).toEqual(['since before restart', null]);
    expect([doorDetail(d('stopped', { obstructed: true })), doorDetail(d('opening'))]).toEqual(['something in the way', 'now']);
    expect([extras(d('closed')), extras(d('closed', { light: true, remotes: false })), extras(d('closed', { remotes: null }))]).toEqual(['light off · remotes on', 'light on · remotes off', 'light off']);
  });
});
