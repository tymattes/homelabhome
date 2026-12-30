// What is left of the demo board (seed.ts) on a board, and taking it off. Nothing records that a
// board began as the demo: its services and hosts are known by still being as the demo has them,
// so one that somebody has changed is theirs.

import { hostnameOf, parentsOf, placeOf } from '../shared/hosts.js';
import type { Board, Host, Service } from '../shared/types.js';
import { SEED_YAML } from './seed.js';
import { parseBoard } from './store.js';

const DEMO = parseBoard(SEED_YAML);
const services = new Map(DEMO.sections.flatMap((s) => s.services).map((s) => [s.name, s]));
const hosts = new Map((DEMO.hosts ?? []).map((h) => [h.name, h]));

/** What a board is called once the demo is off it: what one with no name: is called. */
const NEW_NAME = parseBoard('').name;

const isDemoService = (s: Service): boolean => {
  const demo = services.get(s.name);
  return !!demo && demo.url === s.url && demo.kind === s.kind && demo.icon === s.icon && !s.direct && !s.logo && !s.integration && !s.also?.length;
};

const isDemoHost = (h: Host): boolean => {
  const demo = hosts.get(h.name);
  return !!demo && demo.address === h.address && demo.detail === h.detail && demo.in === h.in;
};

/** An address nobody has. Tailscale's in the demo is real, so a board of one's own may have the same. */
const isMadeUp = (url: string) => /^192\.0\.2\.|\.example\.lan$/.test(hostnameOf(url) ?? '');

/** Whether the board still has demo services that can never answer. */
export const hasDemo = (board: Board): boolean => board.sections.some((s) => s.services.some((v) => isDemoService(v) && isMadeUp(v.url)));

/** The board without what is left of the demo. A demo host stays while something else needs it. */
export function withoutDemo(board: Board): Board {
  const all = board.hosts ?? [];
  const sections = board.sections.map((s) => ({ ...s, services: s.services.filter((v) => !isDemoService(v)) })).filter((s) => s.services.length);
  const needed = new Set(all.filter((h) => !isDemoHost(h)).map((h) => h.name));
  for (const svc of sections.flatMap((s) => s.services)) {
    const place = placeOf(svc, all);
    if (place.at === 'host') needed.add(place.name);
    for (const a of svc.also ?? []) needed.add(a.host);
  }
  const parents = parentsOf(all);
  // A set is walked to its end as it grows, so this goes all the way up.
  for (const name of needed) {
    const parent = parents.get(name);
    if (parent) needed.add(parent);
  }
  const kept = all.filter((h) => needed.has(h.name));
  const gone = new Set(all.filter((h) => !needed.has(h.name)).map((h) => h.name));
  return {
    ...board,
    name: board.name === DEMO.name ? NEW_NAME : board.name,
    hosts: kept,
    hostColumns: board.hostColumns?.map((c) => c.filter((n) => !gone.has(n))).filter((c) => c.length),
    sections,
  };
}
