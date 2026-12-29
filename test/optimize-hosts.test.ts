import { describe, expect, it } from 'vitest';
import { fitHosts } from '../src/client/hostLayout';
import { blankInHosts, optimizeHosts } from '../src/client/optimizeHosts';
import { rebaseBoard, savedMoves } from '../src/client/reorder';
import { sizeOf } from '../src/client/span';
import { parseBoard } from '../src/server/store';
import { SEED_YAML } from '../src/server/seed';
import { arrangedCards, groupByHost, hostRows, placeName, placeOf } from '../src/shared/hosts';
import type { IntegrationDefinition } from '../src/shared/integration';
import type { BoardView } from '../src/shared/types';

const integrations = [{ id: 'pihole', tile: { size: 'small' } }] as unknown as IntegrationDefinition[];
const demo = parseBoard(SEED_YAML) as unknown as BoardView;

const drawn = (board: BoardView, width: number, height: number) => {
  const { groups, runs } = arrangedCards(groupByHost(board.hosts ?? [], board.sections.flatMap((s) => s.services)), board.hostColumns);
  const sizes = groups.map((g) => sizeOf(g, integrations));
  const plan = fitHosts(sizes, width, height, runs);
  return { blank: blankInHosts(sizes, plan), tile: plan.tile, height: Math.max(...plan.lanes.map((l) => l.height)) };
};
const optimized = (board: BoardView, width: number, height: number) => {
  const changed = optimizeHosts(board, integrations, width, height);
  return changed && { ...board, ...changed };
};
/** Which host each service is on, and what each host is inside. */
const places = (b: BoardView) => Object.fromEntries(b.sections.flatMap((s) => s.services.map((v) => [v.id, placeName(placeOf(v, b.hosts!))])));
const parents = (b: BoardView) => Object.fromEntries(hostRows(b.hosts!).map((r) => [r.host.name, r.parent]));

describe('blank room in the Hosts view', () => {
  const tiles = (n: number) => Array.from({ length: n }, () => ({ cols: 1, rows: 1 }));

  it('is nothing in a card its tiles fill, and a tile for each empty place', () => {
    const full = [{ tiles: tiles(4), boxes: [] }];
    expect(blankInHosts(full, fitHosts(full, 700, 5000))).toBeCloseTo(0);
    // Too narrow for more than two across: the third tile leaves a place beside it.
    const three = [{ tiles: tiles(3), boxes: [] }];
    expect(blankInHosts(three, fitHosts(three, 340, 5000))).toBeCloseTo(1, 1);
  });

  it('counts the room under a card shorter than the one beside it', () => {
    const uneven = [{ tiles: tiles(1), boxes: [] }, { tiles: tiles(1), boxes: [{ tiles: tiles(1), boxes: [] }] }];
    const plan = fitHosts(uneven, 900, 5000, [2]);
    expect(plan.lanes[0].rows).toHaveLength(1);
    expect(blankInHosts(uneven, plan)).toBeGreaterThan(0);
  });
});

describe('optimizing the Hosts view', () => {
  it('leaves less blank room, on one screen still', () => {
    const before = drawn(demo, 1384, 780);
    const after = drawn(optimized(demo, 1384, 780)!, 1384, 780);
    expect(after.blank).toBeLessThan(before.blank);
    expect(after.height).toBeLessThanOrEqual(780);
  });

  it('keeps every service on its host and in its section, and every box in its parent', () => {
    const after = optimized(demo, 1384, 780)!;
    expect(places(after)).toEqual(places(demo));
    expect(parents(after)).toEqual(parents(demo));
    expect(after.sections.map((s) => [s.name, s.lane, s.services.map((v) => v.id)])).toEqual(demo.sections.map((s) => [s.name, s.lane, s.services.map((v) => v.id)]));
  });

  it('puts every card in one column, once', () => {
    const cards = groupByHost(demo.hosts!, demo.sections.flatMap((s) => s.services)).map((g) => g.name);
    expect(optimized(demo, 1384, 780)!.hostColumns!.flat().toSorted()).toEqual(cards.toSorted());
  });

  it('keeps the order the cards had where another is no better', () => {
    const columns = optimized(demo, 1384, 780)!.hostColumns!;
    expect(columns[0][0]).toBe('NAS');
    const order = columns.flat();
    expect(order.indexOf('DNS Pi 1')).toBeLessThan(order.indexOf('DNS Pi 2'));
  });

  it('is a move that can be saved and undone', () => {
    const before = JSON.stringify(demo);
    const after = optimized(demo, 1384, 780)!;
    expect(JSON.stringify(demo)).toBe(before);
    expect(savedMoves(demo, rebaseBoard(after, demo, demo))?.hosts?.columns).toEqual(after.hostColumns);
  });

  it('finds nothing more to do on a board it has just optimized', () => {
    expect(optimized(optimized(demo, 1384, 780)!, 1384, 780)).toBeNull();
  });

  it('is never worse, whatever the window', () => {
    for (const [w, h] of [[900, 600], [1100, 640], [1384, 780], [1864, 960], [2504, 1300]]) {
      const next = optimized(demo, w, h);
      if (!next) continue;
      const before = drawn(demo, w, h);
      const after = drawn(next, w, h);
      expect(Math.max(0, after.height - h)).toBeLessThanOrEqual(Math.max(0, before.height - h) + 0.5);
      if (before.height <= h) expect(after.blank * 24 - after.tile).toBeLessThan(before.blank * 24 - before.tile);
    }
  });

  it('reorders a host’s tiles only on that host, and for this view only', () => {
    const svc = (id: string, live = false) => ({ id, name: id, kind: 'tracked', url: 'http://192.0.2.9', ...(live ? { integration: { type: 'pihole', fields: {}, saved: [] } } : {}) });
    // Three across, two plain tiles and then two wide ones leave holes until one moves.
    const board = { name: 'B', hosts: [{ name: 'Box', address: '192.0.2.9' }], sections: [{ name: 'S', services: [svc('a'), svc('b'), svc('c', true), svc('d', true)] }] } as unknown as BoardView;
    const after = optimized(board, 500, 400)!;
    expect(drawn(after, 500, 400).blank).toBeLessThan(drawn(board, 500, 400).blank);
    expect(after.sections[0].services.map((v) => v.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(after.sections[0].services.map((v) => v.hostOrder).toSorted()).toEqual([1, 2, 3, 4]);
  });

  it('has nothing to do with no hosts', () => {
    expect(optimizeHosts({ name: 'B', sections: [] }, integrations, 1384, 780)).toBeNull();
  });
});
