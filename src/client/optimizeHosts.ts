// Optimize layout in the Hosts view: the same cards arranged to leave the least blank room in
// them, on one screen where it can. Every service stays on its host, and every box in its parent.
//
// A host's card has no width of its own to set: the plan picks it (hostLayout.ts). So what
// changes here is which column each card is in, and the order of cards, boxes and tiles. As in
// optimize.ts, each arrangement is planned as the board will plan it and judged on that, and the
// most promising ones are improved a step at a time until no step helps.

import { arrangedCards, groupByHost, orderMachines, type HostGroup } from '../shared/hosts';
import type { IntegrationDefinition } from '../shared/integration';
import type { BoardView, ServiceView } from '../shared/types';
import { across, BOX_HEADER, BOX_PAD, fitHosts, HOST_GAP, HOST_HEADER, planMemo, SUB_LINE, type HostLane, type HostSize, type PlacedHost } from './hostLayout';
import { CARD_BORDER, CARD_GAP, CARD_PAD, gridRows, splits, TILE, TILE_GAP } from './layout';
import { BLANK_PX, cellsOf, packTiles } from './optimize';
import { sizeOf } from './span';

/** How many of the starting points are improved. */
const STARTS = 3;
const MAX_LANES = 4;
/** A board this much better, in tile px, is worth moving things for: less is rounding. */
const WORTH = 2;

/** A card or box as drawn: its height, and the px² in it that hold nothing. */
interface Drawn {
  height: number;
  blank: number;
}

function drawRows(boxes: HostSize[], rows: PlacedHost[][], gap: number, depth: number, tile: number): Drawn {
  let height = gap * Math.max(0, rows.length - 1);
  let blank = 0;
  for (const row of rows) {
    const lines = Math.max(...row.map((p) => p.lines));
    const drawn = row.map((p) => draw(boxes[p.index], p, depth, tile, lines));
    // The cards of a row are as tall as its tallest.
    const tallest = Math.max(...drawn.map((d) => d.height));
    height += tallest;
    drawn.forEach((d, i) => (blank += d.blank + (tallest - d.height) * row[i].width));
  }
  return { height, blank };
}

function draw(host: HostSize, p: PlacedHost, depth: number, tile: number, lines: number): Drawn {
  const frame = 2 * ((depth ? BOX_PAD : CARD_PAD) + CARD_BORDER);
  const head = (depth ? BOX_HEADER : HOST_HEADER + (lines - 1) * SUB_LINE) + HOST_GAP;
  const inner = p.width - frame;
  const boxes = drawRows(host.boxes, p.rows, HOST_GAP, depth + 1, tile);
  const rows = p.columns ? gridRows(host.tiles, p.columns) : 0;
  const own = rows ? rows * tile + (rows - 1) * TILE_GAP : 0;
  const ownWidth = p.beside ? across(p.columns, tile) : inner;
  const empty = rows ? ((rows * p.columns - cellsOf(host.tiles)) * ((ownWidth + TILE_GAP) / p.columns) * (tile + TILE_GAP)) : 0;
  if (p.beside) {
    const height = Math.max(own, boxes.height);
    return { height: height + frame + head, blank: empty + boxes.blank + (height - own) * ownWidth + (height - boxes.height) * (inner - ownWidth - TILE_GAP) };
  }
  return { height: own + (own && boxes.height ? HOST_GAP : 0) + boxes.height + frame + head, blank: empty + boxes.blank };
}

/** The room in the cards that holds nothing, in tiles. */
export function blankInHosts(hosts: HostSize[], { lanes, tile }: { lanes: HostLane[]; tile: number }): number {
  return lanes.reduce((sum, l) => sum + drawRows(hosts, l.rows, CARD_GAP, 0, tile).blank, 0) / (tile + TILE_GAP) ** 2;
}

/** A card or box and its order of things. Never changed in place, as plans are remembered by its size. */
interface Node {
  group: HostGroup<ServiceView>;
  size: HostSize;
  boxes: Node[];
}

const nodeOf = (group: HostGroup<ServiceView>, integrations: IntegrationDefinition[]): Node => {
  const boxes = group.boxes.map((b) => nodeOf(b, integrations));
  return { group, size: { ...sizeOf({ ...group, boxes: [] }, integrations), boxes: boxes.map((b) => b.size) }, boxes };
};
const withBoxes = (n: Node, boxes: Node[]): Node => ({ ...n, boxes, size: { ...n.size, boxes: boxes.map((b) => b.size) } });
const withTiles = (n: Node, order: number[]): Node => ({
  ...n,
  group: { ...n.group, services: order.map((i) => n.group.services[i]) },
  size: { ...n.size, tiles: order.map((i) => n.size.tiles[i]) },
});

/** Each way to change one thing inside a card: two boxes of a parent swapped, or a grid's tiles packed for another width. */
function* inside(n: Node): Generator<Node> {
  for (let c = 2; c <= 5; c++) {
    const order = packTiles(n.size.tiles, c);
    if (order.some((i, at) => i !== at)) yield withTiles(n, order);
  }
  for (const [i, box] of n.boxes.entries()) {
    for (let j = i + 1; j < n.boxes.length; j++) yield withBoxes(n, n.boxes.with(i, n.boxes[j]).with(j, box));
    for (const changed of inside(box)) yield withBoxes(n, n.boxes.with(i, changed));
  }
}

/** Every arrangement one step from this one. */
function* steps(lanes: Node[][], maxLanes: number): Generator<Node[][]> {
  for (const [li, lane] of lanes.entries()) {
    for (const [i, card] of lane.entries()) {
      for (const changed of inside(card)) yield lanes.with(li, lane.with(i, changed));
      const left = lanes.with(li, lane.toSpliced(i, 1));
      for (const [to, other] of left.entries()) {
        for (let at = 0; at <= other.length; at++) if (to !== li || at !== i) yield left.with(to, other.toSpliced(at, 0, card)).filter((l) => l.length);
        if (to > li) for (const [j, swap] of other.entries()) yield lanes.with(li, lane.with(i, swap)).with(to, other.with(j, card));
      }
      if (lane.length > 1 && lanes.length < maxLanes) yield left.toSpliced(li + 1, 0, [card]);
    }
  }
}

/** How good a plan is, least first: the height past the window, then blank room against tile size. */
type Score = [over: number, blank: number];
const better = (a: Score, b: Score, by = 0.01) => a[0] < b[0] - 0.5 || (a[0] <= b[0] + 0.5 && a[1] < b[1] - by);

/**
 * What to change on the board for the Hosts view to leave the least blank room in a window
 * with `available` by `height` px for cards. Null when nothing tried is better than it is now.
 */
export function optimizeHosts(board: BoardView, integrations: IntegrationDefinition[], available: number, height: number): Pick<BoardView, 'hosts' | 'hostColumns' | 'sections'> | null {
  const hosts = board.hosts ?? [];
  const { groups, runs } = arrangedCards(groupByHost(hosts, board.sections.flatMap((s) => s.services)), board.hostColumns);
  if (!groups.length) return null;
  const nodes = groups.map((g) => nodeOf(g, integrations));
  const memo = planMemo();
  const plan = (cards: Node[], perLane: number[] | null) => {
    const sizes = cards.map((n) => n.size);
    const fitted = fitHosts(sizes, available, height, perLane, memo);
    const over = Math.max(0, ...fitted.lanes.map((l) => l.height - height));
    return { ...fitted, score: [over, blankInHosts(sizes, fitted) * BLANK_PX - fitted.tile] as Score };
  };
  const judge = (lanes: Node[][]): Score | null => {
    const { lanes: drawn, tile, score } = plan(lanes.flat(), lanes.map((l) => l.length));
    // Columns the window has no room for are worked out instead, and would not be what was saved.
    if (drawn.length !== lanes.length || drawn.some((l, i) => l.rows.flat().length !== lanes[i].length)) return null;
    // Small tiles are for staying on one screen. A board that scrolls anyway has full-size ones.
    return score[0] && tile < TILE ? null : score;
  };

  const now = plan(nodes, runs);
  const starts: { lanes: Node[][]; score: Score }[] = [];
  const consider = (lanes: Node[][]) => {
    const score = judge(lanes);
    if (score) starts.push({ lanes, score });
  };
  consider(now.lanes.map((l) => l.rows.flat().map((p) => nodes[p.index])));
  for (const lanes of splits(nodes.length, MAX_LANES)) consider(lanes.map((l) => l.map((i) => nodes[i])));
  starts.sort((a, b) => a.score[0] - b.score[0] || a.score[1] - b.score[1]);

  const maxLanes = Math.max(MAX_LANES, now.lanes.length);
  let best: { lanes: Node[][] | null; score: Score } = { lanes: null, score: now.score };
  for (let { lanes, score } of starts.slice(0, STARTS)) {
    for (let improved = true; improved; ) {
      improved = false;
      let next: { lanes: Node[][]; score: Score } | null = null;
      for (const step of steps(lanes, maxLanes)) {
        const s = judge(step);
        if (s && better(s, next?.score ?? score)) next = { lanes: step, score: s };
      }
      if (next) {
        ({ lanes, score } = next);
        improved = true;
      }
    }
    if (better(score, best.score, WORTH)) best = { lanes, score };
  }
  if (!best.lanes) return null;

  // Many arrangements are as good as each other. Any two cards that swapped order go back where that
  // costs nothing, and columns read left to right by their earliest card.
  const was = (n: Node) => groups.findIndex((g) => g.name === n.group.name);
  const byFirst = (lanes: Node[][]) => lanes.toSorted((a, b) => Math.min(...a.map(was)) - Math.min(...b.map(was)));
  const limit = best.score;
  let lanes = byFirst(best.lanes);
  for (let swapped = true; swapped; ) {
    swapped = false;
    const flat = lanes.flatMap((l, li) => l.map((n, i) => ({ n, li, i })));
    search: for (const [x, a] of flat.entries()) {
      for (const b of flat.slice(x + 1)) {
        if (was(a.n) < was(b.n)) continue;
        const back = lanes.map((l, li) => l.map((n, i) => (li === a.li && i === a.i ? b.n : li === b.li && i === b.i ? a.n : n)));
        const score = judge(back);
        if (!score || better(limit, score)) continue;
        lanes = back;
        swapped = true;
        break search;
      }
    }
  }
  return changes(board, byFirst(lanes), groups);
}

/** The arrangement as the board keeps it: the columns, the order of the hosts, and the tiles' places on them. */
function changes(board: BoardView, lanes: Node[][], before: HostGroup<ServiceView>[]): Pick<BoardView, 'hosts' | 'hostColumns' | 'sections'> {
  const hostColumns = lanes.map((l) => l.map((n) => n.group.name));
  let hosts = orderMachines(board.hosts ?? [], hostColumns.flat());

  const ids = new Map<string, string>();
  const note = (g: HostGroup<ServiceView>) => {
    ids.set(g.name, g.services.map((s) => s.id).join('\n'));
    g.boxes.forEach(note);
  };
  before.forEach(note);
  const place = new Map<string, number>();
  const visit = (n: Node) => {
    // Hosts keep their list order among the others inside the same parent.
    hosts = orderMachines(hosts, n.boxes.map((b) => b.group.name));
    if (n.group.services.map((s) => s.id).join('\n') !== ids.get(n.group.name)) n.group.services.forEach((s, i) => place.set(s.id, i + 1));
    n.boxes.forEach(visit);
  };
  lanes.flat().forEach(visit);
  const sections = place.size ? board.sections.map((s) => ({ ...s, services: s.services.map((v) => (place.has(v.id) ? { ...v, hostOrder: place.get(v.id) } : v)) })) : board.sections;
  return { hostColumns, hosts, sections };
}
