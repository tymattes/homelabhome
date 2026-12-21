import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { matchIntegration } from '../src/shared/integration';
import { createApp } from '../src/server/app';
import type { IntegrationModule } from '../src/server/integrations/types';
import { LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { Store } from '../src/server/store';
import { modules as shipped } from '../src/server/integrations';
import { liveViews } from '../src/client/integrations';

// A module like the first one will be, to show that one drops in without touching anything else.
const fake: IntegrationModule = {
  id: 'jellyfin',
  name: 'Jellyfin',
  logo: 'jellyfin',
  matches: ['jellyfin'],
  pitch: 'Jellyfin can show what is playing.',
  fields: [
    { id: 'apiKey', label: 'API key', kind: 'secret', required: true, hint: 'In Jellyfin: Dashboard, API keys, then +.' },
    { id: 'user', label: 'User', kind: 'text', required: false, hint: '' },
  ],
  tile: { size: 'large' },
  fetch: { intervalSeconds: 10, run: async (ctx) => ({ streams: 1, key: ctx.fields.apiKey.length }) },
  test: async (ctx) => (ctx.fields.apiKey === 'good' ? { ok: true, version: '10.11.5' } : { ok: false, error: 'key refused' }),
};

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'sw-int-'));
  const store = new Store(join(dir, 'services.yaml'));
  const live = new LiveRunner([fake]);
  const app = createApp({ store, monitor: new StatusMonitor(), logos: new LogoResolver(dir), live, modules: [fake] });
  return { store, live, app };
}

describe('the integration contract', () => {
  it('every shipped module has a view under the same id, and the other way round', () => {
    const ids = shipped.map((m) => m.id).sort();
    expect(Object.keys(liveViews).sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every shipped module declares what the form and the board need', () => {
    for (const m of shipped) {
      expect(m.matches.length, m.id).toBeGreaterThan(0);
      expect(['small', 'large'], m.id).toContain(m.tile.size);
      expect(m.fetch.intervalSeconds, m.id).toBeGreaterThanOrEqual(5);
      for (const f of m.fields) expect(f.hint, `${m.id}.${f.id} needs a hint saying where to find it`).not.toBe('');
    }
  });

  it('matches on the service name', () => {
    expect(matchIntegration('Jellyfin', [fake])?.id).toBe('jellyfin');
    expect(matchIntegration('Jellyfin 2', [fake])?.id).toBe('jellyfin');
    expect(matchIntegration('Mealie', [fake])).toBeUndefined();
  });

  it('never sends a secret back to the page, and tests with the saved one', async () => {
    const { app, store, live } = setup();
    store.update('jellyfin', {
      name: 'Jellyfin',
      url: 'http://192.0.2.10:8096',
      kind: 'tracked',
      section: 'Tools',
      integration: { type: 'jellyfin', fields: { apiKey: 'good', user: 'alex' } },
    });
    const state = await (await app.request('/api/state')).json();
    const svc = state.board.sections.flatMap((s: { services: unknown[] }) => s.services).find((s: { id: string }) => s.id === 'jellyfin');
    expect(svc.integration).toEqual({ type: 'jellyfin', fields: { user: 'alex' }, saved: ['apiKey'] });
    expect(JSON.stringify(state)).not.toContain('"good"');

    const test = await app.request('/api/integrations/jellyfin/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: svc.url, fields: { apiKey: '' }, serviceId: 'jellyfin' }),
    });
    expect(await test.json()).toEqual({ ok: true, version: '10.11.5' });

    await new Promise((r) => setTimeout(r, 20));
    expect(live.snapshot().jellyfin).toMatchObject({ ok: true, data: { streams: 1, key: 4 } });
    live.stop();
  });

  it('offers the module through the match endpoint, without its functions', async () => {
    const { app, live } = setup();
    const def = await (await app.request('/api/integrations/match?name=Jellyfin')).json();
    expect(def).toMatchObject({ id: 'jellyfin', tile: { size: 'large' } });
    expect(def.fetch).toBeUndefined();
    expect(await (await app.request('/api/integrations/match?name=Mealie')).json()).toBeNull();
    live.stop();
  });
});
