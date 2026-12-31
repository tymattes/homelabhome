import { afterEach, describe, expect, it } from 'vitest';
import { ago, count, moreLabel, timeLeft } from '../src/client/integrations/format';
import { defaultApiBase } from '../src/server/integrations/http';
import { contextFor } from '../src/server/live';
import { fakeService, type FakeService } from './helpers/fake-service';

let svc: FakeService | undefined;
afterEach(async () => {
  await svc?.close();
  svc = undefined;
});

describe("a module's requests", () => {
  it('are relative to the address, without its query or fragment', async () => {
    expect(defaultApiBase('http://192.0.2.10:8080/admin/?x=1#/home')).toBe('http://192.0.2.10:8080/admin');
    svc = await fakeService({ 'GET /admin/api/stats': { ok: 1 } });
    expect(await contextFor(`${svc.url}/admin/#/`, {}).json('/api/stats')).toEqual({ ok: 1 });
  });

  it('fail in words a tile can show', async () => {
    svc = await fakeService({
      'GET /locked': { status: 403 },
      'GET /broken': { status: 502 },
      'GET /html': { status: 200, body: Buffer.from('<html>'), type: 'text/html' },
      'GET /slow': () => new Promise((r) => setTimeout(() => r({}), 500)),
    });
    const ctx = contextFor(svc.url, {});
    await expect(ctx.json('/locked')).rejects.toThrow('key refused');
    await expect(ctx.json('/missing?x=1')).rejects.toThrow('not found: /missing');
    await expect(ctx.json('/broken')).rejects.toThrow('answered 502 to /broken');
    await expect(ctx.json('/html')).rejects.toThrow('not with JSON');
    await expect(ctx.json('/slow', { timeoutMs: 50 })).rejects.toThrow('no reply');
    const port = new URL(svc.url).port;
    await svc.close();
    svc = undefined;
    await expect(contextFor(`http://127.0.0.1:${port}`, {}).json('/x')).rejects.toThrow('connection refused');
  });

  it('take a key along a redirect in the same place, and never to another', async () => {
    const other = await fakeService({ 'GET /x': { ok: 'other' }, 'POST /login': {} });
    svc = await fakeService({
      'GET /x': { status: 302, location: '/y' },
      'GET /y': { ok: 'same' },
      'GET /away': { status: 302, location: `${other.url}/x` },
      'POST /login': { status: 307, location: `${other.url}/login` },
      'POST /form': { status: 303, location: '/y' },
      'GET /loop': { status: 302, location: '/loop' },
    });
    const ctx = contextFor(svc.url, {});
    const key = { headers: { 'X-API-Key': 'k' } };
    expect(await ctx.json('/x', key)).toEqual({ ok: 'same' });
    expect(svc.requests.at(-1)!.headers['x-api-key']).toBe('k');
    await expect(ctx.json('/away', key)).rejects.toThrow(`sends HomeLabHome on to ${new URL(other.url).host}: use that address`);
    await expect(ctx.json('/login', { method: 'POST', body: 'password=p' })).rejects.toThrow('use that address');
    expect(other.requests).toEqual([]);
    // With no key there is nothing to keep back.
    expect(await ctx.json('/away')).toEqual({ ok: 'other' });
    expect(await ctx.json('/form', { method: 'POST', body: 'a=b' })).toEqual({ ok: 'same' });
    expect(svc.requests.at(-1)).toMatchObject({ method: 'GET', body: '' });
    await expect(ctx.json('/loop', key)).rejects.toThrow('too many times');
    await other.close();
  });

  it('can keep a slow part between runs, and retry one that failed', async () => {
    const cache = new Map();
    let calls = 0;
    const ctx = contextFor('http://192.0.2.1', {}, undefined, cache);
    const value = () => ctx.every('k', 60, async () => ++calls);
    expect(await value()).toBe(1);
    expect(await value()).toBe(1);
    const failing = contextFor('http://192.0.2.1', {}, undefined, cache);
    await expect(failing.every('bad', 60, async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(cache.has('bad')).toBe(false);
  });

  it('can drop what was kept before its time, and hands it back', async () => {
    let calls = 0;
    const ctx = contextFor('http://192.0.2.1', {});
    const value = () => ctx.every('k', Infinity, async () => ++calls);
    expect(ctx.forget('k')).toBeUndefined();
    await value();
    expect(await value()).toBe(1);
    expect(ctx.forget('k')).toBe(1);
    expect(await value()).toBe(2);
  });
});

describe('the formatters views share', () => {
  it('reads time left, age, counts and what was cut', () => {
    expect(timeLeft(20)).toBe('<1m');
    expect(timeLeft(1320)).toBe('22m');
    expect(timeLeft(3900)).toBe('1h 5m');
    expect(timeLeft(7200)).toBe('2h');
    expect(timeLeft(null)).toBe('');
    const now = Date.parse('2026-12-20T12:00:00Z');
    expect(ago('2025-04-16T00:00:00Z', Date.parse('2026-12-22T00:00:00Z'))).toBe('1 year ago');
    expect(ago('2024-12-01T00:00:00Z', Date.parse('2026-12-22T00:00:00Z'))).toBe('2 years ago');
    expect(ago('2026-12-20T08:00:00Z', now)).toBe('today');
    expect(ago('2026-12-19T08:00:00Z', now)).toBe('yesterday');
    expect(ago('2026-12-17T08:00:00Z', now)).toBe('3 days ago');
    expect(ago('2026-11-20T08:00:00Z', now)).toBe('4 weeks ago');
    expect(ago('nonsense', now)).toBe('');
    expect(count(1284)).toBe(new Intl.NumberFormat().format(1284));
    expect(moreLabel(5, 2)).toBe('+3 more');
    expect(moreLabel(2, 2)).toBeNull();
  });
});
