// How the board arranges its section cards.
//
// The canvas draws Network and Home Automation side by side over Hosting / NAS, with
// Tools beside them. Sections are data, so that arrangement is
// worked out rather than fixed: sections keep their order and read down, then across.
// They are split into lanes (board columns); within a lane, consecutive cards that
// fit four tiles across share a row. Of the splits that fit the window, the one with
// the shortest tallest lane wins, and fewer lanes win a tie.
//
// Once cards have been arranged by dragging, each section carries its lane, and the
// board draws those lanes as they are: each one a plain stack of cards, top to bottom
// in file order. A section with no lane (one added since) joins the last lane. If the
// stored lanes are wider than the window, the board falls back to working them out.

export const TILE = 150;
export const TILE_GAP = 10;
export const CARD_PAD = 12;
export const CARD_BORDER = 1.5;
export const CARD_HEADER = 18;
export const CARD_GAP = 16;
/** The most tiles across any card, and across a row of cards in a lane. */
export const LANE_TILES = 4;

export interface SectionSize {
  /** Tiles across. */
  columns: number;
  tiles: number;
}

/** A section's width in tiles: its own `columns`, else 2–4 from how many it holds. */
export function columnsOf(section: { columns?: number; services: unknown[] }): number {
  if (section.columns) return Math.min(LANE_TILES, Math.max(1, section.columns));
  return Math.min(LANE_TILES, Math.max(2, section.services.length));
}

export function cardWidth(columns: number): number {
  return columns * TILE + (columns - 1) * TILE_GAP + 2 * (CARD_PAD + CARD_BORDER);
}

export function cardHeight(s: SectionSize): number {
  const rows = Math.max(1, Math.ceil(s.tiles / s.columns));
  return 2 * (CARD_PAD + CARD_BORDER) + CARD_HEADER + TILE_GAP + rows * TILE + (rows - 1) * TILE_GAP;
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
}

export function measureLane(sizes: SectionSize[]): LaneMetrics {
  const rows = rowsOf(sizes);
  let width = 0;
  let height = 0;
  rows.forEach((row, r) => {
    const w = row.reduce((sum, i) => sum + cardWidth(sizes[i].columns), 0) + CARD_GAP * (row.length - 1);
    width = Math.max(width, w);
    height += Math.max(...row.map((i) => cardHeight(sizes[i]))) + (r ? CARD_GAP : 0);
  });
  return { width, height, rows };
}

export interface Plan {
  /** Each lane: the indexes of its sections, in order. */
  lanes: number[][];
  metrics: LaneMetrics[];
}

/** Every way to cut `n` items into `k` non-empty runs, as the start index of each run after the first. */
function* cuts(n: number, k: number, from = 1): Generator<number[]> {
  if (k === 1) {
    yield [];
    return;
  }
  for (let c = from; c <= n - (k - 1); c++) for (const rest of cuts(n, k - 1, c + 1)) yield [c, ...rest];
}

export function planBoard(sizes: SectionSize[], available: number, maxLanes = 4): Plan {
  if (!sizes.length) return { lanes: [], metrics: [] };
  let best: { plan: Plan; tallest: number } | null = null;
  for (let k = 1; k <= Math.min(maxLanes, sizes.length); k++) {
    for (const c of cuts(sizes.length, k)) {
      const bounds = [0, ...c, sizes.length];
      const lanes = bounds.slice(0, -1).map((start, i) => Array.from({ length: bounds[i + 1] - start }, (_, j) => start + j));
      const metrics = lanes.map((l) => measureLane(l.map((i) => sizes[i])));
      const width = metrics.reduce((s, m) => s + m.width, 0) + CARD_GAP * (k - 1);
      if (k > 1 && width > available) continue;
      const tallest = Math.max(...metrics.map((m) => m.height));
      if (!best || tallest < best.tallest) best = { plan: { lanes, metrics }, tallest };
    }
  }
  return best!.plan;
}

/**
 * The lanes as stored on the sections: each a stack, one card to a row. Null when no
 * section has a lane, or when the lanes do not fit side by side in `available`.
 */
export function planFromLanes(sizes: SectionSize[], lanes: (number | undefined)[], available: number): Plan | null {
  if (!sizes.length || lanes.every((l) => !l)) return null;
  const numbers = [...new Set(lanes.filter((l): l is number => !!l))].sort((a, b) => a - b);
  const groups: number[][] = numbers.map(() => []);
  lanes.forEach((l, i) => groups[l ? numbers.indexOf(l) : groups.length - 1].push(i));
  const metrics = groups.map((g) => {
    const rows = g.map((_, j) => [j]);
    const width = Math.max(...g.map((i) => cardWidth(sizes[i].columns)));
    const height = g.reduce((h, i, j) => h + cardHeight(sizes[i]) + (j ? CARD_GAP : 0), 0);
    return { width, height, rows };
  });
  const width = metrics.reduce((s, m) => s + m.width, 0) + CARD_GAP * (groups.length - 1);
  if (groups.length > 1 && width > available) return null;
  return { lanes: groups, metrics };
}

/** The stored lanes when there are some that fit, otherwise the worked-out plan. */
export function planSections(sections: { columns?: number; lane?: number; services: unknown[] }[], available: number): Plan {
  const sizes = sections.map((s) => ({ columns: columnsOf(s), tiles: s.services.length }));
  return planFromLanes(sizes, sections.map((s) => s.lane), available) ?? planBoard(sizes, available);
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
export function planNarrow(sections: { columns?: number; lane?: number; services: unknown[] }[]): Plan {
  if (!sections.length) return { lanes: [], metrics: [] };
  const sizes = sections.map((s) => ({ columns: columnsOf(s), tiles: s.services.length }));
  const stored = planFromLanes(sizes, sections.map((s) => s.lane), Infinity);
  const lane = stored ? stored.lanes.flat() : sections.map((_, i) => i);
  return { lanes: [lane], metrics: [{ width: 0, height: 0, rows: lane.map((_, j) => [j]) }] };
}
