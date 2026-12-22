import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { DashboardIcons, findAppIcon, iconLinks, LogoResolver, readability, sniffImage } from '../src/server/logos';
import { fakeService } from './helpers/fake-service';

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

describe('the icon list', () => {
  const whole = { svg: ['jellyfin.svg'], png: ['jellyfin.png'], webp: [] };
  const cacheFile = (text?: string, ageDays = 0) => {
    const file = join(mkdtempSync(join(tmpdir(), 'hlh-tree-')), 'tree.json');
    if (text !== undefined) writeFileSync(file, text);
    if (ageDays) utimesSync(file, new Date(), new Date(Date.now() - ageDays * 86_400_000));
    return file;
  };

  it.each([
    ['cut short', '{"svg":["jellyfin.svg","por'],
    ['a web page', '<html>Sign in to the Wi-Fi</html>'],
    ['JSON of something else', '{"message":"rate limited"}'],
    ['null', 'null'],
  ])('is not cached when the download is %s, and is asked for again', async (_, bad) => {
    const cdn = await fakeService({ 'GET /tree.json': { status: 200, body: Buffer.from(bad) } });
    const file = cacheFile();
    const icons = new DashboardIcons(file, `${cdn.url}/tree.json`);
    await icons.load();
    expect(icons.available).toBe(false);
    expect(existsSync(file)).toBe(false);
    cdn.set('GET /tree.json', whole);
    await icons.load();
    expect(icons.has('jellyfin')).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(whole);
    await cdn.close();
  });

  it('is fetched again when the cached copy is damaged', async () => {
    const cdn = await fakeService({ 'GET /tree.json': whole });
    const file = cacheFile('{"svg":["jelly');
    const icons = new DashboardIcons(file, `${cdn.url}/tree.json`);
    await icons.load();
    expect(icons.has('jellyfin')).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(whole);
    await cdn.close();
  });

  it('stays the old one when a refresh fails', async () => {
    const cdn = await fakeService({ 'GET /tree.json': { status: 200, body: Buffer.from('{"svg":[') } });
    const file = cacheFile(JSON.stringify(whole), 30);
    const icons = new DashboardIcons(file, `${cdn.url}/tree.json`);
    await icons.load();
    expect(cdn.count('/tree.json')).toBe(1);
    expect(icons.has('jellyfin')).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(whole);
    await cdn.close();
  });

  it('leaves the app’s own icon, then initials, when there is no list', async () => {
    const cdn = await fakeService({ 'GET /tree.json': { status: 200, body: Buffer.from('oops') } });
    const app = await fakeService({ 'GET /favicon.ico': { status: 200, body: solid([200, 100, 50]) } });
    const dir = mkdtempSync(join(tmpdir(), 'hlh-noicons-'));
    const logos = new LogoResolver(dir, new DashboardIcons(join(dir, 'tree.json'), `${cdn.url}/tree.json`));
    expect(await logos.resolve({ name: 'Mine', url: app.url })).toMatchObject({ source: 'app' });
    expect(await logos.resolve({ name: 'Other', url: cdn.url })).toEqual({ src: null, source: 'monogram' });
    await cdn.close();
    await app.close();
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
