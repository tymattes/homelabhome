import { afterEach, describe, expect, it } from 'vitest';
import type { HdhrData } from '../src/shared/integrations/hdhomerun';
import { hdhomerun } from '../src/server/integrations/hdhomerun';
import { contextFor } from '../src/server/live';
import { hdhomerunView, hdhrSummary } from '../src/client/integrations/hdhomerun';
import { fakeService, type FakeService } from './helpers/fake-service';

const DISCOVER = { FriendlyName: 'HDHomeRun FLEX DUO', ModelNumber: 'HDFX-2US', FirmwareVersion: '20261224', DeviceID: '10000000', DeviceAuth: 'a-secret', TunerCount: 2 };
const BUSY = { Resource: 'tuner1', VctNumber: '5.1', VctName: 'DEMO-HD', Frequency: 533000000, SignalStrengthPercent: 100, SignalQualityPercent: 84, SymbolQualityPercent: 100, TargetIP: '192.0.2.77', NetworkRate: 6806272 };

let svc: FakeService | undefined;
afterEach(async () => {
  await svc?.close();
  svc = undefined;
});
async function device() {
  svc = await fakeService({ 'GET /discover.json': DISCOVER, 'GET /status.json': [{ Resource: 'tuner0' }, BUSY], 'GET /lineup.json': [{}, {}, {}] });
  return svc;
}
const ctx = (url: string, kept?: Parameters<typeof contextFor>[3]) => contextFor(url, {}, hdhomerun, kept);
const run = async (c: ReturnType<typeof ctx>) => (await hdhomerun.fetch.run(c)) as HdhrData;

describe('the HDHomeRun module', () => {
  it('knows one by its page and its answer, and refuses anything else', async () => {
    expect(hdhomerun.detect.page!({ title: '', html: '<title>HDHomeRun Main Menu</title>' })).toBe(true);
    expect(hdhomerun.detect.page!({ title: '', html: '<title>Grafana</title>' })).toBe(false);
    const { url, set } = await device();
    expect(await hdhomerun.detect.ask!(ctx(url))).toBe(true);
    expect(await hdhomerun.test(ctx(`${url}/lineup.html`))).toEqual({ ok: true, version: '20261224' });
    // a DVR without tuners, and other apps
    for (const other of [{ DeviceID: '1', TunerCount: 0 }, { app: 'x' }, [], null]) {
      set('GET /discover.json', { status: 200, body: other });
      expect(await hdhomerun.detect.ask!(ctx(url))).toBe(false);
      await expect(hdhomerun.test(ctx(url))).rejects.toThrow("doesn't look like an HDHomeRun");
    }
  });

  it('puts the tuners in use first, and never hands on who is watching or its token', async () => {
    const { url } = await device();
    const d = await run(ctx(url));
    expect(d).toEqual({
      model: 'HDHomeRun FLEX DUO',
      firmware: '20261224',
      update: false,
      tuners: [
        { n: 1, channel: { number: '5.1', name: 'DEMO-HD' }, quality: 84 },
        { n: 0, channel: null, quality: null },
      ],
      channels: 3,
    });
    expect(JSON.stringify(d)).not.toMatch(/192\.0\.2\.77|a-secret/);
  });

  it('counts a tuner on a bare frequency as in use, and skips what is not a tuner', async () => {
    const { url, set } = await device();
    set('GET /status.json', [{ Resource: 'tuner0', Frequency: 533000000 }, { Resource: 'scan' }]);
    expect((await run(ctx(url))).tuners).toEqual([{ n: 0, channel: { number: '533', name: 'MHz' }, quality: null }]);
  });

  it('asks for the channels once an hour, and does without them', async () => {
    const { url, set, count } = await device();
    const c = ctx(url, new Map());
    await run(c);
    await run(c);
    expect([count('/status.json'), count('/lineup.json'), count('/discover.json')]).toEqual([2, 1, 1]);
    set('GET /lineup.json', { status: 500 });
    set('GET /discover.json', { ...DISCOVER, UpgradeAvailable: '20270101' });
    expect(await run(ctx(url))).toMatchObject({ channels: null, update: true });
  });
});

describe('the HDHomeRun view', () => {
  const d = (busy: number, total: number): HdhrData => ({
    model: '',
    firmware: '',
    update: false,
    channels: 90,
    tuners: Array.from({ length: total }, (_, n) => ({ n, channel: n < busy ? { number: `${n}.1`, name: 'X' } : null, quality: null })),
  });

  it('says how many are in use, and counts the tuners it has no box for', () => {
    expect([d(0, 2), d(1, 2), d(2, 2), d(0, 0)].map(hdhrSummary)).toEqual(['all free', '1 of 2 in use', 'all in use', 'no tuners']);
    expect([hdhomerunView.more!(d(0, 4)), hdhomerunView.more!(d(0, 6))]).toEqual([null, '+2 more']);
  });
});
