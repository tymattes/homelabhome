// How the Hosts view arranges its cards, worked out from the window's width.
//
// Cards keep the order of the hosts: list and read down, then across, as the sections do
// (layout.ts). They are split into lanes; within a lane, consecutive cards share a row
// while they fit. Unlike a section, a host's card has no set width: a machine with boxes
// can be five tiles across or, in a small window, two, so the lanes and their widths are
// chosen together. The shortest board wins, then the narrowest, then the one with fewer lanes.
// Tiles are full size when that fits the window's height, else the largest that does (fitHosts).
//
// A machine with boxes draws its own services in a column on the left and its boxes on the
// right, or under them where there is no room beside. A box draws its boxes under its tiles.

import { CARD_BORDER, CARD_GAP, CARD_PAD, gridRows, largestTile, TILE, TILE_GAP, type Span } from './layout';

/** The most tiles across one grid, unless a wider lane has room to fill. */
export const HOST_TILES = 5;
export const HOST_HEADER = 36;
/** The line under a host's name: its height, the width of a character, and what stands beside it. */
export const SUB_LINE = 14;
const SUB_CHAR = 6.6;
const SUB_BESIDE = 8 + 17 + 10;
export const BOX_PAD = 10;
export const BOX_HEADER = 18;
export const HOST_GAP = 10;
const MAX_LANES = 6;
const OWN_COLUMNS = 3;

/** A host's card or box, as far as its size goes. */
export interface HostSize {
  /** How long each part of the line under its name is, in characters: the address, the detail. */
  sub?: number[];
  tiles: Span[];
  boxes: HostSize[];
}

export interface PlacedHost {
  /** Which of its siblings this is. */
  index: number;
  width: number;
  height: number;
  /** Tiles across its own services. 0 when it has none. */
  columns: number;
  /** Lines under its name: its address and detail share one where they fit, else take one each. */
  lines: number;
  /** Its boxes stand beside its own services rather than under them. */
  beside: boolean;
  rows: PlacedHost[][];
}

export interface HostLane {
  width: number;
  height: number;
  rows: PlacedHost[][];
}

export const across = (columns: number, tile: number) => columns * tile + (columns - 1) * TILE_GAP;
const fitting = (width: number, tile: number) => Math.floor((width + TILE_GAP) / (tile + TILE_GAP));

const tilesHeight = (tiles: Span[], columns: number, tile: number) => {
  const rows = gridRows(tiles, columns);
  return rows ? rows * tile + (rows - 1) * TILE_GAP : 0;
};

/** The fewest columns the tiles can be drawn in: two when one of them is a live tile. */
export const minColumns = (tiles: Span[]) => tiles.reduce((m, t) => Math.max(m, t.cols), 1);

type Placed = Omit<PlacedHost, 'index'>;

const subLines = (sub: number[] = [], inner: number) => (sub.length > 1 && (sub.reduce((n, c) => n + c, 0) + 3) * SUB_CHAR + SUB_BESIDE > inner ? sub.length : 1);

/** A row is as tall as its tallest card, once every card in it has a header as tall as the tallest. */
const rowHeight = (row: Placed[]) => {
  const lines = Math.max(...row.map((p) => p.lines));
  return Math.max(...row.map((p) => p.height + (lines - p.lines) * SUB_LINE));
};

const shorter = (a: Placed, b: Placed | null) => !b || a.height < b.height || (a.height === b.height && a.width < b.width);

/** The shortest way to draw a host in `max` px, and of those the narrowest. */
function place(host: HostSize, max: number, depth: number, tile: number): Placed {
  const frame = 2 * ((depth ? BOX_PAD : CARD_PAD) + CARD_BORDER);
  const head = (depth ? BOX_HEADER : HOST_HEADER) + HOST_GAP;
  const inner = max - frame;
  const least = host.tiles.length ? minColumns(host.tiles) : 0;
  const units = host.tiles.reduce((n, t) => n + t.cols, 0);
  let best: Placed | null = null;
  // Wide enough for the address or the detail in full, up to two tiles.
  const header = depth || !host.sub?.length ? 0 : Math.min(inner, across(2, tile), Math.max(...host.sub) * SUB_CHAR + SUB_BESIDE);
  const offer = (content: number, height: number, rest: Pick<Placed, 'columns' | 'beside' | 'rows'>) => {
    const width = Math.max(content, Math.ceil(header));
    const lines = depth ? 1 : subLines(host.sub, width);
    const p = { width: width + frame, height: height + frame + head + (lines - 1) * SUB_LINE, lines, ...rest };
    if (shorter(p, best)) best = p;
  };

  if (!host.boxes.length) {
    const most = Math.max(least, Math.min(fitting(inner, tile), HOST_TILES, units));
    for (let c = least; c <= most; c++) offer(across(c, tile), tilesHeight(host.tiles, c, tile), { columns: c, beside: false, rows: [] });
    return best!;
  }

  // Under its own tiles, which then run as wide as the boxes do.
  const under = pack(host.boxes, inner, HOST_GAP, depth + 1, tile);
  if (!least) {
    offer(under.width, under.height, { columns: 0, beside: false, rows: under.rows });
    return best!;
  }
  for (let c = least; c <= Math.max(least, Math.min(fitting(inner, tile), HOST_TILES, units)); c++) {
    const width = Math.max(across(c, tile), under.width);
    const columns = Math.max(c, fitting(width, tile));
    offer(width, tilesHeight(host.tiles, columns, tile) + HOST_GAP + under.height, { columns, beside: false, rows: under.rows });
  }

  // Beside them, on a machine's own card, wherever a box still gets a tile's width.
  if (depth === 0) {
    let side: Placed | null = null;
    const stacked = best;
    best = null;
    for (let c = least; c <= Math.max(least, Math.min(OWN_COLUMNS, units)); c++) {
      const right = pack(host.boxes, inner - across(c, tile) - TILE_GAP, HOST_GAP, 1, tile);
      const width = across(c, tile) + TILE_GAP + right.width;
      if (width > inner) break;
      offer(width, Math.max(tilesHeight(host.tiles, c, tile), right.height), { columns: c, beside: true, rows: right.rows });
      side = best;
    }
    best = side ?? stacked;
  }
  return best!;
}

/** Hosts in rows, each row taking the next one while it fits. */
function pack(hosts: HostSize[], max: number, gap: number, depth: number, tile: number, placed = (h: HostSize) => place(h, max, depth, tile)): HostLane {
  const rows: PlacedHost[][] = [];
  let used = Infinity;
  hosts.forEach((h, index) => {
    const p = { index, ...placed(h) };
    if (used + gap + p.width > max) {
      rows.push([]);
      used = -gap;
    }
    rows[rows.length - 1].push(p);
    used += gap + p.width;
  });
  return {
    rows,
    width: Math.max(0, ...rows.map((r) => r.reduce((w, p) => w + p.width, gap * (r.length - 1)))),
    height: rows.reduce((h, r) => h + rowHeight(r), gap * Math.max(0, rows.length - 1)),
  };
}

/**
 * The room a row leaves goes to its cards, by how many tiles across they are, and each then
 * gets the columns its new width holds. A row under half its lane's width keeps its size, so
 * one small host is not drawn the width of the board.
 */
function fill(hosts: HostSize[], lane: HostLane, width: number, gap: number, depth: number, tile: number): HostLane {
  const rows = lane.rows.map((row) => {
    const natural = row.reduce((w, p) => w + p.width, gap * (row.length - 1));
    const spare = depth || natural * 2 >= width ? width - natural : 0;
    return row.map((p) => widen(hosts[p.index], p, p.width + (spare * p.width) / (natural - gap * (row.length - 1)), depth, tile));
  });
  return { width, rows, height: rows.reduce((h, r) => h + rowHeight(r), gap * Math.max(0, rows.length - 1)) };
}

function widen(host: HostSize, p: PlacedHost, width: number, depth: number, tile: number): PlacedHost {
  const frame = 2 * ((depth ? BOX_PAD : CARD_PAD) + CARD_BORDER);
  const inner = width - frame;
  p = { ...p, lines: depth ? 1 : subLines(host.sub, inner + 0.01) };
  if (p.beside) {
    const right = fill(host.boxes, { rows: p.rows, width: 0, height: 0 }, inner - across(p.columns, tile) - TILE_GAP, HOST_GAP, depth + 1, tile);
    return { ...p, width, rows: right.rows };
  }
  // A hair's tolerance: widths shared out as fractions should not cost a column.
  const columns = p.columns ? Math.max(p.columns, fitting(inner + 0.01, tile)) : 0;
  if (!p.rows.length) return { ...p, width, columns };
  return { ...p, width, columns, rows: fill(host.boxes, { rows: p.rows, width: 0, height: 0 }, inner, HOST_GAP, depth + 1, tile).rows };
}

interface Front {
  width: number;
  height: number;
  lanes: HostLane[];
}

/** Only the choices nothing else beats on both width and height; the first of equals stays. */
function best<T extends { width: number; height: number }>(all: T[]): T[] {
  const kept: T[] = [];
  let lowest = Infinity;
  for (const x of [...all].sort((a, b) => a.width - b.width || a.height - b.height)) {
    if (x.height >= lowest) continue;
    kept.push(x);
    lowest = x.height;
  }
  return kept;
}

/**
 * What planning worked out about cards and lanes, for a caller that plans the same cards over
 * and over in one width (optimizeHosts.ts). Cards are told apart by object, so one that changes must be a new one.
 */
export interface PlanMemo {
  ids: Map<HostSize, number>;
  placed: Map<string, Placed>;
  ways: Map<string, HostLane[]>;
}

export const planMemo = (): PlanMemo => ({ ids: new Map(), placed: new Map(), ways: new Map() });

function remember<T>(known: Map<string, T>, key: string, make: () => T): T {
  const had = known.get(key);
  if (had !== undefined) return had;
  const made = make();
  known.set(key, made);
  return made;
}

/**
 * The lanes for these cards in `available` by `height` px, with the largest tiles that need no
 * scrolling. `runs` is how many cards each lane holds, once they have been arranged; where
 * those lanes don't fit the window at any size, they are worked out.
 */
export function fitHosts(hosts: HostSize[], available: number, height: number, runs: number[] | null = null, memo = planMemo()): { tile: number; lanes: HostLane[] } {
  if (runs) {
    const at = (h: number) =>
      largestTile((tile) => {
        const lanes = planRuns(hosts, available, tile, runs, memo);
        return lanes?.every((l) => l.height <= h) ? { tile, lanes } : null;
      });
    const arranged = at(height) ?? at(Infinity);
    if (arranged) return arranged;
  }
  const fitted = largestTile((tile) => {
    const lanes = planHosts(hosts, available, tile, memo);
    return lanes.every((l) => l.width <= available && l.height <= height) ? { tile, lanes } : null;
  });
  return fitted ?? { tile: TILE, lanes: planHosts(hosts, available, TILE, memo) };
}

/** The ways worth having to draw the cards from one to another as a lane, by its width. */
function laneWays(hosts: HostSize[], available: number, tile: number, memo: PlanMemo): (from: number, to: number) => HostLane[] {
  const STEP = (tile + TILE_GAP) / 4;
  const widths: number[] = [];
  for (let w = across(1, tile) + 2 * (CARD_PAD + CARD_BORDER); w < available; w += STEP) widths.push(w);
  widths.push(available);
  // A lane is never narrower than its widest card would like to be: squeezing cards to fit
  // more lanes in turns every small host into a tower one tile across.
  const idOf = (h: HostSize) => {
    if (!memo.ids.has(h)) memo.ids.set(h, memo.ids.size);
    return memo.ids.get(h)!;
  };
  const placedAt = (h: HostSize, w: number): Placed => remember(memo.placed, `${idOf(h)} ${tile} ${w}`, () => place(h, w, 0, tile));
  const natural = hosts.map((h) => Math.min(available, placedAt(h, available).width));
  // Kept with the cards numbered from the lane's own first.
  const ways = (from: number, to: number) =>
    remember(memo.ways, `${available} ${tile} ${hosts.slice(from, to).map(idOf).join()}`, () =>
      best([...natural.slice(from, to), ...widths].filter((w) => w >= Math.max(...natural.slice(from, to))).map((w) => pack(hosts.slice(from, to), w, CARD_GAP, 0, tile, (h) => placedAt(h, w)))),
    );
  return (from, to) => ways(from, to).map((l) => ({ ...l, rows: l.rows.map((r) => r.map((p) => ({ ...p, index: p.index + from }))) }));
}

/** The arranged lanes, `runs` cards in each: the shortest board they make in `available` px, and of those the narrowest. Null when they don't fit it. */
export function planRuns(hosts: HostSize[], available: number, tile: number, runs: number[], memo = planMemo()): HostLane[] | null {
  const lane = laneWays(hosts, available, tile, memo);
  let fronts: Front[] = [{ width: -CARD_GAP, height: 0, lanes: [] }];
  let from = 0;
  for (const n of runs) {
    const ways = lane(from, from + n);
    from += n;
    fronts = best(
      fronts.flatMap((f) => ways.map((l) => ({ width: f.width + CARD_GAP + l.width, height: Math.max(f.height, l.height), lanes: [...f.lanes, l] }))).filter((f) => f.width <= available),
    );
  }
  const shortest = fronts.at(-1);
  return shortest ? shortest.lanes.map((l) => fill(hosts, l, l.width, CARD_GAP, 0, tile)) : null;
}

/** The lanes for these cards in `available` px. */
export function planHosts(hosts: HostSize[], available: number, tile = TILE, memo = planMemo()): HostLane[] {
  const n = hosts.length;
  if (!n) return [];

  // Every run of cards as one lane.
  const lane = laneWays(hosts, available, tile, memo);
  const lanes = hosts.map((_, from) => hosts.map((_, to) => (to >= from ? lane(from, to + 1) : [])));

  // fronts[j]: the ways to draw the first j cards in the lanes so far.
  let fronts: Front[][] = Array.from({ length: n + 1 }, (_, j) => (j ? lanes[0][j - 1].map((l) => ({ width: l.width, height: l.height, lanes: [l] })) : []));
  let chosen: Front | null = null;
  for (let k = 1; k <= Math.min(MAX_LANES, n); k++) {
    for (const f of fronts[n]) {
      // One lane is drawn whatever its width: there is nothing narrower to fall back to.
      if (f.width > available && (k > 1 || chosen)) continue;
      if (!chosen || f.height < chosen.height || (f.height === chosen.height && f.width < chosen.width)) chosen = f;
    }
    fronts = Array.from({ length: n + 1 }, (_, j) => {
      const next: Front[] = [];
      for (let i = k; i < j; i++)
        for (const f of fronts[i])
          for (const l of lanes[i][j - 1]) {
            const width = f.width + CARD_GAP + l.width;
            if (width <= available) next.push({ width, height: Math.max(f.height, l.height), lanes: [...f.lanes, l] });
          }
      return best(next);
    });
  }
  return chosen!.lanes.map((l) => fill(hosts, l, l.width, CARD_GAP, 0, tile));
}
