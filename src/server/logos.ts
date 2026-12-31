import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { request } from 'undici';
import { slugify } from '../shared/integration.js';
import type { ResolvedLogo } from '../shared/types.js';
import { isPort } from '../shared/reach.js';
import { insecureAgent } from './status.js';

const CDN = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons';
const TREE_MAX_AGE_MS = 7 * 24 * 3600_000;
/** How long a miss (no such dashboard icon, or no icon at the address) is believed before asking again. */
const APP_MISS_RETRY_MS = 6 * 3600_000;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** The tile's background, which the chosen logo variant has to read against. */
const TILE_BG = [0x21, 0x22, 0x2c] as const;

interface Fetched {
  status: number;
  type: string;
  body: Buffer;
  url: string;
}

/** Undo a content-encoding: small devices (ratgdo) serve pre-gzipped files whatever was asked for. */
function decode(body: Buffer, encoding: string): Buffer {
  try {
    if (/gzip/i.test(encoding)) return gunzipSync(body);
    if (/br/i.test(encoding)) return brotliDecompressSync(body);
    if (/deflate/i.test(encoding)) return inflateSync(body);
  } catch {
    /* not what it said it was: keep the bytes, and let sniffing decide */
  }
  return body;
}

/** GET with self-signed certificates accepted, redirects followed, and a size cap. */
export async function fetchBytes(url: string, opts: { timeoutMs?: number; maxBytes?: number; redirects?: number } = {}): Promise<Fetched> {
  const { timeoutMs = 8000, maxBytes = MAX_IMAGE_BYTES, redirects = 4 } = opts;
  let current = url;
  for (let hop = 0; hop <= redirects; hop++) {
    const res = await request(current, {
      method: 'GET',
      dispatcher: insecureAgent,
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'HomeLabHome', accept: '*/*' },
    });
    const location = res.headers.location;
    if (res.statusCode >= 300 && res.statusCode < 400 && location) {
      res.body.destroy();
      current = new URL(String(location), current).toString();
      continue;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > maxBytes) {
        res.body.destroy();
        break;
      }
      chunks.push(chunk);
    }
    const type = String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    return { status: res.statusCode, type, body: decode(Buffer.concat(chunks), String(res.headers['content-encoding'] ?? '')), url: current };
  }
  throw new Error('too many redirects');
}

// ---------------------------------------------------------------- picking a variant

function luminance([r, g, b]: readonly number[]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * How well a PNG reads on the tile: the share of its visible pixels with at least
 * 2:1 contrast against the tile colour. Portainer's black P scores near 0, its white
 * one near 1.
 */
export function readability(png: Buffer): number {
  const img = PNG.sync.read(png);
  const bgL = luminance(TILE_BG);
  let visible = 0;
  let readable = 0;
  const step = Math.max(1, Math.floor((img.width * img.height) / 40_000));
  for (let i = 0; i < img.width * img.height; i += step) {
    const o = i * 4;
    const a = img.data[o + 3];
    if (a < 64) continue;
    visible++;
    const alpha = a / 255;
    // Composite onto the tile, as it will be drawn.
    const px = [0, 1, 2].map((k) => img.data[o + k] * alpha + TILE_BG[k] * (1 - alpha));
    const L = luminance(px);
    const ratio = (Math.max(L, bgL) + 0.05) / (Math.min(L, bgL) + 0.05);
    if (ratio >= 2) readable++;
  }
  return visible ? readable / visible : 0;
}

// ---------------------------------------------------------------- dashboard-icons

type Format = 'svg' | 'png' | 'webp';

/** The icon names in a dashboard-icons file list, or null when it isn't one: cut short, or an error page. */
function readTree(text: string): Map<string, Set<Format>> | null {
  let tree: Partial<Record<Format, unknown>> | null;
  try {
    tree = JSON.parse(text);
  } catch {
    return null;
  }
  const names = new Map<string, Set<Format>>();
  for (const format of ['svg', 'png', 'webp'] as Format[]) {
    const files = tree?.[format];
    for (const file of Array.isArray(files) ? files : []) {
      if (typeof file !== 'string') continue;
      const name = file.replace(/\.[a-z]+$/, '');
      if (!names.has(name)) names.set(name, new Set());
      names.get(name)!.add(format);
    }
  }
  return names.size ? names : null;
}

/** The dashboard-icons file list, cached on the volume and refreshed weekly. */
export class DashboardIcons {
  private names = new Map<string, Set<Format>>();
  private loaded: Promise<void> | null = null;

  constructor(
    private cacheFile: string,
    private source = `${CDN}/tree.json`,
  ) {}

  load(): Promise<void> {
    this.loaded ??= this.doLoad();
    return this.loaded;
  }

  /** Never throws: without a list, logos come from the apps themselves or are initials. */
  private async doLoad() {
    const names = this.cached(TREE_MAX_AGE_MS) ?? (await this.download()) ?? this.cached();
    if (names) this.names = names;
    else this.loaded = null; // try again next time
  }

  /** The list on the volume, if it is there, younger than `maxAge` and whole. */
  private cached(maxAge = Infinity) {
    try {
      if (Date.now() - statSync(this.cacheFile).mtimeMs >= maxAge) return null;
      return readTree(readFileSync(this.cacheFile, 'utf8'));
    } catch {
      return null;
    }
  }

  private async download() {
    try {
      const res = await fetchBytes(this.source, { maxBytes: 20 * 1024 * 1024, timeoutMs: 15_000 });
      if (res.status !== 200) throw new Error(`it answered ${res.status}`);
      const text = res.body.toString('utf8');
      const names = readTree(text);
      if (!names) throw new Error("what came back isn't the list");
      try {
        // Moved into place whole, so a stop halfway never leaves half a list.
        writeFileSync(`${this.cacheFile}.tmp`, text);
        renameSync(`${this.cacheFile}.tmp`, this.cacheFile);
      } catch (e) {
        console.warn(`Can't keep the dashboard-icons list: ${(e as Error).message}`);
      }
      return names;
    } catch (e) {
      console.warn(`dashboard-icons list unavailable: ${(e as Error).message}`);
      return null;
    }
  }

  get available() {
    return this.names.size > 0;
  }

  has(name: string) {
    return this.names.has(name);
  }

  formats(name: string): Set<Format> {
    return this.names.get(name) ?? new Set();
  }

  /** The icon name for a service name: "Pi-hole 1" → pi-hole, "UniFi OS" → unifi. */
  guess(serviceName: string): string | undefined {
    const slug = slugify(serviceName);
    if (!slug) return undefined;
    const words = slug.split('-');
    const candidates = [slug, slug.replace(/(-\d+)+$/, ''), words.join(''), ...words.map((_, i) => words.slice(0, words.length - i).join('-'))];
    return candidates.find((c) => c && this.has(c));
  }

  /**
   * Every icon to offer in the form's list. A -light/-dark variant is left out when its
   * plain name exists, since the resolver picks the variant that reads on the tile.
   */
  list(): string[] {
    return [...this.names.keys()]
      .filter((n) => {
        const base = n.replace(/-(light|dark)$/, '');
        return base === n || !this.names.has(base);
      })
      .sort();
  }

  /** A small image for the form's list: webp where there is one, it is the smallest. */
  thumbUrl(name: string): string | null {
    const f = this.formats(name);
    const format = (['webp', 'png', 'svg'] as Format[]).find((x) => f.has(x));
    return format ? `${CDN}/${format}/${name}.${format}` : null;
  }

  /** The name and its light/dark variants that exist. An explicit -light/-dark is kept as asked. */
  variants(name: string): string[] {
    if (/-(light|dark)$/.test(name)) return this.has(name) ? [name] : [];
    return [name, `${name}-light`, `${name}-dark`].filter((n) => this.has(n));
  }
}

// ---------------------------------------------------------------- the app's own icon

/** The icon links in a page, most promising first: apple-touch-icon, then icon by size. */
export function iconLinks(html: string, base: string): string[] {
  const found: { href: string; rank: number; size: number }[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attr = (n: string) => tag.match(new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((x) => x !== undefined);
    const rel = (attr('rel') ?? '').toLowerCase().split(/\s+/);
    const href = attr('href');
    if (!href) continue;
    let rank: number;
    if (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')) rank = 0;
    else if (rel.includes('icon')) rank = 1;
    else continue;
    const size = Math.max(0, ...(attr('sizes') ?? '').split(/\s+/).map((s) => parseInt(s, 10) || 0));
    try {
      found.push({ href: new URL(href.replace(/&amp;/g, '&'), base).toString(), rank, size });
    } catch {
      /* unparseable href */
    }
  }
  found.sort((a, b) => a.rank - b.rank || b.size - a.size);
  return [...new Set(found.map((f) => f.href))];
}


/** What kind of image some bytes are, by their first bytes rather than what the server claimed. */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length < 4) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'ico';
  if (buf.toString('ascii', 4, 12).startsWith('ftypavif')) return 'avif';
  const head = buf.toString('utf8', 0, Math.min(buf.length, 1024)).trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'svg';
  return null;
}

/**
 * The name an uploaded image is kept under (`uploads/<content hash>.<ext>`), or an error
 * saying why it can't be kept.
 */
export function uploadName(body: Buffer): string {
  if (body.length > MAX_IMAGE_BYTES) throw new Error('That image is over 2 MB.');
  const ext = sniffImage(body);
  if (!ext) throw new Error('That file is not an image HomeLabHome can show (PNG, SVG, JPEG, WebP, GIF or ICO).');
  return `uploads/${createHash('sha1').update(body).digest('hex').slice(0, 16)}.${ext}`;
}

export async function fetchImage(url: string): Promise<{ body: Buffer; ext: string } | null> {
  if (url.startsWith('data:')) {
    const m = url.match(/^data:([^;,]+)(;base64)?,(.*)$/s);
    if (!m) return null;
    const body = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
    const ext = sniffImage(body);
    return ext ? { body, ext } : null;
  }
  try {
    const res = await fetchBytes(url);
    if (res.status !== 200 || res.body.length === 0 || res.body.length > MAX_IMAGE_BYTES) return null;
    // Trust the bytes, not the content type: a page or a compressed file can claim to be image/png.
    const ext = sniffImage(res.body);
    return ext ? { body: res.body, ext } : null;
  } catch {
    return null;
  }
}

/** The app's own icon: its page's icon links, then /apple-touch-icon.png, then /favicon.ico. */
export async function findAppIcon(address: string): Promise<{ body: Buffer; ext: string } | null> {
  let candidates: string[] = [];
  let origin: string;
  try {
    const page = await fetchBytes(address, { maxBytes: 1024 * 1024 });
    origin = new URL(page.url).origin;
    if (page.type.includes('html') || page.body.toString('utf8', 0, 512).toLowerCase().includes('<html')) {
      candidates = iconLinks(page.body.toString('utf8'), page.url);
    }
  } catch {
    return null; // no reply: nothing to read an icon from
  }
  candidates.push(`${origin}/apple-touch-icon.png`, `${origin}/favicon.ico`);
  for (const c of new Set(candidates)) {
    const img = await fetchImage(c);
    if (img) return img;
  }
  return null;
}

// ---------------------------------------------------------------- the resolver

export interface LogoInput {
  name: string;
  icon?: string;
  url: string;
  logo?: string;
}

interface IndexEntry {
  file: string | null;
  icon?: string;
  at: number;
}

/** Whether there is a web address to ask for an icon: a service with no page may have a port, or nothing. */
const servesIcon = (s: LogoInput) => !!s.url && !isPort(s.url);

/**
 * Finds and caches a logo for each service, in the order the design gives:
 * an upload, then dashboard-icons by name, then the app's own icon, then a monogram.
 * Lookups for the board (`peek`) never touch the network; `resolve` fills the cache.
 */
export class LogoResolver extends EventEmitter {
  readonly dir: string;
  readonly icons: DashboardIcons;
  private index: Record<string, IndexEntry> = {};
  private indexFile: string;
  private pending = new Map<string, Promise<ResolvedLogo>>();

  constructor(dataDir: string, icons?: DashboardIcons) {
    super();
    this.dir = join(dataDir, 'logos');
    mkdirSync(join(this.dir, 'uploads'), { recursive: true });
    this.indexFile = join(this.dir, 'index.json');
    this.icons = icons ?? new DashboardIcons(join(this.dir, 'dashboard-icons-tree.json'));
    try {
      this.index = JSON.parse(readFileSync(this.indexFile, 'utf8'));
    } catch {
      this.index = {};
    }
  }

  private saveIndex() {
    writeFileSync(this.indexFile, JSON.stringify(this.index, null, 1));
  }

  private hit(key: string): IndexEntry | undefined {
    const e = this.index[key];
    if (e?.file && !existsSync(join(this.dir, e.file))) return undefined;
    return e;
  }

  /** The dashboard-icons name to try: the one given, else one matched on the service's name. */
  iconFor(s: LogoInput): string | undefined {
    return s.icon || this.icons.guess(s.name);
  }

  /** What the board shows right now, from the cache alone. */
  peek(s: LogoInput): ResolvedLogo {
    if (s.logo) return { src: `/logos/${s.logo}`, source: 'upload' };
    const icon = this.iconFor(s);
    if (icon) {
      const e = this.hit(`di:${icon}`);
      if (e?.file) return { src: `/logos/${e.file}`, source: 'dashboard-icons', icon: e.icon };
    }
    const app = this.hit(`app:${s.url}`);
    if (app?.file) return { src: `/logos/${app.file}`, source: 'app' };
    return { src: null, source: 'monogram' };
  }

  /** Whether `resolve` has anything left to try for this service. */
  private settled(s: LogoInput): boolean {
    if (s.logo) return true;
    const icon = this.iconFor(s);
    const di = icon ? this.hit(`di:${icon}`) : undefined;
    if (di?.file) return true;
    // Both sources have to have been asked (recently, for a miss) before giving up on them.
    const asked = (e?: IndexEntry) => !!e && (!!e.file || Date.now() - e.at < APP_MISS_RETRY_MS);
    return (!icon || asked(di)) && (!servesIcon(s) || asked(this.hit(`app:${s.url}`)));
  }

  async resolve(s: LogoInput): Promise<ResolvedLogo> {
    await this.icons.load();
    if (this.settled(s)) return this.peek(s);
    const key = `${this.iconFor(s) ?? ''}|${s.url}`;
    if (!this.pending.has(key)) {
      this.pending.set(
        key,
        this.doResolve(s).finally(() => this.pending.delete(key)),
      );
    }
    return this.pending.get(key)!;
  }

  private async doResolve(s: LogoInput): Promise<ResolvedLogo> {
    const before = JSON.stringify(this.peek(s));
    const icon = this.iconFor(s);
    if (icon) {
      const di = this.hit(`di:${icon}`);
      if (!di || (!di.file && Date.now() - di.at >= APP_MISS_RETRY_MS)) await this.fromDashboardIcons(icon);
    }
    if (!this.peek(s).src && servesIcon(s)) {
      const app = this.hit(`app:${s.url}`);
      if (!app || (!app.file && Date.now() - app.at >= APP_MISS_RETRY_MS)) await this.fromApp(s.url);
    }
    const after = this.peek(s);
    if (JSON.stringify(after) !== before) this.emit('change');
    return after;
  }

  private async fromDashboardIcons(icon: string) {
    const variants = this.icons.available ? this.icons.variants(icon) : [icon];
    const miss = () => {
      this.index[`di:${icon}`] = { file: null, at: Date.now() };
      this.saveIndex();
    };
    if (!variants.length) return miss();
    let chosen = variants[0];
    if (variants.length > 1) {
      let best = -1;
      for (const v of variants) {
        const png = await fetchImage(`${CDN}/png/${v}.png`);
        if (!png || png.ext !== 'png') continue;
        // Prefer the plain name unless a variant reads clearly better.
        const score = readability(png.body) - (v === icon ? 0 : 0.05);
        if (score > best) {
          best = score;
          chosen = v;
        }
      }
    }
    const formats = this.icons.available ? this.icons.formats(chosen) : new Set<Format>(['svg', 'png']);
    for (const f of ['svg', 'png', 'webp'] as Format[]) {
      if (!formats.has(f)) continue;
      const img = await fetchImage(`${CDN}/${f}/${chosen}.${f}`);
      if (!img) continue;
      const file = `di-${chosen}.${img.ext}`;
      writeFileSync(join(this.dir, file), img.body);
      this.index[`di:${icon}`] = { file, icon: chosen, at: Date.now() };
      this.saveIndex();
      return;
    }
    miss();
  }

  private async fromApp(url: string) {
    const img = await findAppIcon(url);
    let file: string | null = null;
    if (img) {
      // Named by content, so a changed icon is a new file and never a stale cached one.
      file = `app-${createHash('sha1').update(img.body).digest('hex').slice(0, 12)}.${img.ext}`;
      writeFileSync(join(this.dir, file), img.body);
    }
    this.index[`app:${url}`] = { file, at: Date.now() };
    this.saveIndex();
  }

  /** Keep an uploaded image, named by its content. Returns the value for the service's `logo`. */
  saveUpload(body: Buffer): string {
    const file = uploadName(body);
    writeFileSync(join(this.dir, file), body);
    return file;
  }
}
