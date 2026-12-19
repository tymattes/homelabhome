import { describe, expect, it } from 'vitest';
import { columnsOf, NARROW, NARROW_QUERY, narrowTile, planBoard, planNarrow, planSections } from '../src/client/layout';
import { parseBoard } from '../src/server/store';
import { SEED_YAML } from '../src/server/seed';

const sizes = parseBoard(SEED_YAML).sections.map((s) => ({ columns: columnsOf(s), tiles: s.services.length }));

describe('board layout', () => {
  it('draws the canvas arrangement at 1440: Network and Home Automation over Hosting / NAS, Tools beside', () => {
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
    expect(planNarrow([])).toEqual({ lanes: [], metrics: [] });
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
