// Edit mode's moves, as pure functions over the board's sections. Section order is the
// order in services.yaml; lanes are worked out from it (layout.ts), never stored.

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
