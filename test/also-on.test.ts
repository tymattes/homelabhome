// "Also runs on": a service's agents on other hosts. What the file keeps, where their tiles
// go in the Hosts view, what moving one saves, and what says whether one is up.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { agentStatus } from '../src/client/agents';
import { ServiceTile } from '../src/client/components/ServiceTile';
import { rebaseBoard, savedMoves } from '../src/client/reorder';
import { searchBoard } from '../src/client/search';
import { createApp } from '../src/server/app';
import { makeBackup, planRestore } from '../src/server/backup';
import { LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { boardDoc, parseBoard, Store } from '../src/server/store';
import { agentAddress, dropTile, groupByHost, type HostGroup, type TileDrop } from '../src/shared/hosts';
import type { AppState, BoardView, Host, ServiceInput, ServiceView } from '../src/shared/types';

const YAML = `name: Test
hosts:
  - { name: NAS, address: 192.0.2.10 }
  - { name: Docker Pi, address: 192.0.2.11 }
  - { name: Spare, address: 192.0.2.12 }
sections:
  - name: Tools
    services:
      - name: Dozzle
        url: http://192.0.2.10:8080
        also:
          - { host: Docker Pi, as: log agent, port: 7007 }
          - Spare
      - { name: Pi-hole, url: "http://192.0.2.11" }
`;
const viewOf = (text = YAML) => parseBoard(text) as unknown as BoardView;
const store = (text = YAML) => {
  const path = join(mkdtempSync(join(tmpdir(), 'hlh-also-')), 'services.yaml');
  writeFileSync(path, text);
  return { s: new Store(path), again: () => parseBoard(readFileSync(path, 'utf8')) };
};
const services = (b: { sections: { services: ServiceView[] }[] }) => b.sections.flatMap((s) => s.services);
const tilesOn = (b: BoardView, name: string) => groupByHost(b.hosts ?? [], services(b)).find((g: HostGroup<ServiceView>) => g.name === name)?.services ?? [];
const idsOn = (b: BoardView, name: string) => tilesOn(b, name).map((s) => s.id);
const on = (host: string, target: string | null = null, after = true): TileDrop => ({ at: { at: 'host', name: host }, target, after });
const drop = (b: BoardView, id: string, to: TileDrop): BoardView => ({ ...b, sections: dropTile(b.sections, b.hosts!, id, to) });
const input = (over: Partial<ServiceInput> = {}): ServiceInput => ({ name: 'Dozzle', url: 'http://192.0.2.10:8080', section: 'Tools', ...over });

describe('also: in services.yaml', () => {
  it('reads an entry or just a name, once each, and writes them back', () => {
    const b = parseBoard(YAML);
    const also = [{ host: 'Docker Pi', as: 'log agent', port: 7007 }, { host: 'Spare' }];
    expect(b.sections[0].services[0].also).toEqual(also);
    expect(boardDoc(b).sections[0].services[0]).toMatchObject({ also });
    const odd = parseBoard(YAML.replace('- Spare', '- Docker Pi\n          - { as: nowhere }\n          - 7'));
    expect(odd.sections[0].services[0].also).toEqual([also[0], { host: '7' }]);
  });

  it('comes through a backup and a restore', () => {
    const { s } = store();
    const file = JSON.stringify(makeBackup(s.board, tmpdir()));
    expect(planRestore(file, s.board, tmpdir()).board).toEqual(s.board);
  });

  it('stays when the form does not send it, and goes when it sends none', () => {
    const { s, again } = store();
    s.update('dozzle', input());
    expect(again().sections[0].services[0].also).toHaveLength(2);
    s.update('dozzle', input({ also: [] }));
    expect(again().sections[0].services[0].also).toBeUndefined();
  });

  it('refuses a host that is not there, and leaves out the one the service is on', () => {
    const { s } = store();
    expect(() => s.update('dozzle', input({ also: [{ host: 'Gone' }] }))).toThrow('no host called "Gone"');
    expect(() => s.update('dozzle', input({ also: [{ host: 'Spare', as: 'x'.repeat(25) }] }))).toThrow('at most 24');
    s.update('dozzle', input({ also: [{ host: 'NAS' }, { host: 'Spare' }] }));
    expect(s.board.sections[0].services[0].also).toEqual([{ host: 'Spare' }]);
  });

  it('follows a renamed host, and goes with a removed one', () => {
    const { s } = store();
    s.updateHost('Docker Pi', { name: 'Pi 4', address: '192.0.2.11' });
    expect(s.board.sections[0].services[0].also![0]).toEqual({ host: 'Pi 4', as: 'log agent', port: 7007 });
    s.removeHost('Pi 4');
    expect(s.board.sections[0].services[0].also).toEqual([{ host: 'Spare' }]);
  });
});

describe('its tiles in the Hosts view', () => {
  it('are on each other host, plain, and the service stays where it is', () => {
    const b = viewOf();
    expect(idsOn(b, 'NAS')).toEqual(['dozzle']);
    expect(idsOn(b, 'Docker Pi')).toEqual(['pi-hole', 'dozzle@Docker Pi']);
    expect(tilesOn(b, 'Spare')[0]).toMatchObject({ name: 'Dozzle', agent: { of: 'dozzle', host: 'Spare' }, integration: undefined });
  });

  it('are not drawn on a host that is gone, or the one the service is on', () => {
    const b = viewOf(YAML.replace('- Spare', '- Gone').replace('host: Docker Pi, as', 'host: NAS, as'));
    expect(groupByHost(b.hosts!, services(b)).flatMap((g) => g.services.map((s) => s.id))).toEqual(['dozzle', 'pi-hole']);
  });

  it('are ordered and moved by themselves, and saved', () => {
    const { s, again } = store();
    const now = s.board as unknown as BoardView;
    const first = drop(now, 'dozzle@Docker Pi', on('Docker Pi', 'pi-hole', false));
    expect(idsOn(first, 'Docker Pi')).toEqual(['dozzle@Docker Pi', 'pi-hole']);
    s.layout(savedMoves(now, first)!);
    expect(idsOn(again() as unknown as BoardView, 'Docker Pi')).toEqual(['dozzle@Docker Pi', 'pi-hole']);

    const before = s.board as unknown as BoardView;
    const moved = drop(before, 'dozzle@Docker Pi', on('NAS'));
    // The service itself is there, so its agent can't be.
    expect(moved.sections).toBe(before.sections);
    // Nor where another agent of its is.
    expect(drop(before, 'dozzle@Docker Pi', on('Spare')).sections).toBe(before.sections);
    const { s: t } = store(YAML.replace('          - Spare\n', ''));
    const was = t.board as unknown as BoardView;
    t.layout(savedMoves(was, drop(was, 'dozzle@Docker Pi', on('Spare')))!);
    expect(t.board.sections[0].services[0]).toMatchObject({ also: [{ host: 'Spare', as: 'log agent', port: 7007 }] });
    expect(t.board.sections[0].services[0].host).toBeUndefined();
  });

  it('refuse Off network and Unplaced', () => {
    const b = viewOf();
    for (const at of ['off-network', 'unplaced'] as const) expect(drop(b, 'dozzle@Spare', { at: { at }, target: null, after: true }).sections).toBe(b.sections);
  });

  it('keep a move not saved yet over a change to something else, and lose it to a change of where it runs', () => {
    const base = viewOf();
    const moved = drop(base, 'dozzle@Docker Pi', on('Docker Pi', 'pi-hole', false));
    const other = viewOf(YAML.replace('name: Test', 'name: Other').replace('name: Docker Pi, address', 'name: Pi 4, address').replace('host: Docker Pi,', 'host: Pi 4,'));
    expect(idsOn(rebaseBoard(moved, base, other), 'Pi 4')).toEqual(['dozzle@Pi 4', 'pi-hole']);
    const gone = viewOf(YAML.replace('          - Spare\n', ''));
    expect(services(rebaseBoard(moved, base, gone))[0].also).toEqual(services(gone)[0].also);
  });
});

describe('whether an agent is up', () => {
  const HOSTS: Host[] = [{ name: 'NAS', address: '192.0.2.10' }, { name: 'Apps', in: 'NAS' }, { name: 'Portainer', in: 'Apps' }, { name: 'Bare' }, { name: 'Six', address: '2001:db8::1' }];
  const at = 'tcp://192.0.2.10:7007';

  it('is its port, at its host or the nearest one above with an address', () => {
    expect(agentAddress({ host: 'NAS', port: 7007 }, HOSTS)).toBe(at);
    expect(agentAddress({ host: 'Portainer', port: 7007 }, HOSTS)).toBe(at);
    expect(agentAddress({ host: 'Six', port: 7007 }, HOSTS)).toBe('tcp://[2001:db8::1]:7007');
    for (const none of [{ host: 'NAS' }, { host: 'Bare', port: 7007 }, { host: 'Gone', port: 7007 }]) expect(agentAddress(none, HOSTS)).toBeNull();
  });

  it('is what the check said, and "not checked" with nothing to check', () => {
    const also = { host: 'NAS', port: 7007 };
    expect(agentStatus(also, HOSTS, {})).toBe('checking');
    expect(agentStatus(also, HOSTS, { [at]: 'up' })).toBe('up');
    expect(agentStatus(also, HOSTS, { [at]: 'down' })).toBe('down');
    expect(agentStatus({ host: 'NAS' }, HOSTS, { [at]: 'up' })).toBe('unchecked');
  });

  it('is asked of the server, for an external service too', () => {
    const { s } = store(YAML.replace('url: http://192.0.2.10:8080', 'url: https://example.com\n        kind: external'));
    const monitor = new StatusMonitor();
    let asked: string[] = [];
    monitor.setUrls = (urls) => void (asked = [...urls]);
    const logos = new LogoResolver(mkdtempSync(join(tmpdir(), 'hlh-also-')));
    logos.resolve = async () => ({ src: null, source: 'monogram' });
    createApp({ store: s, monitor, logos, live: new LiveRunner([]), modules: [] });
    expect(asked).toEqual(['http://192.0.2.11', 'tcp://192.0.2.11:7007']);
    s.updateHost('Docker Pi', { name: 'Docker Pi', address: '192.0.2.20' });
    expect(asked).toContain('tcp://192.0.2.20:7007');
  });

  it('takes a port as a number or text, and refuses one that is not', () => {
    const port = (p: string) => parseBoard(YAML.replace('port: 7007', `port: ${p}`)).sections[0].services[0].also![0].port;
    expect(port('"7007"')).toBe(7007);
    for (const bad of ['0', '70000', 'web', '1.5']) expect(port(bad)).toBeUndefined();
    const { s } = store();
    expect(() => s.update('dozzle', input({ also: [{ host: 'Spare', port: 70000 }] }))).toThrow('from 1 to 65535');
  });

  it('is on its tile, which opens the service', () => {
    const board = viewOf();
    for (const s of services(board)) s.resolvedLogo = { src: null, source: 'monogram' };
    const state: AppState = { board, status: { 'tcp://192.0.2.11:7007': 'down' }, live: {} };
    const draw = (host: string) => renderToStaticMarkup(createElement(ServiceTile, { svc: tilesOn(board, host).find((s) => s.agent)!, state, integrations: [], narrow: false, columns: 2 }));
    const down = draw('Docker Pi');
    expect(down).toContain('aria-label="Open Dozzle, log agent, no reply"');
    expect(down).toContain('href="http://192.0.2.10:8080"');
    expect(draw('Spare')).toContain('aria-label="Open Dozzle, agent, not checked"');
  });
});

describe('searching for a host something also runs on', () => {
  it('finds the service, and its tile there', () => {
    expect([...searchBoard(viewOf(), 'spare')!]).toEqual(['dozzle', 'dozzle@Spare']);
    expect([...searchBoard(viewOf(), 'log agent')!]).toEqual(['dozzle', 'dozzle@Docker Pi']);
    expect([...searchBoard(viewOf(), 'dozzle')!]).toEqual(['dozzle', 'dozzle@Docker Pi', 'dozzle@Spare']);
  });
});
