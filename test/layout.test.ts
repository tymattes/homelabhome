import { describe, expect, it } from 'vitest';
import { columnsOf, MIN_TILE, NARROW, NARROW_QUERY, narrowTile, planBoard, planFromKey, planKey, planNarrow, planSections, TILE, type Plan } from '../src/client/layout';
import { parseBoard } from '../src/server/store';
import { SEED_YAML } from '../src/server/seed';

const sizes = parseBoard(SEED_YAML).sections.map((s) => ({ columns: columnsOf(s), tiles: s.services.map(() => ({ cols: 1, rows: 1 })) }));

describe('board layout', () => {
  it('draws the designed arrangement at 1440: Network and Home Automation over Hosting / NAS, Tools beside', () => {
    const plan = planBoard(sizes, 1440 - 56);
    expect(plan.lanes).toEqual([[0, 1, 2], [3]]);
    expect(plan.metrics[0].rows).toEqual([[0, 1], [2]]);
    expect(plan.metrics.map((m) => m.width)).toEqual([690, 657]);
  });

  it('falls back to one lane when two do not fit', () => {
    expect(planBoard(sizes, 900).lanes).toEqual([[0, 1, 2, 3]]);
  });

  it('sizes a section without columns from how many tiles it holds', () => {
    expect(columnsOf({ services: [1] })).toBe(2);
    expect(columnsOf({ services: [1, 2, 3] })).toBe(3);
    expect(columnsOf({ services: Array(9) })).toBe(4);
    expect(columnsOf({ columns: 2, services: Array(9) })).toBe(2);
  });

  it('draws stored lanes as they are: each a stack, in file order, the rest in the last lane', () => {
    const s = parseBoard(SEED_YAML).sections;
    const lanes = [1, 1, 2, undefined];
    const plan = planSections(s.map((x, i) => ({ ...x, lane: lanes[i] })), 1440 - 56);
    expect(plan.lanes).toEqual([[0, 1], [2, 3]]);
    // One card to a row: Network over Home Automation, not side by side.
    expect(plan.metrics[0].rows).toEqual([[0], [1]]);
    expect(plan.metrics[0].width).toBe(337);
  });

  it('works lanes out when none are stored, or when the stored ones do not fit', () => {
    const s = parseBoard(SEED_YAML).sections;
    expect(planSections(s, 1440 - 56).lanes).toEqual([[0, 1, 2], [3]]);
    const four = s.map((x, i) => ({ ...x, lane: i + 1 }));
    expect(planSections(four, 2400).lanes).toEqual([[0], [1], [2], [3]]);
    expect(planSections(four, 1384).lanes).toEqual([[0, 1, 2], [3]]);
  });
});

describe('fitting the window', () => {
  const sections = (...lanes: [tiles: number, lane?: number, columns?: number][]) =>
    lanes.map(([n, lane, columns]) => ({ lane, columns, services: Array(n).fill(0) }));
  // Network and Tools in one column, Home Automation, then Hosting / NAS.
  const arranged = sections([4, 1, 2], [11, 1], [4, 2, 2], [5, 3]);
  const width = (p: Plan) => p.metrics.reduce((w, m) => w + m.width, 16 * (p.lanes.length - 1));
  const height = (p: Plan) => Math.max(...p.metrics.map((m) => m.height));

  it('shrinks tiles only as far as it must, keeping the arranged columns', () => {
    const plan = planSections(arranged, 1375, 680);
    expect(plan.lanes).toEqual([[0, 1], [2], [3]]);
    expect(plan.tile).toBeGreaterThan(125);
    expect(plan.tile).toBeLessThan(TILE);
    expect(width(plan)).toBeLessThanOrEqual(1375);
    expect(height(plan)).toBeLessThanOrEqual(680);
  });

  it('keeps full-size tiles where they fit', () => {
    expect(planSections(arranged, 1864, 960).tile).toBe(TILE);
    expect(planSections(sections([4], [11], [4], [5]), 1864, 960).tile).toBe(TILE);
  });

  it('fits worked-out columns too', () => {
    const plan = planSections(sections([4], [11], [4], [5]), 1375, 680);
    expect(plan.tile).toBeGreaterThanOrEqual(MIN_TILE);
    expect(width(plan)).toBeLessThanOrEqual(1375);
    expect(height(plan)).toBeLessThanOrEqual(680);
    expect(plan.lanes.flat()).toEqual([0, 1, 2, 3]);
  });

  it('scrolls with full-size tiles when the window is too small for any', () => {
    expect(planSections(sections([40, 1], [40, 2]), 1375, 300).tile).toBe(TILE);
    expect(planSections(sections([40], [40]), 1375, 300).tile).toBe(TILE);
  });

  it('draws every card as wide as its lane, so none leaves a hole beside it', () => {
    const [lane] = planSections(sections([4, 1, 2], [11, 1]), 1375).metrics;
    expect(lane.columns).toEqual([4, 4]);
  });

  it('plans a board of many sections as it always has', () => {
    const twenty = sections(...Array.from({ length: 20 }, (): [number] => [5]));
    const plan = planSections(twenty, 2400, 1200);
    expect([plan.tile, plan.lanes.map((l) => l.length), plan.metrics.map((m) => [m.width, m.height])]).toEqual([124, [2, 6, 6, 6], [[285, 910], [687, 1154], [687, 1154], [687, 1154]]]);
  });

  it('plans from a key that only what affects the layout changes', () => {
    const spans = arranged.map((s) => s.services.map(() => ({ cols: 1, rows: 1 })));
    const key = planKey(arranged, spans);
    expect(planFromKey(key, false, 1375, 680)).toEqual(planSections(arranged, 1375, 680, spans));
    expect(planFromKey(key, true, 1375, 680)).toEqual(planNarrow(arranged));
    expect(planKey(arranged.map((s) => ({ ...s, name: 'other' })), spans)).toBe(key);
    expect(planKey(arranged.map((s) => ({ ...s, lane: 1 })), spans)).not.toBe(key);
    expect(planKey(arranged, [[{ cols: 2, rows: 1 }], ...spans.slice(1)])).not.toBe(key);
  });

  it('counts the room a live tile takes', () => {
    const spans = [[{ cols: 2, rows: 2 }, { cols: 1, rows: 1 }]];
    const plan = planSections(sections([2, 1]), 1375, 680, spans);
    // Two across: the live tile's two rows, then the plain one under it.
    expect(plan.metrics[0].height).toBe(27 + 28 + 3 * TILE + 2 * 10);
  });
});

describe('board layout on a phone', () => {
  const s = parseBoard(SEED_YAML).sections;

  it('draws one lane, one card to a row, in file order when no lanes are stored', () => {
    const plan = planNarrow(s);
    expect(plan.lanes).toEqual([[0, 1, 2, 3]]);
    expect(plan.metrics[0].rows).toEqual([[0], [1], [2], [3]]);
  });

  it('reads stored lanes one after another, left to right, each top to bottom', () => {
    const lanes = [2, 1, 2, 1];
    const plan = planNarrow(s.map((x, i) => ({ ...x, lane: lanes[i] })));
    expect(plan.lanes).toEqual([[1, 3, 0, 2]]);
  });

  it('puts a section with no lane in the last lane, as the wide board does', () => {
    const lanes = [1, undefined, 2, 1];
    expect(planNarrow(s.map((x, i) => ({ ...x, lane: lanes[i] }))).lanes).toEqual([[0, 3, 1, 2]]);
  });

  it('only reads the lanes: the sections it is given are left as they were', () => {
    const withLanes = s.map((x, i) => ({ ...x, lane: 4 - i }));
    const before = JSON.stringify(withLanes);
    planNarrow(withLanes);
    expect(JSON.stringify(withLanes)).toBe(before);
  });

  it('draws an empty board as no lanes', () => {
    expect(planNarrow([])).toEqual({ lanes: [], metrics: [], tile: 150 });
  });

  it('sizes tiles from the board width, three across: 109px on a 390px phone', () => {
    expect(narrowTile(390)).toBe(109);
    expect(narrowTile(375)).toBe(104);
    expect(narrowTile(699)).toBeGreaterThan(narrowTile(390));
    // never so small a tile cannot hold its name and dot
    expect(narrowTile(100)).toBe(48);
  });

  it('switches at the same width as styles.css', () => {
    expect(NARROW).toBe(700);
    expect(NARROW_QUERY).toBe('(max-width: 699px)');
  });
});
