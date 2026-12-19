import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { findAppIcon, iconLinks, readability, sniffImage } from '../src/server/logos';

function solid(rgb: [number, number, number]) {
  const png = new PNG({ width: 8, height: 8 });
  for (let i = 0; i < 64; i++) png.data.set([...rgb, 255], i * 4);
  return PNG.sync.write(png);
}

describe('logos', () => {
  it('scores a white mark readable on the dark tile, and a black one not', () => {
    expect(readability(solid([250, 250, 250]))).toBe(1);
    expect(readability(solid([10, 10, 10]))).toBe(0);
  });

  it('reads icon links from a page, apple-touch-icon first, then the largest icon', () => {
    const html = `<link rel="icon" href="/fav-16.png" sizes="16x16"><link rel='icon' href="/fav-64.png" sizes="64x64">
      <link rel="stylesheet" href="/x.css"><link href="touch.png" rel="apple-touch-icon">`;
    expect(iconLinks(html, 'http://h:1/app/')).toEqual(['http://h:1/app/touch.png', 'http://h:1/fav-64.png', 'http://h:1/fav-16.png']);
  });

  it('knows an image by its bytes', () => {
    expect(sniffImage(solid([1, 2, 3]))).toBe('png');
    expect(sniffImage(Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('svg');
    expect(sniffImage(Buffer.from([0, 0, 1, 0, 1, 0]))).toBe('ico');
    expect(sniffImage(Buffer.from('<html>no</html>'))).toBeNull();
  });

  it('finds the app’s own icon, even served pre-gzipped as ratgdo does', async () => {
    const icon = solid([200, 100, 50]);
    const server = createServer((req, res) => {
      if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end('<link rel="icon" href="/i.png">');
      if (req.url === '/i.png') return res.writeHead(200, { 'content-type': 'image/png', 'content-encoding': 'gzip' }).end(gzipSync(icon));
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const found = await findAppIcon(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    server.close();
    expect(found?.ext).toBe('png');
    expect(found?.body.equals(icon)).toBe(true);
  });
});

describe('the logo list', () => {
  it('puts names starting with the query first, then names containing it', async () => {
    const { filterIcons } = await import('../src/client/iconFilter');
    const all = ['calibre', 'calibre-web', 'jellyfin', 'kalibre-x', 'pi-hole'];
    expect(filterIcons(all, 'calib')).toEqual(['calibre', 'calibre-web']);
    expect(filterIcons(all, 'alib')).toEqual(['calibre', 'calibre-web', 'kalibre-x']);
    expect(filterIcons(all, '')).toEqual(all);
  });

  it('offers plain names, leaving out light/dark variants the resolver chooses between', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { DashboardIcons } = await import('../src/server/logos');
    const file = join(mkdtempSync(join(tmpdir(), 'sw-di-')), 'tree.json');
    writeFileSync(file, JSON.stringify({ svg: ['portainer.svg', 'portainer-dark.svg', 'ratgdo-light.svg'], png: ['scrypted.png'], webp: [] }));
    const icons = new DashboardIcons(file);
    await icons.load();
    expect(icons.list()).toEqual(['portainer', 'ratgdo-light', 'scrypted']);
  });
});

describe('LogoResolver', () => {
  it('still tries a dashboard-icons name when the address is already known to have no icon', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { LogoResolver } = await import('../src/server/logos');
    const dir = mkdtempSync(join(tmpdir(), 'sw-res-'));
    mkdirSync(join(dir, 'logos'), { recursive: true });
    writeFileSync(join(dir, 'logos', 'dashboard-icons-tree.json'), JSON.stringify({ svg: ['plex-alt.svg'], png: [], webp: [] }));
    writeFileSync(join(dir, 'logos', 'index.json'), JSON.stringify({ 'app:http://x': { file: null, at: Date.now() } }));
    const r = new LogoResolver(dir);
    const tried: string[] = [];
    (r as unknown as { fromDashboardIcons: (i: string) => Promise<void> }).fromDashboardIcons = async (icon) => {
      tried.push(icon);
    };
    await r.resolve({ name: 'Media', icon: 'plex-alt', url: 'http://x' });
    expect(tried).toEqual(['plex-alt']);
  });
});
