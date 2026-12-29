import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { boardDoc, normaliseUrl, parseBoard, serialiseBoard, Store } from '../src/server/store';
import { SEED_YAML } from '../src/server/seed';

const fresh = () => new Store(join(mkdtempSync(join(tmpdir(), 'sw-store-')), 'services.yaml'));

describe('services.yaml', () => {
  it('is seeded with the 23 services of the demo board', () => {
    const board = parseBoard(SEED_YAML);
    expect(board.name).toBe('Demo Homelab');
    expect(board.sections.map((s) => [s.name, s.services.length])).toEqual([
      ['Network', 4],
      ['Home Automation', 4],
      ['Hosting / NAS', 4],
      ['Tools', 11],
    ]);
    const tailscale = board.sections[0].services[1];
    expect(tailscale).toMatchObject({ name: 'Tailscale', kind: 'external', icon: 'tailscale' });
    expect(board.sections[0].services.map((s) => s.id)).toEqual(['unifi-os', 'tailscale', 'pi-hole', 'adguard-home']);
  });

  it('tolerates hand edits: missing fields, duplicate names, a repeated section', () => {
    const b = parseBoard(`sections:
  - name: A
    services:
      - name: X
        url: http://x
      - name: X
        url: http://y
      - name: no address
  - name: A
    services:
      - { name: Z, url: http://z, check: false }
`);
    expect(b.name).toBe('HomeLabHome');
    expect(b.sections).toHaveLength(1);
    expect(b.sections[0].services.map((s) => [s.id, s.kind])).toEqual([
      ['x', 'tracked'],
      ['x-2', 'tracked'],
      ['z', 'external'],
    ]);
  });

  it('writes the form’s changes, keeping the comment header', () => {
    const store = fresh();
    store.add({ name: 'Glances', url: '192.0.2.99:61208', section: 'Monitoring' });
    const text = readFileSync(store.path, 'utf8');
    expect(text.startsWith('# HomeLabHome services.')).toBe(true);
    expect(text).toContain('- name: Glances\n        url: http://192.0.2.99:61208');
    expect(store.board.sections.at(-1)!.name).toBe('Monitoring');

    store.update('glances', { name: 'Glances', url: 'http://192.0.2.99:61208', kind: 'shut-down', section: 'Tools' });
    expect(store.board.sections.find((s) => s.name === 'Monitoring')).toBeUndefined();
    expect(store.board.sections.find((s) => s.name === 'Tools')!.services.at(-1)).toMatchObject({ name: 'Glances', kind: 'shut-down' });

    store.remove('glances');
    expect(readFileSync(store.path, 'utf8')).not.toContain('Glances');
  });

  it('saves a reorder, including a move between sections', () => {
    const store = fresh();
    const ids = (n: string) => store.board.sections.find((s) => s.name === n)!.services.map((s) => s.id);
    const network = ids('Network');
    const tools = ids('Tools');
    store.layout({
      sections: [
        { name: 'Network', ids: [network[1], network[0], network[3]] },
        { name: 'Home Automation', ids: ids('Home Automation') },
        { name: 'Hosting / NAS', ids: ids('Hosting / NAS') },
        { name: 'Tools', ids: [network[2], ...tools] },
      ],
    });
    expect(ids('Network')).toEqual(['tailscale', 'unifi-os', 'adguard-home']);
    expect(ids('Tools')[0]).toBe('pi-hole');
    expect(store.board.sections[0].columns).toBe(2);
  });

  it('saves a section reorder to services.yaml, keeping the hand-written comments', () => {
    const store = fresh();
    // A hand edit first: the user's own note at the top of the file.
    const handEdited = '# my homelab, edited by hand\n# keep this note\n' + readFileSync(store.path, 'utf8');
    writeFileSync(store.path, handEdited);
    store.reload();
    const ids = (n: string) => store.board.sections.find((s) => s.name === n)!.services.map((s) => s.id);
    const before = Object.fromEntries(store.board.sections.map((s) => [s.name, ids(s.name)]));

    store.layout({ sections: ['Tools', 'Network', 'Hosting / NAS', 'Home Automation'].map((name) => ({ name, ids: before[name] })) });

    const text = readFileSync(store.path, 'utf8');
    expect(text.startsWith('# my homelab, edited by hand\n# keep this note\n# HomeLabHome services.')).toBe(true);
    expect([...text.slice(text.indexOf('\nsections:')).matchAll(/^  - name: (.+)$/gm)].map((m) => m[1])).toEqual(['Tools', 'Network', 'Hosting / NAS', 'Home Automation']);
    // Read back from the file, the order and every section's services and settings hold.
    const back = parseBoard(text);
    expect(back.sections.map((s) => s.name)).toEqual(['Tools', 'Network', 'Hosting / NAS', 'Home Automation']);
    for (const s of back.sections) expect(s.services.map((v) => v.id)).toEqual(before[s.name]);
    expect(back.sections[1].columns).toBe(2);
    expect(back.sections[1].services[1]).toMatchObject({ name: 'Tailscale', kind: 'external' });
  });

  it('saves each section’s lane, and clears it when the page sends none', () => {
    const store = fresh();
    const ids = (n: string) => store.board.sections.find((s) => s.name === n)!.services.map((s) => s.id);
    const lanes: [string, number][] = [['Network', 1], ['Home Automation', 1], ['Hosting / NAS', 2], ['Tools', 2]];
    store.layout({ sections: lanes.map(([name, lane]) => ({ name, ids: ids(name), lane })) });
    const text = readFileSync(store.path, 'utf8');
    expect(text).toContain('  - name: Network\n    columns: 2\n    lane: 1\n');
    expect(parseBoard(text).sections.map((s) => [s.name, s.lane])).toEqual(lanes);
    expect(text.startsWith('# HomeLabHome services.')).toBe(true);

    store.layout({ sections: lanes.map(([name]) => ({ name, ids: ids(name) })) });
    expect(readFileSync(store.path, 'utf8')).not.toContain('lane:');
  });

  it('saves a section’s width when the page sends one, and keeps it otherwise', () => {
    const store = fresh();
    const all = () => store.board.sections.map((s) => ({ name: s.name, ids: s.services.map((v) => v.id) }));
    const widths = () => parseBoard(readFileSync(store.path, 'utf8')).sections.map((s) => s.columns);
    store.layout({ sections: all().map((s) => ({ ...s, columns: 3 })) });
    expect(widths()).toEqual([3, 3, 3, 3]);
    store.layout({ sections: all() });
    expect(widths()).toEqual([3, 3, 3, 3]);
    store.layout({ sections: all().map((s) => ({ ...s, columns: 40 })) });
    expect(widths()).toEqual([3, 3, 3, 3]);
  });

  it('reads a hand-written lane, and ignores one that is not a column number', () => {
    const b = parseBoard('sections:\n  - { name: A, lane: 2, services: [{ name: X, url: http://x }] }\n  - { name: B, lane: zero, services: [{ name: Y, url: http://y }] }\n');
    expect(b.sections.map((s) => s.lane)).toEqual([2, undefined]);
  });

  it('renames the board from the settings menu, keeping the comments and the sections', () => {
    const store = fresh();
    store.rename('  Basement   rack ');
    const text = readFileSync(store.path, 'utf8');
    expect(text.startsWith('# HomeLabHome services.')).toBe(true);
    expect(text).toContain('\nname: Basement rack\n');
    expect(parseBoard(text).name).toBe('Basement rack');
    expect(store.board.sections.map((s) => s.services.length)).toEqual([4, 4, 4, 11]);
  });

  it('renames a section in its place, keeping its services and settings', () => {
    const store = fresh();
    const before = structuredClone(store.board.sections);
    store.renameSection('Network', '  Home   net ');
    expect(store.board.sections).toEqual(before.map((s) => (s.name === 'Network' ? { ...s, name: 'Home net' } : s)));
    expect(parseBoard(readFileSync(store.path, 'utf8')).sections).toEqual(store.board.sections);
  });

  it('refuses a section name that is blank, overlong or taken, and a section that is gone', () => {
    const store = fresh();
    const before = structuredClone(store.board);
    expect(() => store.renameSection('Tools', '  ')).toThrow('A name is needed.');
    expect(() => store.renameSection('Tools', 'x'.repeat(61))).toThrow('at most 60');
    expect(() => store.renameSection('Tools', 'Network')).toThrow('already a section called "Network"');
    expect(() => store.renameSection('Nope', 'Apps')).toThrow('no longer there');
    store.renameSection('Tools', 'Tools');
    expect(store.board).toEqual(before);
  });

  it('refuses a blank or overlong name, and leaves the board as it was', () => {
    const store = fresh();
    expect(() => store.rename('   ')).toThrow('A name is needed.');
    expect(() => store.rename(42)).toThrow('A name is needed.');
    expect(() => store.rename('x'.repeat(61))).toThrow('at most 60');
    expect(store.board.name).toBe('Demo Homelab');
  });

  it('keeps a saved secret when the form sends it empty', () => {
    const store = fresh();
    store.add({ name: 'Jelly', url: 'http://j', kind: 'tracked', section: 'Tools', integration: { type: 'jellyfin', fields: { apiKey: 'k1' } } });
    store.update('jelly', { name: 'Jelly', url: 'http://j', kind: 'tracked', section: 'Tools', integration: { type: 'jellyfin', fields: { apiKey: '' } } });
    expect(store.find('jelly')!.service.integration).toEqual({ type: 'jellyfin', fields: { apiKey: 'k1' } });
    store.update('jelly', { name: 'Jelly', url: 'http://j', kind: 'tracked', section: 'Tools' });
    expect(store.find('jelly')!.service.integration).toBeUndefined();
  });

  it('picks up a hand edit and keeps the last good board through a broken one', () => {
    const store = fresh();
    writeFileSync(store.path, 'name: Renamed\nsections: []\n');
    store.reload();
    expect(store.board.name).toBe('Renamed');
    writeFileSync(store.path, 'name: [unclosed\n');
    store.reload();
    expect(store.board.name).toBe('Renamed');
    expect(store.lastError).toBeTruthy();
  });

  it('gives a hand-written address its scheme, main and secondary alike', () => {
    const [svc] = parseBoard('sections:\n  - name: A\n    services:\n      - { name: X, url: "192.0.2.10:8096", direct: "http://192.0.2.10:8096" }\n').sections[0].services;
    expect(svc.url).toBe('http://192.0.2.10:8096');
    expect(svc.direct).toBeUndefined(); // the same address twice
  });

  it('keeps a service whose address is no address, through a load and a save', () => {
    const store = fresh();
    writeFileSync(store.path, 'sections:\n  - name: A\n    services:\n      - { name: Odd, url: "http://" }\n      - { name: Ftp, url: "ftp://192.0.2.1" }\n      - { name: Fine, url: "192.0.2.2" }\n');
    store.reload();
    const urls = () => parseBoard(readFileSync(store.path, 'utf8')).sections[0].services.map((s) => [s.name, s.url]);
    const all = [['Odd', 'http://'], ['Ftp', 'ftp://192.0.2.1'], ['Fine', 'http://192.0.2.2']];
    expect(store.board.sections[0].services.map((s) => [s.name, s.url])).toEqual(all);
    store.rename('Saved');
    expect(urls()).toEqual(all);
  });

  it('reads the older names and the clearer ones alike, and writes the clearer ones', () => {
    const file = (secondary: string, stopped: string, shown: string) =>
      `addresses: ${shown}\nsections:\n  - name: A\n    services:\n      - { name: X, url: "http://x", ${secondary}: "http://192.0.2.1", check: false, kind: ${stopped} }\n`;
    for (const [older, clearer] of [['name', 'main'], ['direct', 'secondary']]) {
      const board = parseBoard(file('direct', 'shut-down', older));
      expect(board).toMatchObject({ addresses: older, sections: [{ services: [{ direct: 'http://192.0.2.1', kind: 'shut-down' }] }] });
      expect(parseBoard(file('secondary', 'stopped', clearer))).toEqual(board);
      expect(boardDoc(board)).toMatchObject({ addresses: clearer, sections: [{ services: [{ secondary: 'http://192.0.2.1', check: false, kind: 'stopped' }] }] });
      expect(parseBoard(serialiseBoard(board, ''))).toEqual(board);
    }
  });

  it('says what it could not use', () => {
    const said: string[] = [];
    parseBoard('sections:\n  - name: A\n    services:\n      - { name: Odd, url: "http://" }\n      - { name: Lost }\n', (p) => said.push(p));
    expect(said).toEqual(['Odd: "http://" is not an address.', 'Lost in A has no address, so it is left out.']);
  });

  it('normalises addresses', () => {
    expect(normaliseUrl('192.0.2.1:8080')).toBe('http://192.0.2.1:8080');
    expect(normaliseUrl(' https://x ')).toBe('https://x');
    expect(() => normaliseUrl('ftp://x')).toThrow('http:// or https://');
    expect(() => normaliseUrl('')).toThrow('An address is needed.');
  });
});
