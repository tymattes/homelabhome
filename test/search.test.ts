import { describe, expect, it } from 'vitest';
import { bestMatch } from '../src/client/enter';
import { markWords, searchBoard } from '../src/client/search';
import type { BoardView, Host, ServiceView } from '../src/shared/types';

const svc = (id: string, url: string, more: Partial<ServiceView> = {}): ServiceView => ({ id, name: id, url, kind: 'tracked', resolvedLogo: { src: null, source: 'monogram' }, ...more });
const HOSTS: Host[] = [
  { name: 'NAS', address: '192.0.2.10', detail: 'TrueNAS box' },
  { name: 'Containers', in: 'NAS' },
  { name: 'Pi', address: '192.0.2.53', detail: 'Raspberry Pi 4B' },
];
const board = (hosts: Host[] | undefined = HOSTS): BoardView => ({
  name: 'Demo',
  hosts,
  sections: [
    { name: 'Network', services: [svc('Pi-hole', 'https://dns.example.lan/admin', { direct: 'http://192.0.2.53:8080' }), svc('Tailscale', 'https://login.example.com', { kind: 'external' })] },
    { name: 'Media', services: [svc('Jellyfin', 'http://192.0.2.10:8096'), svc('Immich', 'http://photos.example.lan', { host: 'Containers' }), svc('Lost', 'http://192.0.2.99')] },
  ],
});
const find = (q: string, b = board()) => {
  const found = searchBoard(b, q);
  return found && [...found];
};

describe('searching the board', () => {
  it('is off until there is a word', () => {
    expect(find('')).toBeNull();
    expect(find('   ')).toBeNull();
    expect(find('http://')).toBeNull();
  });

  it('finds a service by name, section, address, port or secondary address', () => {
    expect(find('JELLY')).toEqual(['Jellyfin']);
    expect(find('network')).toEqual(['Pi-hole', 'Tailscale']);
    expect(find('photos.example')).toEqual(['Immich']);
    expect(find('8096')).toEqual(['Jellyfin']);
    expect(find('192.0.2.53')).toEqual(['Pi-hole']);
    expect(find('dns.example.lan')).toEqual(['Pi-hole']);
  });

  it('finds what runs on a host, by its name, address or detail, boxes included', () => {
    expect(find('nas')).toEqual(['Jellyfin', 'Immich']);
    expect(find('192.0.2.10')).toEqual(['Jellyfin', 'Immich']);
    expect(find('containers')).toEqual(['Immich']);
    expect(find('raspberry')).toEqual(['Pi-hole']);
    expect(find('off network')).toEqual(['Tailscale']);
    expect(find('unplaced')).toEqual(['Lost']);
  });

  it('needs every word, and takes a pasted address', () => {
    expect(find('nas immich')).toEqual(['Immich']);
    expect(find('nas pi-hole')).toEqual([]);
    expect(find('http://192.0.2.10:8096/')).toEqual(['Jellyfin']);
    expect(find('http')).toEqual([]);
  });

  it('says nothing of placement on a board without hosts', () => {
    expect(find('unplaced', { ...board(), hosts: undefined })).toEqual([]);
  });
});

describe('marking the words', () => {
  const marked = (text: string, q: string) => markWords(text, q).map((p) => (p.hit ? `[${p.text}]` : p.text)).join('');
  it('marks each word wherever it is', () => {
    expect(marked('Home Assistant', 'ho')).toBe('[Ho]me Assistant');
    expect(marked('Home Assistant', 'ass home')).toBe('[Home] [Ass]istant');
    expect(marked('banana', 'ana')).toBe('b[anana]');
    expect(marked('Gitea', 'nas')).toBe('Gitea');
  });
  it('leaves text whose lower case is another length', () => {
    expect(marked('İstanbul', 'stan')).toBe('İstanbul');
  });
});

describe('the tile Enter opens', () => {
  it('is one whose name starts with what was typed, then one with it in it, then the first', () => {
    const names = ['Portainer', 'Jellyseerr', 'Raspberry Pi', 'Pi-hole'];
    expect(names[bestMatch(names, 'jelly')]).toBe('Jellyseerr');
    expect(names[bestMatch(names, ' PI ')]).toBe('Pi-hole');
    expect(names[bestMatch(names, 'erry')]).toBe('Raspberry Pi');
    expect(names[bestMatch(names, '192.0.2.10')]).toBe('Portainer');
  });

  it('is none with nothing found or nothing typed', () => {
    expect(bestMatch([], 'x')).toBe(-1);
    expect(bestMatch(['Jellyfin'], '  ')).toBe(-1);
  });
});
