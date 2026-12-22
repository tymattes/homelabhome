// Hosts: where each service is placed, how hand edits that don't add up are read around,
// and what the Hosts window's changes write to services.yaml.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { pickOf } from '../src/client/components/HostsWindow';
import { ServiceForm } from '../src/client/components/ServiceForm';
import { createApp } from '../src/server/app';
import { makeBackup, OLD_BACKUP_FORMATS, planRestore } from '../src/server/backup';
import { LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { SEED_YAML } from '../src/server/seed';
import { StatusMonitor } from '../src/server/status';
import { boardDoc, parseBoard, Store } from '../src/server/store';
import { automaticPlace, groupByHost, hostDrop, hostnameOf, hostRows, moveHost, placeName, placeOf, stepHost, withinHost, type HostGroup, type Placeable } from '../src/shared/hosts';
import type { Board, Host, ServiceView } from '../src/shared/types';

const HOSTS: Host[] = [
  { name: 'NAS', address: '192.0.2.10' },
  { name: 'Apps', in: 'NAS' },
  { name: 'Stacks', in: 'Apps' },
  { name: 'Pi', address: 'pi.example.lan' },
];
const svc = (over: Partial<Placeable> & { name?: string } = {}): Placeable & { name: string } => ({ name: 'S', kind: 'tracked', url: 'http://192.0.2.10:8096', ...over });
const place = (over: Partial<Placeable>, hosts = HOSTS) => placeName(placeOf(svc(over), hosts));

describe('placing a service', () => {
  it('puts it on the host it names', () => {
    expect(place({ host: 'Stacks' })).toBe('Stacks');
    expect(place({ host: 'Pi', kind: 'external' })).toBe('Pi');
  });

  it('ignores a host that is not there', () => {
    expect(place({ host: 'Gone' })).toBe('NAS');
    expect(place({ host: 'Gone', url: 'http://192.0.2.99' })).toBe('Unplaced');
  });

  it('puts an external service off the network, whatever its address', () => {
    expect(place({ kind: 'external' })).toBe('Off network');
    expect(place({ kind: 'shut-down' })).toBe('NAS');
  });

  it('goes by either address, in either order', () => {
    expect(place({ url: 'https://jellyfin.example.lan', direct: 'http://192.0.2.10:8096' })).toBe('NAS');
    expect(place({ url: 'http://192.0.2.10:8096', direct: 'https://jellyfin.example.lan' })).toBe('NAS');
    expect(place({ url: 'http://192.0.2.10', direct: 'http://192.0.2.77:80' })).toBe('NAS');
    expect(place({ url: 'https://jellyfin.example.lan', direct: 'http://192.0.2.77' })).toBe('Unplaced');
  });

  it('takes an IP over a name, then the secondary, when both are hosts', () => {
    // A name behind a proxy may be the proxy's machine; the IP is the app's.
    expect(place({ url: 'http://192.0.2.10', direct: 'https://pi.example.lan' })).toBe('NAS');
    expect(place({ url: 'https://pi.example.lan', direct: 'http://192.0.2.10' })).toBe('NAS');
    expect(place({ url: 'http://192.0.2.10', direct: 'http://192.0.2.11' }, [{ name: 'A', address: '192.0.2.10' }, { name: 'B', address: '192.0.2.11' }])).toBe('B');
  });

  it('reads a name with a port and a path', () => {
    expect(place({ url: 'https://PI.example.lan:9443/admin' })).toBe('Pi');
  });

  it('matches whole hostnames, never part of one, and never looks one up', () => {
    expect(place({ url: 'http://192.0.2.1' })).toBe('Unplaced');
    expect(place({ url: 'http://192.0.2.100' })).toBe('Unplaced');
    expect(place({ url: 'http://app.pi.example.lan' })).toBe('Unplaced');
  });

  it('takes the first of two hosts at one address, and nothing at all from an unreadable one', () => {
    const twins = [{ name: 'A', address: '192.0.2.10' }, { name: 'B', address: '192.0.2.10' }];
    expect(place({}, twins)).toBe('A');
    expect(place({ url: 'not an address' }, [{ name: 'A', address: 'also not one' }, { name: 'B' }])).toBe('Unplaced');
  });

  it('reads a hostname out of whatever was typed', () => {
    expect(hostnameOf('192.0.2.10')).toBe('192.0.2.10');
    expect(hostnameOf('http://NAS.example.lan:8080/x')).toBe('nas.example.lan');
    expect(hostnameOf('nas.example.lan:8080')).toBe('nas.example.lan');
    expect(hostnameOf('2001:db8::1')).toBe(hostnameOf('http://[2001:DB8::1]:80'));
    expect(hostnameOf('two words')).toBeNull();
    expect(hostnameOf('')).toBeNull();
  });
});

const shape = (g: HostGroup<{ name: string }>): unknown => [g.name, g.services.map((s) => s.name), ...(g.boxes.length ? [g.boxes.map(shape)] : [])];

describe('the cards of the Hosts view', () => {
  it('nests the boxes, hides what is empty and keeps a parent for its boxes', () => {
    const groups = groupByHost(HOSTS, [svc({ name: 'Deep', host: 'Stacks' }), svc({ name: 'Lost', url: 'http://192.0.2.99' }), svc({ name: 'Cloud', kind: 'external' })]);
    expect(groups.map(shape)).toEqual([
      ['NAS', [], [['Apps', [], [['Stacks', ['Deep']]]]]],
      ['Off network', ['Cloud']],
      ['Unplaced', ['Lost']],
    ]);
    expect(groups.map((g) => !!g.host)).toEqual([true, false, false]);
  });

  it('draws every host once when a parent is unknown or the parents go round in a loop', () => {
    const odd: Host[] = [{ name: 'A', in: 'C' }, { name: 'B', in: 'A' }, { name: 'C', in: 'B' }, { name: 'Self', in: 'Self' }, { name: 'Orphan', in: 'Nowhere' }, { name: 'D', in: 'B' }];
    expect(hostRows(odd).map((r) => [r.host.name, r.depth])).toEqual([['A', 0], ['B', 1], ['C', 2], ['D', 2], ['Self', 0], ['Orphan', 0]]);
    const services = odd.map((h) => svc({ name: `on ${h.name}`, host: h.name }));
    const names = (gs: HostGroup<{ name: string }>[]): string[] => gs.flatMap((g) => [...g.services.map((s) => s.name), ...names(g.boxes)]);
    expect(names(groupByHost(odd, services)).sort()).toEqual(services.map((s) => s.name).sort());
  });

  it('places the demo board as designed', () => {
    const board = parseBoard(SEED_YAML);
    const at = Object.fromEntries(board.sections.flatMap((s) => s.services).map((s) => [s.name, placeName(placeOf(s, board.hosts!))]));
    expect(at).toMatchObject({ TrueNAS: 'NAS', 'Uptime Kuma': 'NAS', Jellyfin: 'TrueNAS apps', Gitea: 'Portainer', Grafana: 'Mini PC', 'Pi-hole': 'DNS Pi 1', 'UniFi OS': 'Router', 'Node-RED': 'Home Pi', 'Garage door': 'Devices', Tailscale: 'Off network' });
    expect(Object.values(at)).not.toContain('Unplaced');
  });
});

describe('reordering hosts', () => {
  const names = (hosts: Host[]) => hosts.map((h) => h.name);

  it('moves a machine with its boxes', () => {
    expect(names(moveHost(HOSTS, 'NAS', { target: 'Pi', after: true }))).toEqual(['Pi', 'NAS', 'Apps', 'Stacks']);
    expect(names(moveHost(HOSTS, 'Pi', { target: 'NAS', after: false }))).toEqual(['Pi', 'NAS', 'Apps', 'Stacks']);
    expect(moveHost(HOSTS, 'Pi', { target: 'NAS', after: true })).toBe(HOSTS);
  });

  it('counts a row inside a neighbour as that neighbour, and never changes a parent', () => {
    expect(hostDrop(HOSTS, 'Pi', 'Stacks', false)).toEqual({ target: 'NAS', after: true });
    expect(hostDrop(HOSTS, 'Apps', 'Pi', true)).toBeNull();
    expect(hostDrop(HOSTS, 'NAS', 'Apps', true)).toBeNull();
  });

  it('steps one place among the hosts beside it, and stops at the ends', () => {
    expect(names(stepHost(HOSTS, 'Pi', -1))).toEqual(['Pi', 'NAS', 'Apps', 'Stacks']);
    expect(stepHost(HOSTS, 'Pi', 1)).toBe(HOSTS);
    expect(stepHost(HOSTS, 'Apps', -1)).toBe(HOSTS);
  });
});

const YAML_BOARD = `# by hand
name: Test Lab
hosts:
  - name: NAS
    address: 192.0.2.10
    detail: 4-bay
  - name: Apps
    in: NAS
  - name: Stacks
    in: Apps
sections:
  - name: Tools
    services:
      - name: Jellyfin
        url: http://192.0.2.10:8096
        host: Apps
      - name: Gitea
        url: http://git.example.lan
        host: Stacks
      - name: Kuma
        url: http://192.0.2.10:3001
`;

function setup(yaml = YAML_BOARD) {
  const dir = mkdtempSync(join(tmpdir(), 'hlh-hosts-'));
  writeFileSync(join(dir, 'services.yaml'), yaml);
  const logos = new LogoResolver(dir);
  // Keep the tests off the network: finding logos is not what is tested here.
  logos.resolve = async () => ({ src: null, source: 'monogram' });
  const store = new Store(join(dir, 'services.yaml'));
  const app = createApp({ store, monitor: new StatusMonitor(), logos, live: new LiveRunner([]), modules: [] });
  return { store, app, logos, text: () => readFileSync(store.path, 'utf8') };
}
const hostOf = (board: Board) => Object.fromEntries(board.sections.flatMap((s) => s.services).map((s) => [s.name, s.host]));

describe('hosts in services.yaml', () => {
  it('leaves a file with no hosts as it was', () => {
    const plain = YAML_BOARD.replace(/hosts:[\s\S]*?(?=sections:)/, '').replace(/ +host: .*\n/g, '');
    const { store, text } = setup(plain);
    expect(store.board).not.toHaveProperty('hosts');
    store.rename('Test Lab');
    expect(text()).toBe(plain);
  });

  it('reads hand edits that do not add up, and writes them back', () => {
    const b = parseBoard(`hosts:
  - Just a name
  - { name: Twin, address: 192.0.2.5 }
  - { name: Twin, address: 192.0.2.6, detail: the second }
  - { name: Lost, in: Nowhere }
  - { detail: nameless }
  - 7
  -
sections:
  - { name: A, services: [{ name: X, url: http://x, host: Nobody }] }
`);
    expect(b.hosts).toEqual([{ name: 'Just a name' }, { name: 'Twin', address: '192.0.2.5', detail: 'the second' }, { name: 'Lost', in: 'Nowhere' }, { name: '7' }]);
    expect(parseBoard(YAML.stringify(boardDoc(b)))).toEqual(b);
    expect(boardDoc(b).sections[0].services[0]).toMatchObject({ host: 'Nobody' });
    for (const hosts of ['nonsense', '{ a: 1 }', '[]', '']) expect(parseBoard(`hosts: ${hosts}\nsections: []\n`).hosts).toBeUndefined();
  });

  it('keeps hosts through the form, a layout change and a rename', () => {
    const { store, text } = setup();
    const hosts = structuredClone(store.board.hosts);
    store.update('jellyfin', { name: 'Jellyfin', url: 'http://192.0.2.10:8096', section: 'Tools', host: 'Stacks' });
    store.layout({ sections: [{ name: 'Tools', ids: ['kuma', 'gitea', 'jellyfin'], lane: 1 }] });
    store.rename('Other');
    expect(store.board.hosts).toEqual(hosts);
    expect(hostOf(store.board)).toEqual({ Kuma: undefined, Gitea: 'Stacks', Jellyfin: 'Stacks' });
    expect(text().startsWith('# by hand\n')).toBe(true);
    // Automatic is the service with no host of its own.
    store.update('jellyfin', { name: 'Jellyfin', url: 'http://192.0.2.10:8096', section: 'Tools' });
    expect(hostOf(store.board).Jellyfin).toBeUndefined();
    expect(() => store.add({ name: 'N', url: 'http://n', section: 'Tools', host: 'Gone' })).toThrow('There is no host called "Gone"');
  });

  it('goes into a backup and comes back; a backup from before hosts restores without any', () => {
    const { store, logos } = setup();
    const backup = makeBackup(store.board, logos.dir);
    const plan = planRestore(JSON.stringify(backup), store.board, logos.dir);
    expect(plan.board).toEqual(store.board);
    expect(plan.summary.file.hosts).toBe(3);
    const { hosts: _none, ...board } = backup.board;
    const old = planRestore(JSON.stringify({ ...backup, format: OLD_BACKUP_FORMATS[0], board }), store.board, logos.dir);
    expect(old.board.hosts).toBeUndefined();
    expect(old.summary).toMatchObject({ now: { hosts: 3 }, file: { hosts: 0, services: 3 }, problems: [] });
  });
});

describe('the Hosts window’s changes', () => {
  const send = (app: ReturnType<typeof setup>['app'], method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

  it('adds a host with what runs on it, and shows it to the page', async () => {
    const { store, app } = setup();
    const res = await send(app, 'POST', '/api/hosts', { name: ' Mini  PC ', address: 'http://192.0.2.11:3000/x', detail: 'Debian', in: '', tick: ['kuma'] });
    expect(res.status).toBe(201);
    expect(((await res.json()) as { board: Board }).board.hosts!.at(-1)).toEqual({ name: 'Mini PC', address: '192.0.2.11', detail: 'Debian' });
    expect(hostOf(store.board).Kuma).toBe('Mini PC');
  });

  it('renames a host for the services and hosts that name it, and unticks back to automatic', async () => {
    const { store, app } = setup();
    expect((await send(app, 'PUT', '/api/hosts?name=Apps', { name: 'a/b ..', in: 'NAS' })).status).toBe(200);
    expect(hostRows(store.board.hosts!).map((r) => r.path.join('>'))).toEqual(['NAS', 'NAS>a/b ..', 'NAS>a/b ..>Stacks']);
    expect(hostOf(store.board).Jellyfin).toBe('a/b ..');
    expect((await send(app, 'PUT', `/api/hosts?name=${encodeURIComponent('a/b ..')}`, { name: 'a/b ..', in: 'NAS', untick: ['jellyfin'] })).status).toBe(200);
    expect(hostOf(store.board)).toEqual({ Jellyfin: undefined, Gitea: 'Stacks', Kuma: undefined });
  });

  it('removes a host: its services go back to automatic and its boxes move up', async () => {
    const { store, app } = setup();
    await send(app, 'DELETE', '/api/hosts?name=Apps');
    expect(store.board.hosts).toEqual([{ name: 'NAS', address: '192.0.2.10', detail: '4-bay' }, { name: 'Stacks', in: 'NAS' }]);
    expect(hostOf(store.board)).toEqual({ Jellyfin: undefined, Gitea: 'Stacks', Kuma: undefined });
    await send(app, 'DELETE', '/api/hosts?name=NAS');
    await send(app, 'DELETE', '/api/hosts?name=Stacks');
    expect(store.board.hosts).toBeUndefined();
    expect(store.board.sections[0].services).toHaveLength(3);
  });

  it('refuses a blank, taken or unreadable value, and a host inside itself', async () => {
    const { store, app, text } = setup();
    const before = text();
    const bad: [string, string, unknown, RegExp][] = [
      ['POST', '/api/hosts', { name: '  ' }, /name is needed/],
      ['POST', '/api/hosts', { name: 'NAS' }, /already a host called "NAS"/],
      ['POST', '/api/hosts', { name: 'x'.repeat(61) }, /at most 60/],
      ['POST', '/api/hosts', { name: 'X', address: 'two words' }, /not an IP address/],
      ['POST', '/api/hosts', { name: 'X', in: 'Gone' }, /no host called "Gone"/],
      ['PUT', '/api/hosts?name=NAS', { name: 'NAS', in: 'NAS' }, /inside itself/],
      ['PUT', '/api/hosts?name=NAS', { name: 'NAS', in: 'Stacks' }, /inside Stacks/],
      ['PUT', '/api/hosts?name=Gone', { name: 'Gone' }, /no longer there/],
      ['DELETE', '/api/hosts?name=Gone', undefined, /no longer there/],
      ['PUT', '/api/hosts/order', { names: 'NAS' }, /list of host names/],
    ];
    for (const [method, path, body, error] of bad) {
      const res = await send(app, method, path, body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toMatch(error);
    }
    expect(text()).toBe(before);
    expect(store.board.hosts).toHaveLength(3);
  });

  it('saves an order, with a host the page did not know of last', async () => {
    const { store, app } = setup();
    await send(app, 'PUT', '/api/hosts/order', { names: ['Stacks', 'NAS'] });
    expect(store.board.hosts!.map((h) => h.name)).toEqual(['Stacks', 'NAS', 'Apps']);
  });
});

describe('the forms', () => {
  const view = (over: Partial<ServiceView>): ServiceView => ({ id: 's', name: 'S', kind: 'tracked', url: 'http://192.0.2.10:1', resolvedLogo: { src: null, source: 'monogram' }, ...over });

  it('says when unticking would bring a service straight back', () => {
    // On NAS by its address alone, or by name and by address: either way it returns.
    for (const s of [view({}), view({ host: 'NAS' })]) {
      expect(pickOf(s, HOSTS, 'NAS', undefined)).toEqual({ here: true, where: '', returns: false });
      expect(pickOf(s, HOSTS, 'NAS', false)).toEqual({ here: false, where: '', returns: true });
    }
    expect(pickOf(view({ host: 'Apps' }), HOSTS, 'Apps', false)).toEqual({ here: false, where: 'Automatic', returns: false });
    expect(pickOf(view({ host: 'Apps' }), HOSTS, 'Pi', undefined)).toEqual({ here: false, where: 'Apps', returns: false });
    // At NAS's address but put in a box: it is in the box, ticked and unticked again or not.
    for (const flip of [undefined, false]) expect(pickOf(view({ host: 'Apps' }), HOSTS, 'NAS', flip)).toEqual({ here: false, where: 'Apps', returns: false });
    expect(pickOf(view({ kind: 'external' }), HOSTS, 'NAS', undefined).where).toBe('Off network');
  });

  it('offers Runs on, with Automatic naming the match', () => {
    const form = (hosts: Host[], service: ServiceView) =>
      renderToStaticMarkup(createElement(ServiceForm, { service, section: 'A', sections: ['A'], hosts, integrations: [], status: 'up', onClose: () => {}, onSaved: () => {} }));
    const html = form(HOSTS, view({ host: 'Stacks' }));
    expect(html).toContain('Automatic: NAS');
    expect(html).toMatch(/<option value="Stacks" selected="">NAS › Apps › Stacks<\/option>/);
    expect(form(HOSTS, view({ host: 'Gone' }))).toContain('Gone (no such host)');
    expect(form([], view({}))).not.toContain('Runs on');
    expect(placeName(automaticPlace(view({ url: 'http://x' }), HOSTS))).toBe('Unplaced');
  });

  it('knows what a host can’t go inside', () => {
    expect([...withinHost(HOSTS, 'NAS')]).toEqual(['NAS', 'Apps', 'Stacks']);
  });
});
