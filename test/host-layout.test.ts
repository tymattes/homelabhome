import { describe, expect, it } from 'vitest';
import { fitHosts, planHosts, type HostLane, type HostSize, type PlacedHost } from '../src/client/hostLayout';
import { CARD_GAP, gridRows, type Span } from '../src/client/layout';

const plain = (n: number): Span[] => Array.from({ length: n }, () => ({ cols: 1, rows: 1 }));
const card = (n: number, boxes: HostSize[] = []): HostSize => ({ tiles: plain(n), boxes });
// The demo board: NAS with TrueNAS apps with Portainer, then seven more cards.
const DEMO = [card(2, [card(5, [card(5)])]), card(3), card(1), card(1), card(1), card(2), card(2), card(1)];
const indexes = (lanes: HostLane[]) => lanes.map((l) => l.rows.map((r) => r.map((p) => p.index)));
const total = (lanes: HostLane[]) => lanes.reduce((w, l) => w + l.width, CARD_GAP * (lanes.length - 1));

/** Every grid's columns fit the width it was given, at every depth. */
function check(p: PlacedHost, h: HostSize, depth = 0) {
  const inner = p.width - 2 * ((depth ? 10 : 12) + 1.5);
  const own = p.columns * 160 - 10;
  if (h.tiles.length) expect(own).toBeLessThanOrEqual(inner + 0.02);
  const room = p.beside ? inner - own - 10 : inner;
  for (const row of p.rows) {
    expect(row.reduce((w, b) => w + b.width, 10 * (row.length - 1))).toBeLessThanOrEqual(room + 0.02);
    row.forEach((b) => check(b, h.boxes[b.index], depth + 1));
  }
}

describe('the Hosts view’s cards', () => {
  it('come out as the canvas draws them at 1440px', () => {
    const lanes = planHosts(DEMO, 1384);
    expect(indexes(lanes)).toEqual([[[0], [1, 2, 3]], [[4], [5], [6], [7]]]);
    expect(lanes.map((l) => l.width)).toEqual([1023, 337]);
    const nas = lanes[0].rows[0][0];
    expect(nas).toMatchObject({ columns: 1, beside: true });
    expect(nas.rows[0][0]).toMatchObject({ columns: 5, beside: false });
    expect(nas.rows[0][0].rows[0][0].columns).toBe(5);
  });

  it('fit any window, keeping the order', () => {
    for (let w = 640; w <= 3900; w += 130) {
      const lanes = planHosts(DEMO, w);
      expect(total(lanes)).toBeLessThanOrEqual(w);
      expect(indexes(lanes).flat(2)).toEqual(DEMO.map((_, i) => i));
      lanes.forEach((l) => l.rows.forEach((r) => r.forEach((p) => check(p, DEMO[p.index]))));
    }
  });

  it('shrink their tiles to fit the window’s height, and scroll at full size when they can’t', () => {
    const { tile, lanes } = fitHosts(DEMO, 1384, 700);
    expect(tile).toBeLessThan(150);
    expect(total(lanes)).toBeLessThanOrEqual(1384);
    lanes.forEach((l) => expect(l.height).toBeLessThanOrEqual(700));
    expect(fitHosts(DEMO, 1384, 5000).tile).toBe(150);
    expect(fitHosts(DEMO, 1384, 200)).toEqual({ tile: 150, lanes: planHosts(DEMO, 1384) });
  });

  it('make room for a host’s address and detail, on two lines where one is too short', () => {
    // An address of 12 characters and a detail of 21, over a single tile.
    const small = planHosts([{ ...card(1), sub: [12, 21] }], 1384)[0];
    expect(small.rows[0][0].lines).toBe(2);
    expect(small.width - 27).toBeGreaterThanOrEqual(21 * 6.6 + 35);
    expect(small.height).toBe(planHosts([card(1)], 1384)[0].height + 14);
    expect(planHosts([{ ...card(3), sub: [12, 21] }], 1384)[0].rows[0][0].lines).toBe(1);
    // A very long detail does not stretch its card past two tiles.
    expect(planHosts([{ ...card(1), sub: [200] }], 1384)[0].width).toBe(337);
  });

  it('give a live tile its two columns, even alone in the column beside the boxes', () => {
    const live: Span = { cols: 2, rows: 1 };
    const [lane] = planHosts([{ tiles: [live], boxes: [card(2)] }], 1384);
    expect(lane.rows[0][0]).toMatchObject({ columns: 2, beside: true });
    expect(planHosts([{ tiles: [live], boxes: [] }], 1384)[0].rows[0][0].columns).toBe(2);
  });

  it('leave out the column beside the boxes when the host has no services of its own', () => {
    expect(planHosts([card(0, [card(2)])], 1384)[0].rows[0][0]).toMatchObject({ columns: 0, beside: false });
  });

  it('pack tiles as the grid does', () => {
    expect(gridRows([], 3)).toBe(0);
    expect(gridRows([...plain(1), { cols: 2, rows: 2 }, ...plain(1)], 3)).toBe(2);
    expect(gridRows([...plain(2), { cols: 2, rows: 1 }, ...plain(1)], 3)).toBe(2);
  });

  it('has nothing to draw for no cards', () => {
    expect(planHosts([], 1384)).toEqual([]);
  });
});
