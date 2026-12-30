// Which host each service runs on: what the Hosts view, the form's "Runs on" and the Hosts
// window all go by. Nothing here resolves DNS, on purpose: names behind a reverse proxy
// all point at the proxy, so looking them up would put every service on its machine.

import { appAddresses } from './reach.js';
import type { AlsoOn, Host, ServiceKind } from './types.js';

/** What placement needs to know of a service. */
export interface Placeable {
  kind: ServiceKind;
  url: string;
  direct?: string;
  host?: string;
  hostOrder?: number;
  id?: string;
  also?: AlsoOn[];
  agent?: AlsoOn & { of: string };
}

export type Place = { at: 'host'; name: string } | { at: 'off-network' } | { at: 'unplaced' };

export const OFF_NETWORK = 'Off network';
export const UNPLACED = 'Unplaced';

export const placeName = (p: Place): string => (p.at === 'host' ? p.name : p.at === 'off-network' ? OFF_NETWORK : UNPLACED);

/**
 * The hostname of an address, for comparing: lower case, no scheme, port or path. Takes a
 * bare IP or name (a host's `address`) as well as a URL. Null when it isn't an address.
 */
export function hostnameOf(address: string | undefined): string | null {
  let s = address?.trim();
  if (!s) return null;
  // A bare IPv6 address needs its brackets before URL can read it.
  if (/^[0-9a-f]*:[0-9a-f:.]*:[0-9a-f:.]*$/i.test(s)) s = `[${s}]`;
  try {
    const { hostname } = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`);
    return hostname.toLowerCase().replace(/\.$/, '') || null;
  } catch {
    return null;
  }
}

/** Where a service goes when nobody has said: by what it is, then by whichever of its addresses is a host's. */
export function automaticPlace(svc: Placeable, hosts: Host[]): Place {
  if (svc.kind === 'external') return { at: 'off-network' };
  for (const address of appAddresses(svc)) {
    const at = hostnameOf(address);
    const match = at ? hosts.find((h) => hostnameOf(h.address) === at) : undefined;
    if (match) return { at: 'host', name: match.name };
  }
  return { at: 'unplaced' };
}

/** Where a service goes: its own `host:` when there is such a host, otherwise automatic. */
export function placeOf(svc: Placeable, hosts: Host[]): Place {
  if (svc.host && hosts.some((h) => h.name === svc.host)) return { at: 'host', name: svc.host };
  return automaticPlace(svc, hosts);
}

/**
 * What says whether an agent is up: its port, at its host's address or, for a box with none, that
 * of the nearest host it is inside. Null with no port, or no address to find it at.
 */
export function agentAddress(also: AlsoOn, hosts: Host[]): string | null {
  if (!also.port) return null;
  const path = hostRows(hosts).find((r) => r.host.name === also.host)?.path ?? [];
  const at = path.toReversed().map((name) => hostnameOf(hosts.find((h) => h.name === name)?.address)).find(Boolean);
  return at ? `tcp://${at}:${also.port}` : null;
}

/** An agent tile's id. A service's own never has an @ in it. */
const agentId = (of: string, host: string) => `${of}@${host}`;

/**
 * The services, and after them a tile for each other host one has a part on (`also`): the same
 * service, placed there, and plain. Not where the host is gone, or is the one the service is on.
 */
export function withAgents<S extends Placeable>(services: S[], hosts: Host[]): S[] {
  const agents = services.flatMap((svc) =>
    (svc.also ?? [])
      .filter((a) => hosts.some((h) => h.name === a.host) && !samePlace(placeOf(svc, hosts), { at: 'host', name: a.host }))
      .map((a) => ({ ...svc, id: agentId(svc.id ?? '', a.host), host: a.host, hostOrder: a.hostOrder, also: undefined, integration: undefined, agent: { ...a, of: svc.id ?? '' } })),
  );
  return [...services, ...agents];
}

/** The sections with tiles put on a host and at a place there, by the tile's id: a service's own, or an agent's. */
export function withTilesAt<S extends Placeable & { id: string }, T extends { services: S[] }>(sections: T[], moved: Map<string, Pick<Placeable, 'host' | 'hostOrder'>>): T[] {
  return sections.map((s) => ({
    ...s,
    services: s.services.map((v) => {
      const to = moved.get(v.id);
      const also = v.also?.map((a) => {
        const at = moved.get(agentId(v.id, a.host));
        return at ? { ...a, host: at.host ?? a.host, hostOrder: at.hostOrder } : a;
      });
      const agentMoved = also?.some((a, i) => a !== v.also![i]);
      return to || agentMoved ? { ...v, ...(to && { host: to.host, hostOrder: to.hostOrder }), ...(agentMoved && { also }) } : v;
    }),
  }));
}

/**
 * Each host's parent, by name. A hand edit can name a parent that isn't there, or make a
 * loop: the first leaves the host a machine of its own, and a loop is cut at whichever of
 * its hosts comes first in the list.
 */
export function parentsOf(hosts: Host[]): Map<string, string | null> {
  const names = new Set(hosts.map((h) => h.name));
  const parents = new Map<string, string | null>(hosts.map((h) => [h.name, h.in && names.has(h.in) ? h.in : null]));
  for (const { name } of hosts) {
    const seen = new Set<string>();
    for (let up = parents.get(name) ?? null; up && !seen.has(up); up = parents.get(up) ?? null) {
      if (up === name) {
        parents.set(name, null);
        break;
      }
      seen.add(up);
    }
  }
  return parents;
}

export interface HostRow {
  host: Host;
  parent: string | null;
  /** 0 for a machine, 1 for a box in it, and so on. */
  depth: number;
  /** The names from the machine down to this host. */
  path: string[];
}

/** Every host once, each followed by the boxes inside it; list order otherwise. */
export function hostRows(hosts: Host[]): HostRow[] {
  const parents = parentsOf(hosts);
  const rows: HostRow[] = [];
  const add = (parent: string | null, path: string[]) => {
    for (const host of hosts) {
      if (parents.get(host.name) !== parent) continue;
      const here = [...path, host.name];
      rows.push({ host, parent, depth: path.length, path: here });
      add(host.name, here);
    }
  };
  add(null, []);
  return rows;
}

/** The hosts `name` can't go inside: itself and everything in it. */
export function withinHost(hosts: Host[], name: string): Set<string> {
  return new Set(hostRows(hosts).flatMap((r) => (r.path.includes(name) ? [r.host.name] : [])));
}

/** A host's services in the order they were arranged; one never arranged goes after them, in the board's order. */
const inHostOrder = <S extends Placeable>(services: S[]): S[] => services.toSorted((a, b) => (a.hostOrder ?? Infinity) - (b.hostOrder ?? Infinity) || 0);

export interface HostGroup<S> {
  /** Absent for Off network and Unplaced, which are not hosts and can't be edited. */
  host?: Host;
  name: string;
  at: Place;
  services: S[];
  boxes: HostGroup<S>[];
}

/**
 * The Hosts view's cards, agents' tiles included: machines in list order with their boxes inside them, then Off
 * network and Unplaced. Whatever holds nothing is left out, but a parent stays for its boxes.
 */
export function groupByHost<S extends Placeable>(hosts: Host[], services: S[]): HostGroup<S>[] {
  const on = new Map<string, S[]>(hosts.map((h) => [h.name, []]));
  const off: S[] = [];
  const unplaced: S[] = [];
  for (const svc of withAgents(services, hosts)) {
    const p = placeOf(svc, hosts);
    (p.at === 'host' ? on.get(p.name)! : p.at === 'off-network' ? off : unplaced).push(svc);
  }
  const rows = hostRows(hosts);
  const groupsIn = (parent: string | null): HostGroup<S>[] =>
    rows
      .filter((r) => r.parent === parent)
      .map((r) => ({ host: r.host, name: r.host.name, at: { at: 'host' as const, name: r.host.name }, services: inHostOrder(on.get(r.host.name)!), boxes: groupsIn(r.host.name) }))
      .filter((g) => g.services.length > 0 || g.boxes.length > 0);
  return [
    ...groupsIn(null),
    ...(off.length ? [{ name: OFF_NETWORK, at: { at: 'off-network' as const }, services: inHostOrder(off), boxes: [] }] : []),
    ...(unplaced.length ? [{ name: UNPLACED, at: { at: 'unplaced' as const }, services: inHostOrder(unplaced), boxes: [] }] : []),
  ];
}

/** The line under a host's name: its address and its detail. */
export const hostSub = (h: Host): string => [h.address, h.detail].filter(Boolean).join(' · ');

// ---------------------------------------------------------------- reordering

export interface HostDrop {
  /** The host beside which it lands: always one with the same parent. */
  target: string;
  after: boolean;
}

/**
 * Where dropping `name` on the row of `over` puts it. Reordering never changes what a host
 * is inside (its form does), so a row inside one of its neighbours counts as that
 * neighbour. Null when it can't land there.
 */
export function hostDrop(hosts: Host[], name: string, over: string, after: boolean): HostDrop | null {
  const rows = hostRows(hosts);
  const moving = rows.find((r) => r.host.name === name);
  const target = rows.find((r) => r.host.name === over)?.path[moving?.depth ?? 0];
  if (!moving || !target || target === name) return null;
  if (rows.find((r) => r.host.name === target)!.parent !== moving.parent) return null;
  return { target, after: target === over ? after : true };
}

/** The hosts with `name` moved beside `drop.target`, its boxes with it. The same array when nothing moves. */
export function moveHost(hosts: Host[], name: string, drop: HostDrop): Host[] {
  const rows = hostRows(hosts);
  const inside = rows.filter((r) => r.path.includes(name)).map((r) => r.host);
  const rest = rows.filter((r) => !r.path.includes(name));
  const first = rest.findIndex((r) => r.path.includes(drop.target));
  if (!inside.length || first < 0) return hosts;
  const at = drop.after ? first + rest.filter((r) => r.path.includes(drop.target)).length : first;
  const next = [...rest.slice(0, at).map((r) => r.host), ...inside, ...rest.slice(at).map((r) => r.host)];
  return next.every((h, i) => h === rows[i].host) ? hosts : next;
}

/** One place up (-1) or down (1) among the hosts with the same parent. */
export function stepHost(hosts: Host[], name: string, by: -1 | 1): Host[] {
  const rows = hostRows(hosts);
  const parent = rows.find((r) => r.host.name === name)?.parent;
  const beside = rows.filter((r) => r.parent === parent).map((r) => r.host.name);
  const target = beside[beside.indexOf(name) + by];
  return target ? moveHost(hosts, name, { target, after: by > 0 }) : hosts;
}

/** The hosts with the machines called `names` in that order, in the places those had. Everything else stays put. */
export function orderMachines(hosts: Host[], names: string[]): Host[] {
  const moving = names.flatMap((n) => hosts.find((h) => h.name === n) ?? []);
  const slots = new Set(moving);
  let i = 0;
  return hosts.map((h) => (slots.has(h) ? moving[i++] : h));
}

// ---------------------------------------------------------------- the Hosts view's arrangement

/** The cards column by column, and how many each column has; null when the columns are to be worked out. */
export function arrangedCards<G extends { name: string }>(groups: G[], columns?: string[][]): { groups: G[]; runs: number[] | null } {
  const left = [...groups];
  const lanes = (columns ?? [])
    .map((names) =>
      names.flatMap((n) => {
        const i = left.findIndex((g) => g.name === n);
        return i < 0 ? [] : left.splice(i, 1);
      }),
    )
    .filter((l) => l.length);
  if (!lanes.length) return { groups, runs: null };
  // A card the columns don't name (a host added since) goes last, as a new section does.
  lanes[lanes.length - 1].push(...left);
  return { groups: lanes.flat(), runs: lanes.map((l) => l.length) };
}

/** Where a dragged tile lands: beside another on a host, or after the last one there. */
export interface TileDrop {
  at: Place;
  target: string | null;
  after: boolean;
}

const samePlace = (a: Place, b: Place) => a.at === b.at && placeName(a) === placeName(b);

/**
 * The service, on another host: its `host:` says so, unless its address already does. Null
 * when it can't go there, as only what a service is puts it Off network or leaves it Unplaced.
 */
function putAt<S extends Placeable>(svc: S, hosts: Host[], at: Place): S | null {
  if (samePlace(placeOf(svc, hosts), at)) return svc;
  // An agent is only ever where it was put.
  if (svc.agent) return at.at === 'host' ? { ...svc, host: at.name } : null;
  if (samePlace(automaticPlace(svc, hosts), at)) return { ...svc, host: undefined };
  return at.at === 'host' ? { ...svc, host: at.name } : null;
}

/** The sections with a service moved on the Hosts view. The same array when it can't go there or is there already. */
export function dropTile<S extends Placeable & { id: string }, T extends { services: S[] }>(sections: T[], hosts: Host[], id: string, drop: TileDrop): T[] {
  const all = withAgents(sections.flatMap((s) => s.services), hosts);
  const svc = all.find((s) => s.id === id);
  const partOf = (s: S) => s.agent?.of ?? s.id;
  // One part of an app on a host is all the board can say, so an agent can't join another there.
  if (svc?.agent && all.some((s) => s.id !== id && partOf(s) === partOf(svc) && samePlace(placeOf(s, hosts), drop.at))) return sections;
  const placed = svc && drop.target !== id ? putAt(svc, hosts, drop.at) : null;
  if (!placed) return sections;
  const there = inHostOrder(all.filter((s) => samePlace(placeOf(s, hosts), drop.at)));
  const rest = there.filter((s) => s.id !== id);
  const target = rest.findIndex((s) => s.id === drop.target);
  const next = rest.toSpliced(target < 0 ? rest.length : target + (drop.after ? 1 : 0), 0, placed);
  if (next.length === there.length && next.every((s, i) => s.id === there[i].id)) return sections;
  return withTilesAt(sections, new Map(next.map((s, i) => [s.id, { host: s.host, hostOrder: i + 1 }])));
}
