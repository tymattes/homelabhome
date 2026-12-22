// Requests another website could make through the browser of someone on the network.

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app';
import { LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { Store } from '../src/server/store';

const HOST = '192.0.2.5:7171';
const live = new LiveRunner([]);
afterEach(() => live.stop());

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'hlh-guard-'));
  writeFileSync(join(dir, 'services.yaml'), 'name: Lab\nsections:\n  - name: A\n    services:\n      - { name: X, url: "http://192.0.2.1" }\n');
  const logos = new LogoResolver(dir);
  logos.resolve = async () => ({ src: null, source: 'monogram' });
  const store = new Store(join(dir, 'services.yaml'));
  const app = createApp({ store, monitor: new StatusMonitor(), logos, live, modules: [] });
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
