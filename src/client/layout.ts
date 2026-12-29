// How the board arranges its section cards.
//
// At 1440px the demo board has Network and Home Automation side by side over Hosting / NAS, with
// Tools beside them. Sections are data, so that arrangement is
// worked out rather than fixed: sections keep their order and read down, then across.
// They are split into lanes (board columns); within a lane, consecutive cards that
// fit four tiles across share a row. Of the splits that fit the window, the one with
// the shortest tallest lane wins, and fewer lanes win a tie.
//
// Once cards have been arranged by dragging, each section carries its lane, and the
// board draws those lanes as they are: each one a plain stack of cards, top to bottom
// in file order, every card as wide as its lane. A section with no lane (one added
// since) joins the last lane.
//
// Either way the board tries to fit the window without scrolling: tiles are drawn as
// large as they can be, from TILE down to MIN_TILE, and lanes take more or fewer tiles
// across to make that size larger. A window too small even for MIN_TILE scrolls, with
// tiles back at full size. Stored lanes too wide for the window at any size are worked out.

export const TILE = 150;
/** The smallest a tile is drawn to keep a wide board on one screen. */
export const MIN_TILE = 104;
export const TILE_GAP = 10;
export const CARD_PAD = 12;
export const CARD_BORDER = 1.5;
export const CARD_HEADER = 18;
export const CARD_GAP = 16;
/** The most tiles across any card, and across a row of cards in a lane. */
export const LANE_TILES = 4;

/** How much of the grid one tile takes: 1×1, or 2×1 or 2×2 for a live one. */
export interface Span {
  cols: number;
  rows: number;
}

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

export interface SectionSize {
  /** Tiles across. */
  columns: number;
  tiles: Span[];
}

/** What planning needs of a section. */
export interface Planned {
  columns?: number;
  lane?: number;
  services: unknown[];
}

const single = (): Span => ({ cols: 1, rows: 1 });

/** A section's width in tiles: its own `columns`, else 2–4 from how many it holds. */
export function columnsOf(section: { columns?: number; services: unknown[] }): number {
  if (section.columns) return Math.min(LANE_TILES, Math.max(1, section.columns));
  return Math.min(LANE_TILES, Math.max(2, section.services.length));
}

const FRAME = 2 * (CARD_PAD + CARD_BORDER);

export function cardWidth(columns: number, tile = TILE): number {
  return columns * tile + (columns - 1) * TILE_GAP + FRAME;
}

/** Rows already counted, by the tiles and then the columns: planning asks for the same ones at every tile size. */
const counted = new WeakMap<Span[], number[]>();

function rowsFor(tiles: Span[], columns: number): number {
  let known = counted.get(tiles);
  if (!known) counted.set(tiles, (known = []));
  return (known[columns] ??= gridRows(tiles, columns));
}

export function cardHeight(s: SectionSize, tile = TILE): number {
  const rows = Math.max(1, rowsFor(s.tiles, s.columns));
  return FRAME + CARD_HEADER + TILE_GAP + rows * tile + (rows - 1) * TILE_GAP;
}

/** Cards in a lane, packed into rows: indexes into the lane's sections. */
export function rowsOf(sizes: SectionSize[]): number[][] {
  const rows: number[][] = [];
  let used = LANE_TILES + 1;
  sizes.forEach((s, i) => {
    if (used + s.columns > LANE_TILES) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push(i);
    used += s.columns;
  });
  return rows;
}

export interface LaneMetrics {
  width: number;
  height: number;
  rows: number[][];
  /** Tiles across each of the lane's cards. */
  columns: number[];
}

export function measureLane(sizes: SectionSize[], tile = TILE): LaneMetrics {
  const rows = rowsOf(sizes);
  const width = Math.max(...rows.map((row) => row.reduce((sum, i) => sum + cardWidth(sizes[i].columns, tile), 0) + CARD_GAP * (row.length - 1)));
  // A card with a row to itself runs the lane's width, so it leaves no hole beside it.
  const across = Math.floor((width - FRAME + TILE_GAP) / (tile + TILE_GAP));
  const columns = sizes.map((s) => s.columns);
  for (const row of rows) if (row.length === 1) columns[row[0]] = Math.max(columns[row[0]], across);
  const height = rows.reduce((h, row, r) => h + Math.max(...row.map((i) => cardHeight({ ...sizes[i], columns: columns[i] }, tile))) + (r ? CARD_GAP : 0), 0);
  return { width, height, rows, columns };
}

export interface Plan {
  /** Each lane: the indexes of its sections, in order. */
  lanes: number[][];
  metrics: LaneMetrics[];
  /** A tile's height, and its least width. */
  tile: number;
}

const widthOf = (metrics: LaneMetrics[]) => metrics.reduce((s, m) => s + m.width, 0) + CARD_GAP * (metrics.length - 1);
export const heightOf = (metrics: LaneMetrics[]) => Math.max(...metrics.map((m) => m.height));

/** Every way to cut `n` items into `k` non-empty runs, as the start index of each run after the first. */
function* cuts(n: number, k: number, from = 1): Generator<number[]> {
  if (k === 1) {
    yield [];
    return;
  }
  for (let c = from; c <= n - (k - 1); c++) for (const rest of cuts(n, k - 1, c + 1)) yield [c, ...rest];
}

/** Every way to read the sections, in order, as 1 to `maxLanes` lanes. */
export function* splits(n: number, maxLanes: number): Generator<number[][]> {
  for (let k = 1; k <= Math.min(maxLanes, n); k++) {
    for (const c of cuts(n, k)) {
      const bounds = [0, ...c, n];
      yield bounds.slice(0, -1).map((start, i) => Array.from({ length: bounds[i + 1] - start }, (_, j) => start + j));
    }
  }
}

/**
 * `measure`, once for each run of sections. The splits are thousands of ways to combine the
 * same few hundred runs, so this is what keeps a board of many sections quick to plan.
 */
function oncePerRun<T>(measure: (lane: number[]) => T): (lane: number[]) => T {
  const known: Map<number, T>[] = [];
  return (lane) => {
    const from = (known[lane[0]] ??= new Map<number, T>());
    if (!from.has(lane.length)) from.set(lane.length, measure(lane));
    return from.get(lane.length)!;
  };
}

export function planBoard(sizes: SectionSize[], available: number, tile = TILE, maxLanes = 4): Plan {
  const measured = oncePerRun((lane) => measureLane(lane.map((i) => sizes[i]), tile));
  let best: Plan | null = null;
  for (const lanes of splits(sizes.length, maxLanes)) {
    const metrics = lanes.map(measured);
    if (lanes.length > 1 && widthOf(metrics) > available) continue;
    if (!best || heightOf(metrics) < heightOf(best.metrics)) best = { lanes, metrics, tile };
  }
  return best ?? { lanes: [], metrics: [], tile };
}

/** A lane as a stack, one card to a row, every card `columns` across. */
function stackLane(sizes: SectionSize[], columns: number, tile: number): LaneMetrics {
  const height = sizes.reduce((h, s, j) => h + cardHeight({ ...s, columns }, tile) + (j ? CARD_GAP : 0), 0);
  return { width: cardWidth(columns, tile), height, rows: sizes.map((_, j) => [j]), columns: sizes.map(() => columns) };
}

/** The widths at which one lane fits the height, and which of them it would like. Null when none does. */
function laneOptions(cards: SectionSize[], height: number, tile: number): { fits: LaneMetrics[]; start: number } | null {
  const wanted = Math.max(...cards.map((c) => c.columns));
  const units = (c: SectionSize) => c.tiles.reduce((n, t) => n + t.cols, 0);
  const least = height === Infinity ? wanted : Math.max(Math.min(wanted, 2), ...cards.flatMap((c) => c.tiles.map((t) => t.cols)));
  const most = Math.max(wanted, ...cards.map(units));
  const fits: LaneMetrics[] = [];
  let start = 0;
  for (let c = least; c <= most; c++) {
    const m = stackLane(cards, c, tile);
    if (m.height > height) continue;
    if (c <= wanted) start = fits.length;
    fits.push(m);
  }
  return fits.length ? { fits, start } : null;
}

/**
 * These lanes as stacks, at one tile size, inside `available` px. `optionsOf` gives each
 * lane's widths (laneOptions). Each lane is as wide as its widest card would like, wider
 * where it must be to fit the height, and narrower where the height can spare it and the
 * width can't. Null when they don't fit.
 */
function fitLanes(lanes: number[][], available: number, tile: number, optionsOf: (lane: number[]) => ReturnType<typeof laneOptions>): Plan | null {
  const options: LaneMetrics[][] = [];
  const chosen: number[] = [];
  for (const lane of lanes) {
    const o = optionsOf(lane);
    if (!o) return null;
    options.push(o.fits);
    chosen.push(o.start);
  }
  const metrics = () => options.map((o, i) => o[chosen[i]]);
  while (widthOf(metrics()) > available) {
    // The lane furthest above its narrowest gives up a column first.
    const spare = Math.max(...chosen);
    if (!spare) return null;
    chosen[chosen.indexOf(spare)]--;
  }
  return { lanes, metrics: metrics(), tile };
}

/** The lanes as stored on the sections. Null when no section has one. */
function storedLanes(sections: Planned[]): number[][] | null {
  const numbers = [...new Set(sections.flatMap((s) => (s.lane ? [s.lane] : [])))].sort((a, b) => a - b);
  if (!numbers.length) return null;
  const groups: number[][] = numbers.map(() => []);
  sections.forEach((s, i) => groups[s.lane ? numbers.indexOf(s.lane) : groups.length - 1].push(i));
  return groups;
}

/** The plan `at` gives for the largest tile it has one for, found by halving: smaller tiles fit wherever larger ones do. */
export function largestTile<T>(at: (tile: number) => T | null): T | null {
  const full = at(TILE);
  if (full) return full;
  let best = at(MIN_TILE);
  if (!best) return null;
  let fits = MIN_TILE;
  let over = TILE;
  while (over - fits > 1) {
    const tile = Math.floor((fits + over) / 2);
    const plan = at(tile);
    if (plan) {
      best = plan;
      fits = tile;
    } else over = tile;
  }
  return best;
}

const sizesOf = (sections: Planned[], spans?: Span[][]): SectionSize[] =>
  sections.map((s, i) => ({ columns: columnsOf(s), tiles: spans?.[i] ?? s.services.map(single) }));

/** The stored lanes, with the largest tiles that need no scrolling, or full-size ones that do. Null with none stored, or too wide. */
export function planStored(sections: Planned[], available: number, height = Infinity, spans?: Span[][]): Plan | null {
  const stored = storedLanes(sections);
  if (!stored) return null;
  const sizes = sizesOf(sections, spans);
  const at = (h: number) => largestTile((tile) => fitLanes(stored, available, tile, (lane) => laneOptions(lane.map((i) => sizes[i]), h, tile)));
  return at(height) ?? at(Infinity);
}

/**
 * The board for a window with `available` by `height` px of room: the stored lanes, or
 * worked-out ones, with the largest tiles that need no scrolling. `spans` is how much of
 * the grid each section's tiles take, when they are not all 1×1.
 */
export function planSections(sections: Planned[], available: number, height = Infinity, spans?: Span[][]): Plan {
  const stored = planStored(sections, available, height, spans);
  if (stored) return stored;
  const sizes = sizesOf(sections, spans);
  const optionsAt = (h: number, tile: number) => (lane: number[]) => laneOptions(lane.map((i) => sizes[i]), h, tile);
  const fitted =
    height < Infinity &&
    largestTile((tile) => {
      const packed = planBoard(sizes, available, tile);
      if (!sizes.length || (widthOf(packed.metrics) <= available && heightOf(packed.metrics) <= height)) return packed;
      const optionsOf = oncePerRun(optionsAt(height, tile));
      let best: Plan | null = null;
      for (const lanes of splits(sizes.length, 4)) {
        const plan = fitLanes(lanes, available, tile, optionsOf);
        if (plan && (!best || heightOf(plan.metrics) < heightOf(best.metrics))) best = plan;
      }
      return best;
    });
  return fitted || planBoard(sizes, available);
}

/**
 * All that a plan depends on besides the window, as text. The board is pushed again on every
 * check and every live update, so it plans from this and only plans again when it changes.
 */
export function planKey(sections: Planned[], spans: Span[][]): string {
  return JSON.stringify(sections.map((s, i) => [s.columns ?? 0, s.lane ?? 0, spans[i].map((t) => [t.cols, t.rows])]));
}

/** The plan for a `planKey`. */
export function planFromKey(key: string, narrow: boolean, available: number, height: number): Plan {
  const rows = JSON.parse(key) as [number, number, [number, number][]][];
  const sections = rows.map(([columns, lane, tiles]) => ({ columns: columns || undefined, lane: lane || undefined, services: tiles }));
  if (narrow) return planNarrow(sections);
  return planSections(sections, available, height, rows.map(([, , tiles]) => tiles.map(([cols, r]) => ({ cols, rows: r }))));
}

// ---------------------------------------------------------------- on a phone
//
// Under NARROW px of viewport the board is one column: every section a full-width card,
// tiles NARROW_COLUMNS across, sized from the board's width rather than TILE. There is no
// lane planning and no editing, and the stored lanes are only read, never written, so
// the columns arranged on a wide screen survive a visit from a phone.

/** The breakpoint, in CSS px of viewport width. styles.css uses the same number. */
export const NARROW = 700;
export const NARROW_QUERY = `(max-width: ${NARROW - 1}px)`;
export const NARROW_COLUMNS = 3;
export const NARROW_BOARD_PAD = 12;
export const NARROW_CARD_PAD = 10;
export const NARROW_TILE_GAP = 8;

/** A tile's side on a narrow board `boardWidth` px wide (its padding included): 109 on a 390px phone. */
export function narrowTile(boardWidth: number): number {
  const inner = boardWidth - 2 * NARROW_BOARD_PAD - 2 * (NARROW_CARD_PAD + CARD_BORDER);
  return Math.max(48, Math.floor((inner - (NARROW_COLUMNS - 1) * NARROW_TILE_GAP) / NARROW_COLUMNS));
}

/**
 * Every section in one lane, one card to a row. Where cards have been arranged into
 * lanes, they come lane after lane, left to right, each lane top to bottom; otherwise
 * in file order, which is how the worked-out columns read too.
 */
export function planNarrow(sections: Planned[]): Plan {
  if (!sections.length) return { lanes: [], metrics: [], tile: TILE };
  const lane = storedLanes(sections)?.flat() ?? sections.map((_, i) => i);
  return { lanes: [lane], metrics: [{ width: 0, height: 0, rows: lane.map((_, j) => [j]), columns: lane.map(() => NARROW_COLUMNS) }], tile: TILE };
}
