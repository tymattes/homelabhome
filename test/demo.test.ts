// The first run: knowing the demo board and clearing it, and what the form says before a save.

import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ServiceForm } from '../src/client/components/ServiceForm';
import { createApp } from '../src/server/app';
import { startProblem } from '../src/server/config';
import { hasDemo, withoutDemo } from '../src/server/demo';
import { LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { SEED_YAML } from '../src/server/seed';
import { StatusMonitor } from '../src/server/status';
import { parseBoard, Store } from '../src/server/store';
import { isLoopback } from '../src/shared/reach';

const names = (b: ReturnType<typeof parseBoard>) => b.sections.flatMap((s) => s.services.map((v) => v.name));

function setup(yaml = SEED_YAML) {
  const dir = mkdtempSync(join(tmpdir(), 'hlh-demo-'));
  writeFileSync(join(dir, 'services.yaml'), yaml);
  const logos = new LogoResolver(dir);
  logos.resolve = async () => ({ src: null, source: 'monogram' });
  const store = new Store(join(dir, 'services.yaml'));
  const app = createApp({ store, monitor: new StatusMonitor(), logos, live: new LiveRunner([]), modules: [] });
  return { store, app };
}

describe('the demo board', () => {
  it('is cleared whole, with its hosts and its name', () => {
    const demo = parseBoard(SEED_YAML);
    expect(hasDemo(demo)).toBe(true);
    const board = withoutDemo(demo);
    expect(board).toMatchObject({ name: 'HomeLabHome', sections: [], hosts: [] });
    expect(hasDemo(board)).toBe(false);
  });

  it('is not seen in a board of one’s own that has the same Tailscale link', () => {
    const own = parseBoard('sections:\n  - name: Net\n    services:\n      - { name: Tailscale, url: "https://login.tailscale.com/admin", kind: external }\n');
    expect(hasDemo(own)).toBe(false);
  });

  it('keeps what was added or changed, and the hosts it needs', () => {
    const { store } = setup();
    store.rename('My Lab');
    store.addHost({ name: 'Mine', address: '198.51.100.7' });
    store.add({ name: 'Sonarr', url: 'http://198.51.100.7:8989', section: 'Tools' });
    // On a demo box two deep, so both of those it is inside stay.
    store.add({ name: 'Radarr', url: 'http://198.51.100.8:7878', section: 'Tools', host: 'Portainer' });
    store.update('jellyfin', { name: 'Jellyfin', url: 'http://198.51.100.7:8096', section: 'Tools' });
    const board = withoutDemo(store.board);
    expect(board.name).toBe('My Lab');
    expect(names(board)).toEqual(['Jellyfin', 'Sonarr', 'Radarr']);
    expect(board.hosts!.map((h) => h.name)).toEqual(['NAS', 'TrueNAS apps', 'Portainer', 'Mine']);
  });

  it('goes by DELETE /api/demo, keeping a copy, and once only', async () => {
    const { store, app } = setup();
    const send = async (method: string, path: string) => (await app.request(path, { method, headers: { host: 'h' } })).json();
    expect((await send('GET', '/api/state')).demo).toBe(true);
    const after = await send('DELETE', '/api/demo');
    expect(after.demo).toBeUndefined();
    expect(after.board.sections).toEqual([]);
    const copies = readdirSync(store.snapshotDir);
    expect(copies).toHaveLength(1);
    expect(readFileSync(join(store.snapshotDir, copies[0]), 'utf8')).toBe(SEED_YAML);
    await send('DELETE', '/api/demo');
    expect(readdirSync(store.snapshotDir)).toHaveLength(1);
  });

  it('is not cleared by another site', async () => {
    const { store, app } = setup();
    const res = await app.request('/api/demo', { method: 'DELETE', headers: { host: 'h', origin: 'https://evil.example.com' } });
    expect(res.status).toBe(403);
    expect(hasDemo(store.board)).toBe(true);
  });
});

describe('the form', () => {
  const form = (sections: string[], url = '') =>
    renderToStaticMarkup(
      createElement(ServiceForm, {
        service: url ? { id: 'x', name: 'X', url, kind: 'tracked', resolvedLogo: { src: null, source: 'monogram' } } : undefined,
        sections,
        integrations: [],
        status: 'checking',
        onClose: () => {},
        onSaved: () => {},
      }),
    );

  it('fills in a section on an empty board, so a name and an address are enough', () => {
    expect(form([])).toMatch(/aria-label="New section name"[^>]*value="Services"/);
    expect(form(['Media'])).not.toContain('New section name');
  });

  it('warns about localhost under the address', () => {
    expect(form(['A'], 'http://localhost:8989')).toContain('its own container');
    expect(form(['A'], 'http://192.0.2.10:8989')).not.toContain('its own container');
  });

  it.each(['localhost', 'localhost:7301', 'http://LOCALHOST/x', 'http://app.localhost', '127.0.0.1:80', 'http://[::1]:80', 'tcp://127.0.0.1:1883'])('knows %s is the machine itself', (a) => {
    expect(isLoopback(a)).toBe(true);
  });

  it.each(['', 'http://', '192.0.2.127', 'localhost.example.lan', 'http://mylocalhost', 'http://nas.example.lan/localhost'])('leaves "%s" alone', (a) => {
    expect(isLoopback(a)).toBe(false);
  });
});

describe('a start that fails', () => {
  const denied = (code: string, path?: string) => Object.assign(new Error(`${code}: raw`), { code, path });

  it('says whose the folder has to be', () => {
    const said = startProblem(denied('EACCES', '/data/logos/uploads'), '/data', 1000);
    expect(said).toContain('/data/logos/uploads');
    expect(said).toContain('sudo chown -R 1000 <that folder>');
    expect(startProblem(denied('EROFS', '/data/logos'), '/data', 1000)).toContain('read-only');
  });

  it('leaves any other reason as it is', () => {
    expect(startProblem(new Error('PORT is "x"'), '/data')).toBe('PORT is "x"');
    expect(startProblem(denied('EACCES', '/seed/board.json'), '/data')).toBe('EACCES: raw');
  });
});
