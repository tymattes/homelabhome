// A service with no page to open (`page: false`): what the file keeps, and that nothing on
// its tile is a link while its status is still shown.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LiveTile } from '../src/client/components/LiveTile';
import { ServiceTile } from '../src/client/components/ServiceTile';
import { searchBoard } from '../src/client/search';
import { makeBackup, planRestore } from '../src/server/backup';
import { parseBoard, Store } from '../src/server/store';
import { withAgents } from '../src/shared/hosts';
import type { AppState, BoardView, CheckResult, ServiceInput, ServiceView } from '../src/shared/types';

const YAML = `name: Test
hosts:
  - { name: Mini PC, address: 192.0.2.11 }
  - { name: NAS, address: 192.0.2.10 }
sections:
  - name: Network
    services:
      - { name: Caddy, url: "http://192.0.2.11", secondary: "http://caddy.example.lan", page: false, also: [NAS] }
      - { name: Grafana, url: "http://192.0.2.11:3000" }
`;
const viewOf = (text = YAML) => parseBoard(text) as unknown as BoardView;
const store = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'hlh-page-')), 'services.yaml');
  writeFileSync(path, YAML);
  return { s: new Store(path), again: () => parseBoard(readFileSync(path, 'utf8')).sections[0].services };
};
const input = (over: Partial<ServiceInput> = {}): ServiceInput => ({ name: 'Caddy', url: 'http://192.0.2.11', section: 'Network', ...over });
const logo = { src: null, source: 'monogram' as const };

describe('page: in services.yaml', () => {
  it('reads false, and no, as no page; anything else has one', () => {
    const pageOf = (written: string) => parseBoard(YAML.replace('page: false', `page: ${written}`)).sections[0].services[0].page;
    expect(['false', 'no', '"No"'].map(pageOf)).toEqual([false, false, false]);
    expect(['true', 'yes', '""', '0'].map(pageOf)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('stays when the form does not send it, and goes when it is unticked', () => {
    const { s, again } = store();
    s.update('caddy', input());
    expect(again()[0].page).toBe(false);
    s.update('caddy', input({ page: true }));
    expect(again()[0]).not.toHaveProperty('page');
    s.add(input({ name: 'Traefik', page: false }));
    expect(again()[2]).toMatchObject({ name: 'Traefik', page: false });
  });

  it('comes through a backup and a restore', () => {
    const { s } = store();
    expect(planRestore(JSON.stringify(makeBackup(s.board, tmpdir())), s.board, tmpdir()).board).toEqual(s.board);
  });
});

describe('its tile', () => {
  const board = viewOf();
  board.addresses = 'both';
  const caddy: ServiceView = { ...board.sections[0].services[0], resolvedLogo: logo };
  const draw = (svc: ServiceView, status: Record<string, CheckResult>, editing = false) =>
    renderToStaticMarkup(createElement(ServiceTile, { svc, state: { board, status, live: {} } as AppState, integrations: [], narrow: false, columns: 3, editing }));

  it('has nothing to click, and still says whether it is up', () => {
    const up = draw(caddy, { 'http://192.0.2.11': 'up' });
    expect(up).not.toContain('<a');
    expect(up).toContain('aria-label="Caddy, no page, up"');
    expect(up).toContain('dot up');
    expect(draw(caddy, { 'http://192.0.2.11': 'down', 'http://caddy.example.lan': 'down' })).toContain('no reply');
    expect(draw(caddy, { 'http://192.0.2.11': 'down', 'http://caddy.example.lan': 'up' })).not.toContain('2nd address');
  });

  it('is edited as any other, and one with a page is still a link', () => {
    expect(draw(caddy, {}, true)).toContain('aria-label="Edit Caddy, no page"');
    expect(draw({ ...caddy, page: undefined }, {})).toContain('href="http://192.0.2.11"');
  });

  it('opens nothing from its tile on another host', () => {
    const agent = withAgents([caddy], board.hosts!)[1];
    expect(agent.agent?.host).toBe('NAS');
    expect(draw(agent, {})).not.toContain('<a');
  });

  it('is not a link with live data either', () => {
    const view = { summary: () => 'fine', Body: () => null };
    const live = (url?: string) => renderToStaticMarkup(createElement(LiveTile, { view, data: {}, size: 'small', serviceId: 'x', name: 'X', url, logo, status: 'up' }));
    expect(live()).not.toContain('<a');
    expect(live()).toContain('aria-label="X, up: fine"');
    expect(live('http://192.0.2.11')).toContain('aria-label="Open X, up: fine"');
  });

  it('is found by what it says', () => {
    expect([...(searchBoard(board, 'no page') ?? [])]).toContain('caddy');
    expect([...(searchBoard(board, 'no page') ?? [])]).not.toContain('grafana');
  });
});
