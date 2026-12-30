// Edit mode's moves, as pure functions over the board. The Hosts view's own are in
// shared/hosts.ts; saving them, and keeping them over a board that changed, is here.

import type { AlsoOn, BoardView, Host, LayoutInput, ServiceView } from '../shared/types';

interface Movable<S> {
  name: string;
  services: S[];
}

/** Move a service to sit at `index` in `section` (the end when null), in a copy of the sections. */
export function moveTo<S extends { id: string }, T extends Movable<S>>(sections: T[], id: string, section: string, index: number | null): T[] {
  let moving: S | undefined;
  const without = sections.map((s) => {
    const i = s.services.findIndex((v) => v.id === id);
    if (i < 0) return s;
    moving = s.services[i];
    return { ...s, services: s.services.filter((v) => v.id !== id) };
  });
  if (!moving) return sections;
  return without.map((s) => {
    if (s.name !== section) return s;
    const services = [...s.services];
    services.splice(index ?? services.length, 0, moving!);
    return { ...s, services };
  });
}

/**
 * Move a service to just before or after another, in a copy of the sections. Returns the
 * same array when it is there already.
 */
export function moveBeside<S extends { id: string }, T extends Movable<S>>(sections: T[], id: string, target: string, after: boolean): T[] {
  if (id === target) return sections;
  const section = sections.find((s) => s.services.some((v) => v.id === target));
  if (!section) return sections;
  const at = section.services.filter((v) => v.id !== id).findIndex((v) => v.id === target) + (after ? 1 : 0);
  if (section.services[at]?.id === id) return sections;
  return moveTo(sections, id, section.name, at);
}

/** Where a dragged card lands: before or after another card, or as a new lane at a gap. */
export type Drop = { target: string; after: boolean } | { gap: number };

/**
 * Move the card called `name` within `lanes` (each lane its sections' names, top to
 * bottom). A card dropped on another joins that card's lane, above or below it. A card
 * dropped at gap `g` (0 is left of the first lane, lanes.length right of the last)
 * starts a lane of its own there. Lanes left empty are dropped. Returns the same array
 * when nothing moves.
 */
export function arrange(lanes: string[][], name: string, drop: Drop): string[][] {
  const from = lanes.findIndex((l) => l.includes(name));
  if (from < 0) return lanes;
  // An emptied lane stays in `without` until the end, so a gap index still lines up.
  const without = lanes.map((l) => l.filter((n) => n !== name));
  let next: string[][];
  if ('gap' in drop) {
    next = [...without.slice(0, drop.gap), [name], ...without.slice(drop.gap)];
  } else {
    if (drop.target === name) return lanes;
    const li = without.findIndex((l) => l.includes(drop.target));
    if (li < 0) return lanes;
    next = without.map((l, i) => {
      if (i !== li) return l;
      const at = l.indexOf(drop.target) + (drop.after ? 1 : 0);
      return [...l.slice(0, at), name, ...l.slice(at)];
    });
  }
  next = next.filter((l) => l.length);
  return JSON.stringify(next) === JSON.stringify(lanes) ? lanes : next;
}

/**
 * The sections in lane order (lane 1 top to bottom, then lane 2, …), each with its
 * lane set: the order services.yaml is written in.
 */
export function withLanes<T extends { name: string; lane?: number }>(sections: T[], lanes: string[][]): T[] {
  const byName = new Map(sections.map((s) => [s.name, s]));
  const placed = lanes.flatMap((l, i) => l.flatMap((n) => (byName.has(n) ? [{ ...byName.get(n)!, lane: i + 1 }] : [])));
  // A section the lanes do not name (added meanwhile) keeps its place at the end, in the last lane.
  const rest = sections.filter((s) => !lanes.some((l) => l.includes(s.name))).map((s) => ({ ...s, lane: lanes.length || 1 }));
  return [...placed, ...rest];
}

interface Placed extends Movable<{ id: string; name: string; url: string; host?: string; hostOrder?: number; also?: AlsoOn[] }> {
  lane?: number;
  columns?: number;
}

/** The sections' part of what saves an arrangement. */
export const layoutOf = (sections: Placed[]) => sections.map((s) => ({ name: s.name, ids: s.services.map((v) => v.id), lane: s.lane, columns: s.columns }));

/**
 * An arrangement not saved yet, `moved` from `base`, over the board as saved `now`: a
 * service added, changed or removed meanwhile is, and the rest stay where they were moved.
 * A service whose saved section changed goes to the new one. Services are matched by name
 * and address, as an id follows the name and, between two of a name, the order. A host or a
 * place on it given by a move is kept too; `hostNow` is what a host is called now, if it is there.
 */
export function rebase<T extends Placed>(moved: T[], base: T[], now: T[], hostNow: (name: string) => string | undefined = (n) => n): T[] {
  type S = T['services'][number];
  const flat = (sections: T[]) => sections.flatMap((s) => s.services.map((svc) => ({ svc: svc as S, section: s.name })));
  const left = flat(now);
  const found = new Map<string, (typeof left)[number]>();
  const before = flat(base);
  const tests: ((a: S, b: S) => boolean)[] = [(a, b) => a.name === b.name && a.url === b.url, (a, b) => a.name === b.name, (a, b) => !!a.url && a.url === b.url];
  for (const alike of tests) {
    for (const { svc, section } of before) {
      if (found.has(svc.id)) continue;
      // Of two that match alike, the one still in the same section.
      const matches = left.filter((l) => alike(svc, l.svc));
      const match = matches.find((l) => l.section === section) ?? matches[0];
      if (!match) continue;
      found.set(svc.id, match);
      left.splice(left.indexOf(match), 1);
    }
  }
  const was = new Map(before.map((b) => [b.svc.id, b.section]));
  const wasOn = new Map(before.map((b) => [b.svc.id, b.svc]));
  /** The saved service with what a move in the Hosts view changed. A host saved for it since wins. */
  const carry = (v: S, saved: S): S => {
    const old = wasOn.get(v.id);
    return old ? carryAlso(v, old, carryPlace(v, old, saved)) : saved;
  };
  const carryPlace = (v: S, old: S, saved: S): S => {
    if (v.host === old.host && v.hostOrder === old.hostOrder) return saved;
    const host = v.host && hostNow(v.host);
    if (saved.host !== (old.host && (hostNow(old.host) ?? saved.host)) || (v.host && !host)) return saved;
    return { ...saved, host, hostOrder: v.hostOrder };
  };
  /** Its agents' tiles too, unless what was saved since changed where it also runs. */
  const carryAlso = (v: S, old: S, saved: S): S => {
    const follow = (also: AlsoOn[] = []) =>
      also.flatMap((a) => {
        const host = hostNow(a.host);
        return host ? [{ ...a, host }] : [];
      });
    if (same(v.also, old.also) || !same(follow(old.also), saved.also ?? [])) return saved;
    return { ...saved, also: follow(v.also) };
  };
  // A width the moves left alone is whatever is saved now.
  const widthOf = (s: T) => {
    const saved = now.find((n) => n.name === s.name);
    return saved && s.columns === base.find((b) => b.name === s.name)?.columns ? saved.columns : s.columns;
  };
  const out = moved.map((s) => ({
    ...(now.find((n) => n.name === s.name) ?? s),
    lane: s.lane,
    columns: widthOf(s),
    services: s.services.flatMap((v) => {
      const f = found.get(v.id);
      if (!f) return [];
      if (f.section === was.get(v.id) || f.section === s.name) return [carry(v, f.svc)];
      left.push({ ...f, svc: carry(v, f.svc) });
      return [];
    }),
  }));
  for (const { svc, section } of left) {
    const target = out.find((s) => s.name === section);
    if (target) target.services.push(svc);
    else {
      const saved = now.find((s) => s.name === section)!;
      out.push({ ...saved, lane: undefined, columns: saved.columns, services: [svc] });
    }
  }
  // A section emptied by moves stays, to drop tiles back into; one gone from the board goes.
  return out.filter((s) => s.services.length || now.some((n) => n.name === s.name));
}

/** The board with one section called something else, so moves not saved yet follow a rename. */
export const withSectionRenamed = (board: BoardView, from: string, to: string): BoardView => ({
  ...board,
  sections: board.sections.map((s) => (s.name === from ? { ...s, name: to } : s)),
});

/** What hosts in `base` are called `now`: one gone while another came with the same settings, or alone, was renamed. */
function renamed(base: Host[], now: Host[]): (name: string) => string | undefined {
  const gone = base.filter((h) => !now.some((n) => n.name === h.name));
  const come = now.filter((h) => !base.some((b) => b.name === h.name));
  const names = new Map(now.map((h) => [h.name, h.name]));
  for (const h of gone) {
    const match = come.find((c) => c.address === h.address && c.detail === h.detail && c.in === h.in) ?? (gone.length === 1 && come.length === 1 && base.length === now.length ? come[0] : undefined);
    if (!match) continue;
    names.set(h.name, match.name);
    come.splice(come.indexOf(match), 1);
  }
  return (name) => names.get(name);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const namesOf = (hosts: Host[] = []) => hosts.map((h) => h.name);

/** `rebase` for the whole board: its sections, and the Hosts view's order and columns where those were moved. */
export function rebaseBoard(moved: BoardView, base: BoardView, now: BoardView): BoardView {
  const hostNow = renamed(base.hosts ?? [], now.hosts ?? []);
  const out: BoardView = { ...now, sections: rebase(moved.sections, base.sections, now.sections, hostNow) };
  if (now.hosts && !same(namesOf(moved.hosts), namesOf(base.hosts))) {
    const order = namesOf(moved.hosts).map(hostNow);
    const place = (h: Host) => (order.includes(h.name) ? order.indexOf(h.name) : order.length);
    out.hosts = now.hosts.toSorted((a, b) => place(a) - place(b));
  }
  if (!same(moved.hostColumns, base.hostColumns)) out.hostColumns = moved.hostColumns?.map((c) => c.map((n) => hostNow(n) ?? n));
  return out;
}

/** What the server is sent to save `next` over `now`. Null when nothing was moved. */
export function savedMoves(now: BoardView, next: BoardView): LayoutInput | null {
  const before = new Map(now.sections.flatMap((s) => s.services.map((v) => [v.id, v] as const)));
  const tiles = next.sections
    .flatMap((s) => s.services)
    .map((v: ServiceView) => ({ v, was: before.get(v.id), alsoMoved: !same(v.also, before.get(v.id)?.also) }))
    .filter(({ v, was, alsoMoved }) => v.host !== was?.host || v.hostOrder !== was?.hostOrder || alsoMoved)
    .map(({ v, alsoMoved }) => ({ id: v.id, host: v.host ?? null, order: v.hostOrder ?? null, ...(alsoMoved ? { also: v.also ?? [] } : {}) }));
  const hosts: LayoutInput['hosts'] = {
    ...(same(namesOf(next.hosts), namesOf(now.hosts)) ? {} : { order: namesOf(next.hosts) }),
    ...(same(next.hostColumns, now.hostColumns) ? {} : { columns: next.hostColumns ?? [] }),
    ...(tiles.length ? { tiles } : {}),
  };
  const sections = layoutOf(next.sections);
  const movedHosts = Object.keys(hosts).length > 0;
  if (!movedHosts && same(sections, layoutOf(now.sections))) return null;
  return { sections, ...(movedHosts ? { hosts } : {}) };
}
