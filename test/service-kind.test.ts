// What a service is: tracked, stopped (kind shut-down) or external. Old files, which had only
// `check: false`, load into it; each kind saves and reads back; only tracked ones are
// requested; and the form and the tile offer and show each one.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { statusOf } from '../src/client/components/Board';
import { KIND_CHOICES, previewStatusFor, ServiceForm } from '../src/client/components/ServiceForm';
import { Tile } from '../src/client/components/Tile';
import { createApp } from '../src/server/app';
import { makeBackup } from '../src/server/backup';
import type { IntegrationModule } from '../src/server/integrations/types';
import { LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { kindOf, parseBoard, Store } from '../src/server/store';
import type { ServiceKind, ServiceView, Status } from '../src/shared/types';

const OLD_YAML = `name: Old Lab
sections:
  - name: Network
    services:
      - name: Router
        url: https://192.0.2.1
      - name: Cloud admin
        url: https://admin.example.com
        check: false
      - name: Still on
        url: http://192.0.2.5
        check: true
`;

/** A monitor that records what it is asked to check, and checks nothing. */
class RecordingMonitor extends StatusMonitor {
  asked: string[] = [];
  override setUrls(urls: Iterable<string>) {
    this.asked = [...urls];
    super.setUrls(this.asked);
  }
}

function setup(yaml = OLD_YAML, modules: IntegrationModule[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'hlh-kind-'));
  writeFileSync(join(dir, 'services.yaml'), yaml);
  const logos = new LogoResolver(dir);
  // Keep the tests off the network: finding logos is not what is tested here.
  logos.resolve = async () => ({ src: null, source: 'monogram' });
  const store = new Store(join(dir, 'services.yaml'));
  const monitor = new RecordingMonitor();
  const live = new LiveRunner(modules);
  const app = createApp({ store, monitor, logos, live, modules });
  return { dir, store, monitor, live, app, logos };
}

const kinds = (store: Store) => Object.fromEntries(store.board.sections.flatMap((s) => s.services).map((s) => [s.name, s.kind]));
const json = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** How a HomeLabHome from before kinds read a service: checked unless `check: false`. */
const oldReaderChecks = (text: string) =>
  Object.fromEntries(
    (YAML.parse(text).sections as { services: { name: string; check?: unknown }[] }[]).flatMap((s) => s.services.map((v) => [v.name, v.check !== false])),
  );

describe('loading files from before kinds', () => {
  it('reads check: false as external, and anything else as tracked', () => {
    expect(kinds(setup().store)).toEqual({ Router: 'tracked', 'Cloud admin': 'external', 'Still on': 'tracked' });
  });

  it('lets kind: win over check:, and ignores a kind it does not know', () => {
    expect(kindOf({ kind: 'shut-down', check: false })).toBe('shut-down');
    expect(kindOf({ kind: 'tracked', check: false })).toBe('tracked');
    expect(kindOf({ kind: 'external' })).toBe('external');
    expect(kindOf({ kind: 'asleep', check: false })).toBe('external');
    expect(kindOf({ kind: 'asleep' })).toBe('tracked');
    expect(kindOf({})).toBe('tracked');
  });

  it('restores a homelabhome-backup made before kinds, check: false as external', async () => {
    const { app, store } = setup('name: Empty\nsections: []\n');
    const backup = { format: 'homelabhome-backup', version: 1, exportedAt: '2026-12-01T00:00:00.000Z', board: YAML.parse(OLD_YAML), uploads: {} };
    const res = await app.request('/api/restore', json(backup));
    expect(res.status).toBe(200);
    expect(kinds(store)).toEqual({ Router: 'tracked', 'Cloud admin': 'external', 'Still on': 'tracked' });
  });

  it('restores an old stackwatch-backup, check: false as external', async () => {
    const { app, store } = setup('name: Empty\nsections: []\n');
    const backup = { format: 'stackwatch-backup', version: 1, exportedAt: '2026-11-01T00:00:00.000Z', board: YAML.parse(OLD_YAML), uploads: {} };
    const res = await app.request('/api/restore', json(backup));
    expect(res.status).toBe(200);
    expect(kinds(store)).toEqual({ Router: 'tracked', 'Cloud admin': 'external', 'Still on': 'tracked' });
  });
});

describe('saving each kind', () => {
  const each: ServiceKind[] = ['tracked', 'shut-down', 'external'];

  it('writes kind: only when it is not tracked, with check: false beside it, and reads it back', () => {
    const { store } = setup('name: Lab\nsections: []\n');
    for (const kind of each) store.add({ name: `S ${kind}`, url: `http://192.0.2.${each.indexOf(kind) + 10}`, kind, section: 'Lab' });
    const text = readFileSync(store.path, 'utf8');
    const written = YAML.parse(text).sections[0].services;
    expect(written[0]).toEqual({ name: 'S tracked', url: 'http://192.0.2.10' });
    expect(written[1]).toMatchObject({ check: false, kind: 'stopped' });
    expect(written[2]).toMatchObject({ check: false, kind: 'external' });
    expect(kinds(store)).toEqual({ 'S tracked': 'tracked', 'S shut-down': 'shut-down', 'S external': 'external' });
    expect(parseBoard(text).sections[0].services.map((s) => s.kind)).toEqual(each);
  });

  it('keeps a file that an older HomeLabHome reads the same way: only tracked is checked', () => {
    const { store } = setup('name: Lab\nsections: []\n');
    for (const kind of each) store.add({ name: kind, url: 'http://192.0.2.10', kind, section: 'Lab' });
    expect(oldReaderChecks(readFileSync(store.path, 'utf8'))).toEqual({ tracked: true, 'shut-down': false, external: false });
  });

  it('changes kind through the form’s API, and treats an old page’s check: false as external', async () => {
    const { app, store } = setup('name: Lab\nsections: []\n');
    expect((await app.request('/api/services', json({ name: 'NAS', url: '192.0.2.20', kind: 'shut-down', section: 'Lab' }))).status).toBe(201);
    expect((await app.request('/api/services', json({ name: 'Mail', url: 'https://mail.example.com', check: false, section: 'Lab' }))).status).toBe(201);
    expect((await app.request('/api/services', json({ name: 'Plain', url: '192.0.2.21', section: 'Lab' }))).status).toBe(201);
    expect(kinds(store)).toEqual({ NAS: 'shut-down', Mail: 'external', Plain: 'tracked' });

    const put = await app.request('/api/services/nas', { ...json({ name: 'NAS', url: '192.0.2.20', kind: 'tracked', section: 'Lab' }), method: 'PUT' });
    expect(put.status).toBe(200);
    expect(kinds(store).NAS).toBe('tracked');

    const bad = await app.request('/api/services', json({ name: 'Odd', url: '192.0.2.22', kind: 'asleep', section: 'Lab' }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/not a kind of service/);
  });

  it('carries each kind through a backup and a restore', async () => {
    const a = setup('name: Lab\nsections: []\n');
    for (const kind of each) a.store.add({ name: kind, url: 'http://192.0.2.10', kind, section: 'Lab' });
    const file = makeBackup(a.store.board, a.logos.dir);
    const b = setup('name: Empty\nsections: []\n');
    expect((await b.app.request('/api/restore', json(file))).status).toBe(200);
    expect(kinds(b.store)).toEqual({ tracked: 'tracked', 'shut-down': 'shut-down', external: 'external' });
  });
});

describe('what is requested', () => {
  it('passes only tracked services to the StatusMonitor, following edits', () => {
    const { store, monitor } = setup();
    expect(monitor.asked.sort()).toEqual(['http://192.0.2.5', 'https://192.0.2.1']);
    store.update('router', { name: 'Router', url: 'https://192.0.2.1', kind: 'shut-down', section: 'Network' });
    expect(monitor.asked).toEqual(['http://192.0.2.5']);
  });

  it('fetches no live data for a shut-down service', () => {
    let runs = 0;
    const mod: IntegrationModule = {
      id: 'demo',
      name: 'Demo',
      logo: 'demo',
      detect: {},
      pitch: '',
      fields: [],
      tile: { size: 'small' },
      fetch: { intervalSeconds: 60, run: async () => ++runs },
      test: async () => ({ ok: true, version: '1' }),
    };
    const yaml = `name: Lab
sections:
  - name: Lab
    services:
      - { name: Off, url: http://192.0.2.30, kind: shut-down, integration: { type: demo } }
`;
    const { live } = setup(yaml, [mod]);
    live.stop();
    expect(runs).toBe(0);
  });
});

describe('the tile', () => {
  const tile = (status: Status) => renderToStaticMarkup(createElement(Tile, { name: 'NAS', url: 'http://192.0.2.20', logo: { src: null, source: 'monogram' }, status }));

  it('says stopped in words, and is dimmed', () => {
    const html = tile('shut-down');
    expect(html).toContain('class="tile shut-down"');
    expect(html).toMatch(/class="kind-pill shut-down">.*stopped<\/span>/);
    expect(html).toContain('aria-label="Open NAS, stopped"');
    expect(html).not.toMatch(/dot|no-reply/);
  });

  it('marks an external service as external, not dimmed and with no dot', () => {
    const html = tile('external');
    expect(html).toContain('class="tile"');
    expect(html).toMatch(/class="kind-pill external">.*external<\/span>/);
    expect(html).toContain('aria-label="Open NAS, external"');
    expect(html).not.toMatch(/dot|no-reply/);
  });

  it('keeps a tracked tile’s dot and its no reply', () => {
    expect(tile('up')).toContain('class="dot up"');
    expect(tile('checking')).toContain('class="dot checking"');
    expect(tile('down')).toContain('no reply');
    expect(tile('down')).not.toContain('kind-pill');
  });

  it('takes its status from the kind before any check result', () => {
    const results = { 'http://192.0.2.20': 'up' as const };
    expect(statusOf({ kind: 'shut-down', url: 'http://192.0.2.20' }, results)).toBe('shut-down');
    expect(statusOf({ kind: 'external', url: 'http://192.0.2.20' }, results)).toBe('external');
    expect(statusOf({ kind: 'tracked', url: 'http://192.0.2.20' }, results)).toBe('up');
    expect(statusOf({ kind: 'tracked', url: 'http://192.0.2.21' }, results)).toBe('checking');
  });
});

describe('the form', () => {
  const service = (kind: ServiceKind): ServiceView => ({ id: 'nas', name: 'NAS', url: 'http://192.0.2.20', kind, resolvedLogo: { src: null, source: 'monogram' } });
  const form = (svc?: ServiceView, status: Status = 'checking') =>
    renderToStaticMarkup(createElement(ServiceForm, { service: svc, section: 'Lab', sections: ['Lab'], integrations: [], status, onClose: () => {}, onSaved: () => {} }));
  const radios = (html: string) => [...html.matchAll(/<input type="radio" name="kind"[^>]*>/g)].map((m) => ({ value: /value="([^"]+)"/.exec(m[0])![1], checked: m[0].includes('checked=""') }));
  const chosen = (html: string) => radios(html).filter((r) => r.checked).map((r) => r.value);

  it('offers tracked, stopped and external in place of the checkbox, tracked for a new service', () => {
    const html = form();
    expect(html).toContain('<legend>What it is</legend>');
    expect(radios(html).map((r) => r.value)).toEqual(['tracked', 'shut-down', 'external']);
    for (const c of KIND_CHOICES) expect(html).toContain(`<span class="title">${c.title}</span>`);
    // The one box to tick is about its page, not about being checked.
    expect(html.match(/type="checkbox"\/><span><span class="title">[^<]*/g)).toEqual(['type="checkbox"/><span><span class="title">No page to open']);
    expect(html).toContain('<b>Its tile is in Hosts only.</b>');
    expect(chosen(html)).toEqual(['tracked']);
  });

  it('opens an existing service on its own kind, and previews its tile that way', () => {
    for (const kind of ['tracked', 'shut-down', 'external'] as const) expect(chosen(form(service(kind)))).toEqual([kind]);
    expect(form(service('shut-down'))).toContain('class="kind-pill shut-down"');
    expect(form(service('external'))).toContain('class="kind-pill external"');
    expect(form(service('tracked'), 'up')).toContain('class="dot up"');
  });

  it('previews a tracked service as checking until its address has a result', () => {
    const saved = { url: 'http://192.0.2.20' };
    expect(previewStatusFor('tracked', saved, 'http://192.0.2.20', 'up')).toBe('up');
    expect(previewStatusFor('tracked', saved, 'http://192.0.2.99', 'up')).toBe('checking');
    expect(previewStatusFor('tracked', undefined, 'http://192.0.2.20', 'up')).toBe('checking');
    // The app has answered the form, so there is nothing left to wait for.
    expect(previewStatusFor('tracked', undefined, 'http://192.0.2.20', 'checking', '', true)).toBe('up');
    expect(previewStatusFor('external', undefined, 'http://192.0.2.20', 'checking', '', true)).toBe('external');
    expect(previewStatusFor('shut-down', saved, 'http://192.0.2.20', 'up')).toBe('shut-down');
    expect(previewStatusFor('external', undefined, '', 'checking')).toBe('external');
  });
});
