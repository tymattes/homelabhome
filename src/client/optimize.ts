// Optimize layout: the arrangement of the same sections and services that leaves the least blank
// room in the cards, on one screen where it can. Every service stays in its section.
//
// What the board draws depends on the window, so each arrangement tried is planned by
// planSections, as the board will plan it, and judged on that. Trying them all is thousands
// of plans on a board of many sections, so this starts from the most promising ways to cut
// the sections into columns and improves each a step at a time until no step helps.

import { columnsOf, gridRows, heightOf, LANE_TILES, planSections, planStored, splits, TILE, type Plan, type Span } from './layout';

export interface Arrangeable<S> {
  name: string;
  columns?: number;
  lane?: number;
  services: S[];
}

/** One column: its sections, by index, and how many tiles across it would like to be. */
interface Lane {
  cards: number[];
  columns: number;
}

/** The narrowest column tried: a section's name needs the width of two tiles. */
const LEAST_COLUMNS = 2;
/** How many of the starting points are improved. */
const STARTS = 8;
const MAX_LANES = 4;
/** Tile px one blank space is worth: tiles are not shrunk by more than this to be rid of one. */
export const BLANK_PX = 24;

export const cellsOf = (tiles: Span[]) => tiles.reduce((n, t) => n + t.cols * t.rows, 0);

/** Blank tile spaces in a plan's cards. */
export function blankSpaces(plan: Plan, spans: Span[][]): number {
  return plan.lanes.reduce(
    (sum, lane, li) => sum + lane.reduce((n, i, j) => n + gridRows(spans[i], plan.metrics[li].columns[j]) * plan.metrics[li].columns[j] - cellsOf(spans[i]), 0),
    0,
  );
}

/**
 * The tiles in the order that takes the fewest rows: as they are when that does, else with one
 * tile moved, else the largest first. Returns indexes.
 */
export function packTiles(tiles: Span[], columns: number): number[] {
  const asIs = tiles.map((_, i) => i);
  const rows = (order: number[]) => gridRows(order.map((i) => tiles[i]), columns);
  const largest = asIs.toSorted((a, b) => cellsOf([tiles[b]]) - cellsOf([tiles[a]]));
  const least = Math.min(rows(asIs), rows(largest));
  if (rows(asIs) === least) return asIs;
  for (const from of asIs) {
    const rest = asIs.filter((i) => i !== from);
    // The nearest place first, so the tile moves no further than it must.
    for (const to of asIs.toSorted((a, b) => Math.abs(a - from) - Math.abs(b - from))) {
      const order = rest.toSpliced(to, 0, from);
      if (rows(order) === least) return order;
    }
  }
  return largest;
}

/** How good a plan is, least first: the height past the window, then blank spaces against tile size. */
type Score = [over: number, blank: number];

const scoreOf = (plan: Plan, spans: Span[][], height: number): Score => [
  Math.max(0, heightOf(plan.metrics) - height),
  blankSpaces(plan, spans) * BLANK_PX - plan.tile,
];
const better = (a: Score, b: Score) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);

/** Every arrangement one step from this one: a column's width changed, a card moved, or two cards swapped. */
function* steps(lanes: Lane[], maxLanes: number): Generator<Lane[]> {
  for (const [li, lane] of lanes.entries()) {
    for (let c = LEAST_COLUMNS; c <= LANE_TILES; c++) if (c !== lane.columns) yield lanes.with(li, { ...lane, columns: c });
    for (const card of lane.cards) {
      const left = lanes.with(li, { ...lane, cards: lane.cards.filter((i) => i !== card) });
      for (const [to, other] of lanes.entries()) {
        if (to === li) continue;
        // The column may need another width to be any better with the card in it.
        for (let c = LEAST_COLUMNS; c <= LANE_TILES; c++) yield left.with(to, { cards: [...other.cards, card], columns: c }).filter((l) => l.cards.length);
        for (const swap of other.cards) {
          if (swap < card) continue;
          yield left.with(li, { ...lane, cards: [...left[li].cards, swap] }).with(to, { ...other, cards: [...other.cards.filter((i) => i !== swap), card] });
        }
      }
      if (lane.cards.length > 1 && lanes.length < maxLanes) for (let c = LEAST_COLUMNS; c <= LANE_TILES; c++) yield [...left, { cards: [card], columns: c }];
    }
  }
}

/**
 * The sections arranged to leave the least blank room in a window with `available` by
 * `height` px for cards. Null when nothing tried is better than the board as it is.
 */
export function optimizeLayout<T extends Arrangeable<unknown>>(sections: T[], spanOf: (service: T['services'][number]) => Span, available: number, height: number): T[] | null {
  if (!sections.length) return null;
  const spans = sections.map((s) => s.services.map(spanOf));
  const packs = sections.map(() => [] as { order: number[]; spans: Span[] }[]);
  const packed = (i: number, columns: number) => {
    const known = packs[i][columns];
    if (known) return known;
    const order = packTiles(spans[i], columns);
    return (packs[i][columns] = { order, spans: order.map((j) => spans[i][j]) });
  };
  const maxLanes = Math.max(MAX_LANES, new Set(sections.map((s) => s.lane)).size);

  /** Columns read left to right, and cards down them, in the order the sections had. */
  const inOrder = (lanes: Lane[]) => lanes.map((l) => ({ ...l, cards: l.cards.toSorted((a, b) => a - b) })).toSorted((a, b) => a.cards[0] - b.cards[0]);
  const build = (lanes: Lane[]): T[] =>
    inOrder(lanes).flatMap((l, li) =>
      l.cards.map((i) => ({ ...sections[i], lane: li + 1, columns: l.columns, services: packed(i, l.columns).order.map((j) => sections[i].services[j]) })),
    );
  const judge = (lanes: Lane[]): Score | null => {
    const cards = inOrder(lanes).flatMap((l, li) => l.cards.map((i) => ({ lane: li + 1, columns: l.columns, services: packed(i, l.columns).spans })));
    const tiles = cards.map((c) => c.services);
    const plan = planStored(cards, available, height, tiles);
    if (!plan) return null;
    const score = scoreOf(plan, tiles, height);
    // Small tiles are for staying on one screen. A board that scrolls anyway has full-size ones.
    return score[0] && plan.tile < TILE ? null : score;
  };

  const now = planSections(sections, available, height, spans);
  const widest = (cards: number[]) => Math.max(...cards.map((i) => columnsOf(sections[i])));
  const starts: { lanes: Lane[]; score: Score }[] = [];
  const consider = (lanes: number[][]) => {
    const start = lanes.map((cards) => ({ cards, columns: widest(cards) }));
    const score = judge(start);
    if (score) starts.push({ lanes: start, score });
  };
  consider(now.lanes);
  for (const lanes of splits(sections.length, MAX_LANES)) consider(lanes);
  starts.sort((a, b) => a.score[0] - b.score[0] || a.score[1] - b.score[1]);

  let best: { lanes: Lane[] | null; score: Score } = { lanes: null, score: scoreOf(now, spans, height) };
  for (let { lanes, score } of starts.slice(0, STARTS)) {
    for (let improved = true; improved; ) {
      improved = false;
      let next: { lanes: Lane[]; score: Score } | null = null;
      for (const step of steps(lanes, maxLanes)) {
        const s = judge(step);
        if (s && better(s, next?.score ?? score)) next = { lanes: step, score: s };
      }
      if (next) {
        ({ lanes, score } = next);
        improved = true;
      }
    }
    if (better(score, best.score)) best = { lanes, score };
  }
  return best.lanes && build(best.lanes);
}
