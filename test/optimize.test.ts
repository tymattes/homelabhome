import { describe, expect, it } from 'vitest';
import { gridRows, heightOf, MIN_TILE, planSections, TILE, type Span } from '../src/client/layout';
import { blankSpaces, optimizeLayout, packTiles } from '../src/client/optimize';

interface Svc {
  id: string;
  span: Span;
}
const one: Span = { cols: 1, rows: 1 };
const wide: Span = { cols: 2, rows: 1 };
const large: Span = { cols: 2, rows: 2 };
const section = (name: string, spans: Span[], more: { lane?: number; columns?: number } = {}) => ({
  name,
  ...more,
  services: spans.map((span, i): Svc => ({ id: `${name}-${i}`, span })),
});
type Sec = ReturnType<typeof section>;
const ones = (n: number) => Array<Span>(n).fill(one);

const drawn = (sections: Sec[], width: number, height: number) => {
  const spans = sections.map((s) => s.services.map((v) => v.span));
  const plan = planSections(sections, width, height, spans);
  return { tile: plan.tile, height: heightOf(plan.metrics), blank: blankSpaces(plan, spans), columns: plan.metrics.map((m) => m.columns) };
};
const optimize = (sections: Sec[], width: number, height: number) => optimizeLayout(sections, (v) => v.span, width, height);
const contents = (sections: Sec[]) => Object.fromEntries(sections.map((s) => [s.name, s.services.map((v) => v.id).toSorted()]));

// Three columns: two narrow ones, and a tall one between them that shrinks the tiles.
const board = [
  section('Network', [wide, wide, wide, one], { lane: 1, columns: 2 }),
  section('Hosting', [wide, wide, wide, one, one], { lane: 2 }),
  section('Tools', [wide, ...ones(10)], { lane: 2 }),
  section('Home', ones(4), { lane: 3, columns: 2 }),
];

describe('optimizing the layout', () => {
  it('makes the board fit with larger tiles and no more blank space', () => {
    const before = drawn(board, 1384, 780);
    const after = drawn(optimize(board, 1384, 780)!, 1384, 780);
    expect(before.tile).toBeLessThan(TILE);
    expect(after.tile).toBe(TILE);
    expect(after.blank).toBeLessThanOrEqual(before.blank);
    expect(after.height).toBeLessThanOrEqual(780);
  });

  it('brings a board that scrolls onto one screen', () => {
    const tall = Array.from({ length: 6 }, (_, i) => section(`S${i}`, ones(4), { lane: 1, columns: 2 }));
    expect(drawn(tall, 1384, 900).height).toBeGreaterThan(900);
    expect(drawn(optimize(tall, 1384, 900)!, 1384, 900).height).toBeLessThanOrEqual(900);
  });

  it('keeps every section, and every service in its section', () => {
    const after = optimize(board, 1384, 780)!;
    expect(contents(after)).toEqual(contents(board));
  });

  it('leaves the board it was given alone, and gives every section a column', () => {
    const before = JSON.stringify(board);
    const after = optimize(board, 1384, 780)!;
    expect(JSON.stringify(board)).toBe(before);
    expect(after.every((s) => s.lane && s.columns! >= 2 && s.columns! <= 4)).toBe(true);
  });

  it('finds nothing more to do on a board it has just optimized', () => {
    expect(optimize(optimize(board, 1384, 780)!, 1384, 780)).toBeNull();
  });

  it('changes nothing when the board has no blank space and full-size tiles', () => {
    expect(optimize([section('A', ones(4), { lane: 1, columns: 2 }), section('B', ones(4), { lane: 2, columns: 2 })], 1384, 780)).toBeNull();
    expect(optimize([], 1384, 780)).toBeNull();
  });

  it('is never worse, whatever the window, and only shrinks tiles to stay on one screen', () => {
    const many = Array.from({ length: 9 }, (_, i) => section(`S${i}`, [...ones(1 + ((i * 5) % 7)), ...(i % 2 ? [wide] : []), ...(i % 4 ? [] : [large])]));
    for (const sections of [board, many]) {
      for (const [w, h] of [[900, 600], [1224, 640], [1384, 780], [1864, 960], [2504, 1300]]) {
        const next = optimize(sections, w, h);
        if (!next) continue;
        const before = drawn(sections, w, h);
        const after = drawn(next, w, h);
        expect(Math.max(0, after.height - h)).toBeLessThanOrEqual(Math.max(0, before.height - h));
        expect(after.tile).toBeGreaterThanOrEqual(MIN_TILE);
        if (after.height > h) expect(after.tile).toBe(TILE);
        expect(contents(next)).toEqual(contents(sections));
      }
    }
  });
});

describe('packing a card’s tiles', () => {
  const rows = (tiles: Span[], columns: number) => gridRows(packTiles(tiles, columns).map((i) => tiles[i]), columns);

  it('keeps the order when it leaves no more rows than any other', () => {
    expect(packTiles([one, wide, one, one], 3)).toEqual([0, 1, 2, 3]);
  });

  it('moves one tile when that saves a row', () => {
    // Three across: the two single tiles share a row, and neither wide one gets a partner.
    const tiles = [one, one, wide, wide];
    expect(gridRows(tiles, 3)).toBe(3);
    expect(rows(tiles, 3)).toBe(2);
    const order = packTiles(tiles, 3);
    expect(order.toSorted()).toEqual([0, 1, 2, 3]);
    expect(order).toEqual([1, 2, 0, 3]);
    expect(packTiles([], 3)).toEqual([]);
  });
});
