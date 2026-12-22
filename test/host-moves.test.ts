// Edit mode in the Hosts view: where a dragged tile, card or box lands, and what that saves.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fitHosts, type HostSize } from '../src/client/hostLayout';
import { rebaseBoard, savedMoves } from '../src/client/reorder';
import { parseBoard, Store } from '../src/server/store';
import { arrangedCards, dropTile, groupByHost, orderMachines, type TileDrop } from '../src/shared/hosts';
import type { Board, BoardView } from '../src/shared/types';

const YAML = `name: Test
hosts:
  - { name: NAS, address: 192.0.2.10 }
  - { name: Apps, in: NAS }
  - { name: Pi, address: 192.0.2.11 }
  - { name: Spare, address: 192.0.2.12 }
sections:
  - name: One
    services:
      - { name: A, url: "http://192.0.2.10:1" }
      - { name: B, url: "http://192.0.2.10:2" }
      - { name: C, url: "http://192.0.2.11" }
  - name: Two
    services:
      - { name: D, url: "http://192.0.2.10:4", host: Apps }
      - { name: E, url: "http://192.0.2.10:5" }
      - { name: F, url: "https://f.example.com", kind: external }
`;
const view = (b: Board) => b as unknown as BoardView;
const board = () => view(parseBoard(YAML));
const on = (host: string, target: string | null = null, after = true): TileDrop => ({ at: { at: 'host', name: host }, target, after });
const tilesOf = (b: BoardView, name: string) => {
  const find = (gs: ReturnType<typeof groupByHost<(typeof b.sections)[0]['services'][0]>>): string[] | undefined => {
    for (const g of gs) {
      if (g.name === name) return g.services.map((s) => s.name);
      const inside = find(g.boxes);
      if (inside) return inside;
    }
  };
  return find(groupByHost(b.hosts ?? [], b.sections.flatMap((s) => s.services)));
};
const drop = (b: BoardView, id: string, to: TileDrop): BoardView => ({ ...b, sections: dropTile(b.sections, b.hosts!, id, to) });
const service = (b: BoardView, id: string) => b.sections.flatMap((s) => s.services).find((s) => s.id === id)!;

const store = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'hlh-moves-')), 'services.yaml');
  writeFileSync(path, YAML);
  return { s: new Store(path), read: () => view(parseBoard(readFileSync(path, 'utf8'))) };
};

describe('dropping a tile in the Hosts view', () => {
  it('reorders its host without touching the sections', () => {
    const b = drop(board(), 'e', on('NAS', 'a', false));
    expect(tilesOf(b, 'NAS')).toEqual(['E', 'A', 'B']);
    expect(service(b, 'e').host).toBeUndefined();
    expect(b.sections.map((s) => s.services.map((v) => v.name))).toEqual([['A', 'B', 'C'], ['D', 'E', 'F']]);
  });

  it('sets the host on another, and goes back to automatic where the address leads', () => {
    const b = drop(board(), 'a', on('Apps', 'd', true));
    expect(tilesOf(b, 'Apps')).toEqual(['D', 'A']);
    expect(service(b, 'a').host).toBe('Apps');
    const back = drop(b, 'a', on('NAS'));
    expect(service(back, 'a').host).toBeUndefined();
    expect(tilesOf(back, 'NAS')).toEqual(['B', 'E', 'A']);
  });

  it('refuses Off network to what is on it, and does nothing where it already is', () => {
    const b = board();
    expect(dropTile(b.sections, b.hosts!, 'a', { at: { at: 'off-network' }, target: null, after: true })).toBe(b.sections);
    expect(dropTile(b.sections, b.hosts!, 'e', on('NAS'))).toBe(b.sections);
    expect(dropTile(b.sections, b.hosts!, 'a', on('NAS', 'b', false))).toBe(b.sections);
    expect(dropTile(b.sections, b.hosts!, 'a', on('NAS', 'a', true))).toBe(b.sections);
  });
});

describe('arranged host cards', () => {
  it('go in their columns, the ones not named last, and names of no card are skipped', () => {
    const cards = ['NAS', 'Pi', 'Off network'].map((name) => ({ name }));
    expect(arrangedCards(cards, [['Off network'], ['Spare'], ['NAS']])).toEqual({ groups: [{ name: 'Off network' }, { name: 'NAS' }, { name: 'Pi' }], runs: [1, 2] });
    expect(arrangedCards(cards, undefined).runs).toBeNull();
    expect(arrangedCards(cards, [['Spare']]).runs).toBeNull();
  });

  it('are planned in those columns, and worked out where they do not fit', () => {
    const card: HostSize = { tiles: [{ cols: 1, rows: 1 }], boxes: [] };
    const plan = (width: number, runs: number[]) => fitHosts([card, card, card], width, 900, runs).lanes.map((l) => l.rows.flat().map((p) => p.index));
    expect(plan(1384, [1, 2])).toEqual([[0], [1, 2]]);
    expect(plan(1384, [2, 1])).toEqual([[0, 1], [2]]);
    expect(plan(300, [1, 1, 1])).toEqual([[0, 1, 2]]);
  });

  it('take the list of hosts with them, boxes and undrawn hosts staying put', () => {
    expect(orderMachines(board().hosts!, ['Off network', 'Pi', 'NAS']).map((h) => h.name)).toEqual(['Pi', 'Apps', 'NAS', 'Spare']);
  });
});

describe('saving them', () => {
  it('writes only what moved, and reads back the same', () => {
    const { s, read } = store();
    const now = view(s.board);
    expect(savedMoves(now, now)).toBeNull();
    const next = { ...drop(now, 'c', on('Apps', 'd', false)), hostColumns: [['Off network'], ['NAS']] };
    const input = savedMoves(now, next)!;
    expect(input.hosts).toEqual({
      columns: [['Off network'], ['NAS']],
      tiles: [
        { id: 'c', host: 'Apps', order: 1 },
        { id: 'd', host: 'Apps', order: 2 },
      ],
    });
    s.layout(input);
    expect(tilesOf(read(), 'Apps')).toEqual(['C', 'D']);
    expect(read().hostColumns).toEqual([['Off network'], ['NAS']]);
    expect(savedMoves(read(), next)).toBeNull();
  });

  it('keeps the place through an edit, and drops it when the form changes the host', () => {
    const { s, read } = store();
    s.layout(savedMoves(view(s.board), drop(view(s.board), 'e', on('NAS', 'a', false)))!);
    s.update('e', { name: 'E', url: 'http://192.0.2.10:55', section: 'Two' });
    expect(service(read(), 'e').hostOrder).toBe(1);
    s.update('e', { name: 'E', url: 'http://192.0.2.10:55', section: 'Two', host: 'Pi' });
    expect(service(read(), 'e').hostOrder).toBeUndefined();
  });

  it('follows a host renamed, removed or reordered in its window', () => {
    const { s, read } = store();
    s.layout({ ...savedMoves(view(s.board), { ...view(s.board), hostColumns: [['NAS', 'Off network', 'Pi'], ['Spare']] })! });
    s.updateHost('Pi', { name: 'Pi 5', address: '192.0.2.11' });
    s.orderHosts(['Pi 5', 'NAS', 'Apps', 'Spare']);
    expect(read().hostColumns).toEqual([['Pi 5', 'Off network', 'NAS'], ['Spare']]);
    s.removeHost('Spare');
    expect(read().hostColumns).toEqual([['Pi 5', 'Off network', 'NAS']]);
  });

  it('refuses a host that has gone, saving nothing', () => {
    const { s, read } = store();
    const input = savedMoves(view(s.board), drop(view(s.board), 'a', on('Pi')))!;
    s.removeHost('Pi');
    expect(() => s.layout(input)).toThrow('no host called "Pi"');
    expect(service(read(), 'a').host).toBeUndefined();
  });
});

describe('unsaved host moves over a board that changed meanwhile', () => {
  it('follow a renamed service and a renamed host', () => {
    const base = board();
    const moved = { ...drop(base, 'a', on('Pi')), hostColumns: [['Pi'], ['NAS']] };
    const now = structuredClone(base);
    Object.assign(service(now, 'a'), { id: 'anew', name: 'Anew' });
    now.hosts!.find((h) => h.name === 'Pi')!.name = 'Pi 5';
    const out = rebaseBoard(moved, base, now);
    expect(service(out, 'anew').host).toBe('Pi 5');
    expect(out.hostColumns).toEqual([['Pi 5'], ['NAS']]);
  });

  it('give way to a host picked in the form, or to its host going', () => {
    const base = board();
    const moved = drop(base, 'a', on('Pi'));
    const picked = structuredClone(base);
    service(picked, 'a').host = 'Spare';
    expect(service(rebaseBoard(moved, base, picked), 'a').host).toBe('Spare');
    const gone = structuredClone(base);
    gone.hosts = gone.hosts!.filter((h) => h.name !== 'Pi');
    expect(service(rebaseBoard(moved, base, gone), 'a').host).toBeUndefined();
  });
});
