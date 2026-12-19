import { describe, expect, it } from 'vitest';
import { arrange, moveTo, withLanes } from '../src/client/reorder';
import { parseBoard } from '../src/server/store';
import { SEED_YAML } from '../src/server/seed';

const board = () => parseBoard(SEED_YAML).sections;
// The canvas arrangement at 1440: Network, Home Automation and Hosting / NAS in the first lane, Tools in the second.
const drawn = () => [['Network', 'Home Automation', 'Hosting / NAS'], ['Tools']];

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
