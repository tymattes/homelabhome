import { describe, expect, it } from 'vitest';
import { arrange, layoutOf, moveBeside, moveTo, rebase, rebaseBoard, withLanes, withSectionRenamed } from '../src/client/reorder';
import type { BoardView } from '../src/shared/types';
import { parseBoard } from '../src/server/store';
import { SEED_YAML } from '../src/server/seed';

const board = () => parseBoard(SEED_YAML).sections;
// The designed arrangement at 1440: Network, Home Automation and Hosting / NAS in the first lane, Tools in the second.
const drawn = () => [['Network', 'Home Automation', 'Hosting / NAS'], ['Tools']];

describe('dropping a tile beside another', () => {
  const secs = () => [
    { name: 'One', services: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] },
    { name: 'Two', services: [{ id: 'd' }] },
  ];
  const ids = (s: { services: { id: string }[] }[]) => s.map((x) => x.services.map((v) => v.id).join(''));

  it('lands before or after it, in either direction and across sections', () => {
    expect(ids(moveBeside(secs(), 'a', 'c', false))).toEqual(['bac', 'd']);
    expect(ids(moveBeside(secs(), 'a', 'c', true))).toEqual(['bca', 'd']);
    expect(ids(moveBeside(secs(), 'c', 'a', false))).toEqual(['cab', 'd']);
    expect(ids(moveBeside(secs(), 'a', 'd', true))).toEqual(['bc', 'da']);
  });

  it('returns the same sections when it is there already', () => {
    const s = secs();
    expect(moveBeside(s, 'a', 'b', false)).toBe(s);
    expect(moveBeside(s, 'b', 'a', true)).toBe(s);
    expect(moveBeside(s, 'a', 'a', true)).toBe(s);
    expect(moveBeside(s, 'a', 'nope', true)).toBe(s);
  });
});

describe('arranging sections into columns', () => {
  it('drops a card above or below another, in that card’s column', () => {
    expect(arrange(drawn(), 'Hosting / NAS', { target: 'Tools', after: false })).toEqual([['Network', 'Home Automation'], ['Hosting / NAS', 'Tools']]);
    expect(arrange(drawn(), 'Network', { target: 'Tools', after: true })).toEqual([['Home Automation', 'Hosting / NAS'], ['Tools', 'Network']]);
    expect(arrange(drawn(), 'Hosting / NAS', { target: 'Network', after: false })).toEqual([['Hosting / NAS', 'Network', 'Home Automation'], ['Tools']]);
  });

  it('starts a new column at a gap, and drops a column left empty', () => {
    expect(arrange(drawn(), 'Home Automation', { gap: 2 })).toEqual([['Network', 'Hosting / NAS'], ['Tools'], ['Home Automation']]);
    expect(arrange(drawn(), 'Home Automation', { gap: 0 })).toEqual([['Home Automation'], ['Network', 'Hosting / NAS'], ['Tools']]);
    expect(arrange(drawn(), 'Tools', { gap: 0 })).toEqual([['Tools'], ['Network', 'Home Automation', 'Hosting / NAS']]);
    // Four cards in a row across the top, made into two columns.
    const row = [['Network'], ['Home Automation'], ['Hosting / NAS'], ['Tools']];
    const two = arrange(arrange(row, 'Home Automation', { target: 'Network', after: true }), 'Tools', { target: 'Hosting / NAS', after: true });
    expect(two).toEqual([['Network', 'Home Automation'], ['Hosting / NAS', 'Tools']]);
  });

  it('returns the same lanes for a drop that changes nothing', () => {
    const l = drawn();
    expect(arrange(l, 'Network', { target: 'Network', after: true })).toBe(l);
    expect(arrange(l, 'Network', { target: 'Home Automation', after: false })).toBe(l);
    expect(arrange(l, 'Tools', { gap: 1 })).toBe(l);
    expect(arrange(l, 'Tools', { gap: 2 })).toBe(l);
    expect(arrange(l, 'Nope', { gap: 0 })).toBe(l);
  });

  it('writes the sections out column by column, each with its lane, keeping its services', () => {
    const lanes = [['Hosting / NAS', 'Tools'], ['Network', 'Home Automation']];
    const out = withLanes(board(), lanes);
    expect(out.map((s) => [s.name, s.lane])).toEqual([
      ['Hosting / NAS', 1],
      ['Tools', 1],
      ['Network', 2],
      ['Home Automation', 2],
    ]);
    expect(out[1].services).toHaveLength(11);
    expect(out[2].columns).toBe(2);
  });

  it('puts a section the lanes do not name at the end of the last column', () => {
    const out = withLanes(board(), [['Network', 'Home Automation'], ['Hosting / NAS']]);
    expect(out.at(-1)).toMatchObject({ name: 'Tools', lane: 2 });
  });
});

describe('moving a tile (unchanged by section moves)', () => {
  it('moves within a section and between sections', () => {
    const s = board();
    const within = moveTo(s, 'adguard-home', 'Network', 0);
    expect(within[0].services.map((v) => v.id)).toEqual(['adguard-home', 'unifi-os', 'tailscale', 'pi-hole']);
    const across = moveTo(s, 'tailscale', 'Tools', null);
    expect(across[0].services.map((v) => v.id)).not.toContain('tailscale');
    expect(across[3].services.at(-1)!.id).toBe('tailscale');
    expect(across.map((x) => x.name)).toEqual(s.map((x) => x.name));
  });
});

describe('unsaved moves over a board that changed meanwhile', () => {
  const svc = (id: string, name = id) => ({ id, name, url: `http://${name}.example.lan` });
  type Sec = { name: string; lane?: number; services: ReturnType<typeof svc>[] };
  const base: Sec[] = [
    { name: 'A', services: [svc('one'), svc('two')] },
    { name: 'B', services: [svc('three')] },
  ];
  const moved = moveTo(base, 'one', 'B', 0);
  const names = (s: Sec[]) => s.map((x) => [x.name, x.services.map((v) => v.name)]);

  it('are kept as they are when nothing changed', () => {
    expect(layoutOf(rebase(moved, base, structuredClone(base)))).toEqual(layoutOf(moved));
  });

  it('keep a renamed service where it was moved, with its new id', () => {
    const now = structuredClone(base);
    now[0].services[0] = { ...now[0].services[0], id: 'uno', name: 'uno' };
    expect(layoutOf(rebase(moved, base, now))[1].ids).toEqual(['uno', 'three']);
  });

  it('follow a section renamed in its window', () => {
    const now = { ...parseBoard(''), sections: base } as unknown as BoardView;
    const to = (b: BoardView) => withSectionRenamed(b, 'B', 'Apps');
    const out = rebaseBoard(to({ ...now, sections: moved } as unknown as BoardView), to(now), to(now));
    expect(out.sections.map((s) => [s.name, s.services.map((v) => v.name)])).toEqual([['A', ['two']], ['Apps', ['one', 'three']]]);
  });

  it('take in added services and sections, and leave out removed ones', () => {
    const now: Sec[] = [{ name: 'A', services: [svc('one'), svc('two'), svc('four')] }, { name: 'C', services: [svc('five')] }];
    expect(names(rebase(moved, base, now))).toEqual([['A', ['two', 'four']], ['B', ['one']], ['C', ['five']]]);
  });

  it('follow a section picked in the form', () => {
    const now: Sec[] = [{ name: 'A', services: [svc('one')] }, { name: 'B', services: [svc('three'), svc('two')] }];
    expect(names(rebase(moved, base, now))).toEqual([['A', []], ['B', ['one', 'three', 'two']]]);
  });

  it('tell two services of one name apart by address', () => {
    const a = { id: 'dns', name: 'dns', url: 'http://a.example.lan' };
    const b = { id: 'dns-2', name: 'dns', url: 'http://b.example.lan' };
    const from: Sec[] = [{ name: 'A', services: [a, b] }];
    // Saved the other way round elsewhere, so the ids have swapped.
    const now: Sec[] = [{ name: 'A', services: [{ ...b, id: 'dns' }, { ...a, id: 'dns-2' }] }];
    expect(rebase(from, from, now)[0].services.map((v) => v.url)).toEqual([a.url, b.url]);
  });
});
