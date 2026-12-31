// Requests another website could make through the browser of someone on the network.

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app';
import { isKnownHost } from '../src/server/guard';
import { LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { Store } from '../src/server/store';

const HOST = '192.0.2.5:7171';
const live = new LiveRunner([]);
afterEach(() => live.stop());

function setup(allowedHosts?: string[], clientDir?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'hlh-guard-'));
  writeFileSync(join(dir, 'services.yaml'), 'name: Lab\nsections:\n  - name: A\n    services:\n      - { name: X, url: "http://192.0.2.1" }\n');
  const logos = new LogoResolver(dir);
  logos.resolve = async () => ({ src: null, source: 'monogram' });
  const store = new Store(join(dir, 'services.yaml'));
  const app = createApp({ store, monitor: new StatusMonitor(), logos, live, modules: [], allowedHosts, clientDir });
  const send = (method: string, path: string, headers: Record<string, string>, body?: BodyInit) => app.request(path, { method, headers: { host: HOST, ...headers }, body });
  return { store, send };
}

const service = JSON.stringify({ name: 'New', url: 'http://192.0.2.2', section: 'A' });
const json = { 'content-type': 'application/json' };

describe('requests from another site', () => {
  const foreign: [string, Record<string, string>][] = [
    ['Sec-Fetch-Site: cross-site', { 'sec-fetch-site': 'cross-site' }],
    ['cross-site, whatever the Origin', { 'sec-fetch-site': 'cross-site', origin: `http://${HOST}` }],
    ['another Origin, as on a plain-HTTP LAN address', { origin: 'https://evil.example.com' }],
    ['another port of the same machine', { origin: 'http://192.0.2.5:8096' }],
    ['a sandboxed page', { origin: 'null' }],
  ];

  it.each(foreign)('are refused: %s', async (_, headers) => {
    const { store, send } = setup();
    const before = JSON.stringify(store.board);
    const upload = new FormData();
    upload.append('file', new File(['x'], 'x.png'));
    const tries = [
      send('POST', '/api/services', { ...headers, ...json }, service),
      send('POST', '/api/services', { ...headers, 'content-type': 'text/plain' }, service),
      send('PUT', '/api/services/x', { ...headers, ...json }, service),
      send('DELETE', '/api/services/x', headers),
      send('PUT', '/api/board', { ...headers, ...json }, '{"name":"Hacked"}'),
      send('PUT', '/api/layout', { ...headers, ...json }, '{"sections":[]}'),
      send('POST', '/api/hosts', { ...headers, ...json }, '{"name":"H"}'),
      send('POST', '/api/integrations/jellyfin/test', { ...headers, ...json }, '{"url":"http://203.0.113.9"}'),
      send('POST', '/api/uploads', headers, upload),
      send('POST', '/api/restore', { ...headers, ...json }, '{}'),
      send('GET', '/api/live/x/image/1', headers),
      send('GET', '/api/backup', headers),
    ];
    expect((await Promise.all(tries)).map((r) => r.status)).toEqual(tries.map(() => 403));
    expect(JSON.stringify(store.board)).toBe(before);
  });
});

describe('requests that still work', () => {
  it.each<[string, Record<string, string>]>([
    ['curl, with neither header', {}],
    ['the page over plain HTTP', { origin: `http://${HOST}` }],
    ['the page on localhost or HTTPS', { origin: `http://${HOST}`, 'sec-fetch-site': 'same-origin' }],
    ['an HTTPS proxy that keeps Host', { host: 'home.example.lan', origin: 'https://home.example.lan' }],
    ['one that adds the default port to it', { host: 'home.example.lan:443', origin: 'https://home.example.lan' }],
    ['an HTTPS proxy that changes Host', { origin: 'https://home.example.lan', 'sec-fetch-site': 'same-origin' }],
    ['the Vite dev proxy', { host: 'localhost:5173', origin: 'http://localhost:5173' }],
  ])('%s', async (_, headers) => {
    const { store, send } = setup();
    expect((await send('POST', '/api/services', { ...headers, ...json }, service)).status).toBe(201);
    expect(store.find('new')).toBeDefined();
  });
});

describe('a body that is not declared as JSON', () => {
  it.each([['POST', '/api/services'], ['PUT', '/api/services/x'], ['PUT', '/api/board'], ['PUT', '/api/layout'], ['POST', '/api/hosts'], ['PUT', '/api/hosts?name=a'], ['PUT', '/api/hosts/order'], ['POST', '/api/restore'], ['POST', '/api/integrations/jellyfin/test']])(
    'is refused by %s %s',
    async (method, path) => {
      const { send } = setup();
      expect((await send(method, path, { 'content-type': 'text/plain' }, service)).status).toBe(415);
      expect((await send(method, path, { 'content-type': 'application/x-www-form-urlencoded' }, service)).status).toBe(415);
    },
  );

  it('and broken JSON is answered in words', async () => {
    const { send } = setup();
    for (const body of ['{', 'null', '[]']) expect((await send('POST', '/api/services', { 'content-type': 'application/json; charset=utf-8' }, body)).status).toBe(400);
  });
});

describe('a website that points its own name here (DNS rebinding)', () => {
  // What a browser sends then: to it, the page and HomeLabHome are one site.
  const rebound = { host: 'evil.example.com:7171', origin: 'http://evil.example.com:7171', 'sec-fetch-site': 'same-origin' };

  it('gets nothing, and is told what to set if the name is yours', async () => {
    const { store, send } = setup();
    const before = JSON.stringify(store.board);
    const tries = [send('GET', '/api/backup', rebound), send('GET', '/api/state', rebound), send('GET', '/', rebound), send('PUT', '/api/board', { ...rebound, ...json }, '{"name":"Hacked"}')];
    expect((await Promise.all(tries)).map((r) => r.status)).toEqual([403, 403, 403, 403]);
    expect(await (await send('GET', '/', rebound)).text()).toContain('ALLOWED_HOSTS to evil.example.com');
    expect(JSON.stringify(store.board)).toBe(before);
  });

  it('is let in by ALLOWED_HOSTS', async () => {
    expect((await setup(['evil.example.com']).send('GET', '/api/state', rebound)).status).toBe(200);
  });

  it.each(['192.0.2.5:7171', '[2001:db8::1]:7171', 'localhost:5173', 'nas', 'nas:7171', 'home.example.lan', 'NAS.local.', 'x.home.arpa:80', undefined])('knows %s', (host) => {
    expect(isKnownHost(host)).toBe(true);
  });

  it.each(['example.com', 'lan.example.com', '192.0.2.5.example.com', 'home.lan.example.com', '', 'a b'])('doesn\'t know "%s"', (host) => {
    expect(isKnownHost(host)).toBe(false);
  });

  it('takes a name, or all under one', () => {
    expect(isKnownHost('a.example.com:443', ['*.example.com'])).toBe(true);
    expect(isKnownHost('example.com', ['*.example.com'])).toBe(false);
    expect(isKnownHost('badexample.com', ['*.example.com'])).toBe(false);
    expect(isKnownHost('a.example.com', ['example.com'])).toBe(false);
    expect(isKnownHost('anything.example.com', ['*'])).toBe(true);
  });
});

describe('what it takes and gives', () => {
  it('stops a large body', async () => {
    const { send } = setup();
    const image = new FormData();
    image.append('file', new File([new Uint8Array(3 * 1024 * 1024)], 'x.png'));
    const res = await send('POST', '/api/uploads', {}, image);
    expect([res.status, (await res.json()).error]).toEqual([413, 'That image is over 2 MB.']);
    expect((await send('POST', '/api/services', json, JSON.stringify({ name: 'x'.repeat(1024 * 1024) }))).status).toBe(413);
    // A backup may be larger than either.
    expect((await send('POST', '/api/restore', json, JSON.stringify({ x: 'x'.repeat(3 * 1024 * 1024) }))).status).toBe(400);
  });

  it('keeps the page out of another site\'s frame', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hlh-client-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    const res = await setup(undefined, dir).send('GET', '/', {});
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
  });
});
