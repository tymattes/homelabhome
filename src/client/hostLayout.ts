// How the Hosts view arranges its cards, worked out from the window's width.
//
// Cards keep the order of the hosts: list and read down, then across, as the sections do
// (layout.ts). They are split into lanes; within a lane, consecutive cards share a row
// while they fit. Unlike a section, a host's card has no set width: a machine with boxes
// can be five tiles across or, in a small window, two, so the lanes and their widths are
// chosen together. The shortest board wins, then the narrowest, then the one with fewer lanes.
//
// A machine with boxes draws its own services in a column on the left and its boxes on the
// right, or under them where there is no room beside. A box draws its boxes under its tiles.

import { CARD_BORDER, CARD_GAP, CARD_PAD, TILE, TILE_GAP } from './layout';

/** The most tiles across one grid, unless a wider lane has room to fill. */
export const HOST_TILES = 5;
export const HOST_HEADER = 36;
export const BOX_PAD = 10;
export const BOX_HEADER = 18;
export const HOST_GAP = 10;
const MAX_LANES = 6;
const OWN_COLUMNS = 3;

/** How much of the grid one tile takes: 1×1, or 2×1 or 2×2 for a live one. */
export interface Span {
  cols: number;
  rows: number;
}

/** A host's card or box, as far as its size goes. */
export interface HostSize {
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
  /** Its boxes stand beside its own services rather than under them. */
  beside: boolean;
  rows: PlacedHost[][];
}

export interface HostLane {
  width: number;
  height: number;
  rows: PlacedHost[][];
}

const across = (columns: number) => columns * TILE + (columns - 1) * TILE_GAP;
const fitting = (width: number) => Math.floor((width + TILE_GAP) / (TILE + TILE_GAP));

/** How many rows the tiles take, packed as `grid-auto-flow: dense` packs them. */
export function gridRows(tiles: Span[], columns: number): number {
  const taken: boolean[][] = [];
  for (const t of tiles) {
    const cols = Math.min(t.cols, columns);
    const free = (r: number, c: number) => {
      for (let y = r; y < r + t.rows; y++) for (let x = c; x < c + cols; x++) if (taken[y]?.[x]) return false;
      return true;
    };
    placing: for (let r = 0; ; r++) {
      for (let c = 0; c + cols <= columns; c++) {
        if (!free(r, c)) continue;
        for (let y = r; y < r + t.rows; y++) for (let x = c; x < c + cols; x++) (taken[y] ??= [])[x] = true;
        break placing;
      }
    }
  }
  return taken.length;
}

const tilesHeight = (tiles: Span[], columns: number) => {
  const rows = gridRows(tiles, columns);
  return rows ? rows * TILE + (rows - 1) * TILE_GAP : 0;
};

/** The fewest columns the tiles can be drawn in: two when one of them is a live tile. */
export const minColumns = (tiles: Span[]) => tiles.reduce((m, t) => Math.max(m, t.cols), 1);

type Placed = Omit<PlacedHost, 'index'>;

const shorter = (a: Placed, b: Placed | null) => !b || a.height < b.height || (a.height === b.height && a.width < b.width);

/** The shortest way to draw a host in `max` px, and of those the narrowest. */
function place(host: HostSize, max: number, depth: number): Placed {
  const frame = 2 * ((depth ? BOX_PAD : CARD_PAD) + CARD_BORDER);
  const head = (depth ? BOX_HEADER : HOST_HEADER) + HOST_GAP;
  const inner = max - frame;
  const least = host.tiles.length ? minColumns(host.tiles) : 0;
  const units = host.tiles.reduce((n, t) => n + t.cols, 0);
  let best: Placed | null = null;
  const offer = (width: number, height: number, rest: Pick<Placed, 'columns' | 'beside' | 'rows'>) => {
    const p = { width: width + frame, height: height + frame + head, ...rest };
    if (shorter(p, best)) best = p;
  };

  if (!host.boxes.length) {
    const most = Math.max(least, Math.min(fitting(inner), HOST_TILES, units));
    for (let c = least; c <= most; c++) offer(across(c), tilesHeight(host.tiles, c), { columns: c, beside: false, rows: [] });
    return best!;
  }

  // Under its own tiles, which then run as wide as the boxes do.
  const under = pack(host.boxes, inner, HOST_GAP, depth + 1);
  if (!least) {
    offer(under.width, under.height, { columns: 0, beside: false, rows: under.rows });
    return best!;
  }
  for (let c = least; c <= Math.max(least, Math.min(fitting(inner), HOST_TILES, units)); c++) {
    const width = Math.max(across(c), under.width);
    const columns = Math.max(c, fitting(width));
    offer(width, tilesHeight(host.tiles, columns) + HOST_GAP + under.height, { columns, beside: false, rows: under.rows });
  }

  // Beside them, on a machine's own card, wherever a box still gets a tile's width.
  if (depth === 0) {
    let side: Placed | null = null;
    const stacked = best;
    best = null;
    for (let c = least; c <= Math.max(least, Math.min(OWN_COLUMNS, units)); c++) {
      const right = pack(host.boxes, inner - across(c) - TILE_GAP, HOST_GAP, 1);
      const width = across(c) + TILE_GAP + right.width;
      if (width > inner) break;
      offer(width, Math.max(tilesHeight(host.tiles, c), right.height), { columns: c, beside: true, rows: right.rows });
      side = best;
    }
    best = side ?? stacked;
  }
  return best!;
}

/** Hosts in rows, each row taking the next one while it fits. */
function pack(hosts: HostSize[], max: number, gap: number, depth: number, placed = (h: HostSize) => place(h, max, depth)): HostLane {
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
    height: rows.reduce((h, r) => h + Math.max(...r.map((p) => p.height)), gap * Math.max(0, rows.length - 1)),
  };
}

/**
 * The room a row leaves goes to its cards, by how many tiles across they are, and each then
 * gets the columns its new width holds. A row under half its lane's width keeps its size, so
 * one small host is not drawn the width of the board.
 */
function fill(hosts: HostSize[], lane: HostLane, width: number, gap: number, depth: number): HostLane {
  const rows = lane.rows.map((row) => {
    const natural = row.reduce((w, p) => w + p.width, gap * (row.length - 1));
    const spare = depth || natural * 2 >= width ? width - natural : 0;
    return row.map((p) => widen(hosts[p.index], p, p.width + (spare * p.width) / (natural - gap * (row.length - 1)), depth));
  });
  return { width, rows, height: rows.reduce((h, r) => h + Math.max(...r.map((p) => p.height)), gap * Math.max(0, rows.length - 1)) };
}

function widen(host: HostSize, p: PlacedHost, width: number, depth: number): PlacedHost {
  const frame = 2 * ((depth ? BOX_PAD : CARD_PAD) + CARD_BORDER);
  const inner = width - frame;
  if (p.beside) {
    const right = fill(host.boxes, { rows: p.rows, width: 0, height: 0 }, inner - across(p.columns) - TILE_GAP, HOST_GAP, depth + 1);
    return { ...p, width, rows: right.rows };
  }
  // A hair's tolerance: widths shared out as fractions should not cost a column.
  const columns = p.columns ? Math.max(p.columns, fitting(inner + 0.01)) : 0;
  if (!p.rows.length) return { ...p, width, columns };
  return { ...p, width, columns, rows: fill(host.boxes, { rows: p.rows, width: 0, height: 0 }, inner, HOST_GAP, depth + 1).rows };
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

/** The lanes for these cards in `available` px. */
export function planHosts(hosts: HostSize[], available: number): HostLane[] {
  const n = hosts.length;
  if (!n) return [];

  // Every run of cards as one lane, at each width worth having.
  const STEP = (TILE + TILE_GAP) / 4;
  const widths: number[] = [];
  for (let w = across(1) + 2 * (CARD_PAD + CARD_BORDER); w < available; w += STEP) widths.push(w);
  widths.push(available);
  // A lane is never narrower than its widest card would like to be: squeezing cards to fit
  // more lanes in turns every small host into a tower one tile across.
  const cache = new Map(hosts.map((h) => [h, new Map<number, Placed>()]));
  const placedAt = (h: HostSize, w: number): Placed => {
    const known = cache.get(h)!;
    if (!known.has(w)) known.set(w, place(h, w, 0));
    return known.get(w)!;
  };
  const natural = hosts.map((h) => Math.min(available, placedAt(h, available).width));
  const lane = (from: number, to: number): HostLane[] =>
    best(
      [...natural.slice(from, to), ...widths].filter((w) => w >= Math.max(...natural.slice(from, to))).map((w) => {
        const l = pack(hosts.slice(from, to), w, CARD_GAP, 0, (h) => placedAt(h, w));
        return { ...l, rows: l.rows.map((r) => r.map((p) => ({ ...p, index: p.index + from }))) };
      }),
    );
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
  return chosen!.lanes.map((l) => fill(hosts, l, l.width, CARD_GAP, 0));
}
