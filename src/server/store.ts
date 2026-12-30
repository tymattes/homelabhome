import { EventEmitter } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, unwatchFile, watchFile, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import YAML from 'yaml';
import { hostnameOf, parentsOf, placeOf, withinHost } from '../shared/hosts.js';
import { slugify } from '../shared/integration.js';
import { liveAddress, savedAt } from '../shared/reach.js';
import { ADDRESS_DISPLAYS, SERVICE_KINDS, type AddressDisplay, type AlsoOn, type Board, type Host, type HostInput, type LayoutInput, type Section, type Service, type ServiceInput, type ServiceKind } from '../shared/types.js';
import { SEED_YAML } from './seed.js';

export class BoardError extends Error {}

/** Normalise an address typed without a scheme ("192.0.2.1:8080") and check it. `orPort` takes `tcp://host:port` too. */
export function normaliseUrl(raw: string, orPort = false): string {
  let s = raw.trim();
  if (!s) throw new BoardError('An address is needed.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new BoardError(`"${raw}" is not an address.`);
  }
  if (orPort && u.protocol === 'tcp:') {
    if (!u.hostname || !Number(u.port)) throw new BoardError('That address needs a host and a port, such as tcp://192.0.2.10:9000.');
    return `tcp://${u.host}`;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new BoardError('The address must start with http:// or https://.');
  return s;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() || undefined : undefined);

/** The names services.yaml uses where the code has kept older ones. Files with the older ones still read. */
const FILE_KIND: Partial<Record<ServiceKind, string>> = { 'shut-down': 'stopped' };
const FILE_DISPLAY: Partial<Record<AddressDisplay, string>> = { name: 'main', direct: 'secondary' };

/** A value as the code names it, from either name the file may use. */
function fromFile(names: Record<string, string>, v: unknown): unknown {
  return Object.keys(names).find((k) => names[k] === v) ?? v;
}

const isDisplay = (v: unknown): v is AddressDisplay => ADDRESS_DISPLAYS.includes(v as AddressDisplay);

const isKind = (v: unknown): v is ServiceKind => SERVICE_KINDS.includes(v as ServiceKind);

/**
 * A service's kind as the file says it. `kind:` wins when it is one HomeLabHome knows
 * (`stopped` is shut-down).
 * Otherwise a file from before kinds existed had only `check: false`, which the form
 * offered for things off the network, so that reads as external.
 */
export function kindOf(raw: { kind?: unknown; check?: unknown }): ServiceKind {
  const kind = fromFile(FILE_KIND, raw.kind);
  if (isKind(kind)) return kind;
  return raw.check === false ? 'external' : 'tracked';
}

/** A service's addresses from the form, or the reason one of them can't be saved. */
export function addressesOf(input: { url?: string; direct?: string }, noPage = false): { url: string; direct?: string } {
  // With no page to open there may be no address either.
  if (noPage && !input.url?.trim()) return { url: input.direct?.trim() ? normaliseUrl(input.direct, true) : '' };
  const url = normaliseUrl(input.url ?? '', noPage);
  if (!input.direct?.trim()) return { url };
  let direct: string;
  try {
    direct = normaliseUrl(input.direct, noPage);
  } catch {
    // The form puts this under the field it names (ServiceForm.tsx).
    throw new BoardError(`The secondary address "${input.direct.trim()}" is not an http:// or https:// address${noPage ? ', or a port such as tcp://192.0.2.10:9000' : ''}.`);
  }
  return direct === url ? { url } : { url, direct };
}

/** A secondary address as the file has it. One that isn't an address is left out, not fatal. */
function directOf(raw: unknown, url: string, noPage: boolean): string | undefined {
  const s = str(raw);
  if (!s) return undefined;
  try {
    const direct = normaliseUrl(s, noPage);
    return direct === url ? undefined : direct;
  } catch {
    return undefined;
  }
}

/**
 * The hosts: list as the file has it. A second host of the same name adds what the first
 * left out. An unknown parent or a loop is kept as written and read around (hosts.ts), so
 * a slip in a hand edit can still be put right by hand.
 */
function hostsOf(raw: unknown): Host[] {
  const hosts: Host[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const r = (entry && typeof entry === 'object' ? entry : { name: entry }) as Record<string, unknown>;
    const name = str(r.name);
    if (!name) continue;
    const host: Host = { name };
    for (const key of ['address', 'detail', 'in'] as const) {
      const value = str(r[key]);
      if (value) host[key] = value;
    }
    const first = hosts.find((h) => h.name === name);
    if (first) Object.assign(first, { ...host, ...first });
    else hosts.push(host);
  }
  return hosts;
}

/** `page: false`, or the `no` a hand edit may say it with, which YAML reads as text. */
export const hasNoPage = (v: unknown): boolean => v === false || (typeof v === 'string' && /^(no|false)$/i.test(v.trim()));

/** Whether a service as sent has no page. One left out by a page from before it could be said stays as it was. */
export const sentNoPage = (input: { page?: unknown }, prev?: Service): boolean => (input.page === undefined ? prev?.page === false : hasNoPage(input.page));

/** A port as the file or the form has it; null when it isn't one. */
function portOf(v: unknown): number | null {
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

const isOrder = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;

/** The other hosts a service has a part on, each once. An entry may be just the host's name. */
function alsoOf(raw: unknown): AlsoOn[] {
  const also: AlsoOn[] = [];
  for (const entry of Array.isArray(raw) ? raw : raw ? [raw] : []) {
    const r = (entry && typeof entry === 'object' ? entry : { host: entry }) as Record<string, unknown>;
    const host = str(r.host);
    if (!host || also.some((a) => a.host === host)) continue;
    const as = str(r.as);
    const port = portOf(r.port);
    also.push({ host, ...(as ? { as } : {}), ...(port ? { port } : {}), ...(isOrder(r.hostOrder) ? { hostOrder: r.hostOrder } : {}) });
  }
  return also;
}

/** The Hosts view's columns: lists of card names, each name once. A column of one may be written without its list. */
function columnsOf(raw: unknown): string[][] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .map((column: unknown) =>
      (Array.isArray(column) ? column : [column]).flatMap((entry: unknown) => {
        const name = str(entry);
        if (!name || seen.has(name)) return [];
        seen.add(name);
        return [name];
      }),
    )
    .filter((c) => c.length);
}

/**
 * A service's address as the file has it, given a scheme if it has none. One that isn't an
 * address is kept as written: the tile says "no reply", and the next save doesn't lose it.
 */
function urlOf(raw: string, name: string, noPage: boolean, warn: (problem: string) => void): string {
  try {
    return normaliseUrl(raw, noPage);
  } catch (e) {
    warn(`${name}: ${(e as Error).message}`);
    return raw;
  }
}

/** Turn the parsed file into a Board, tolerating the things people write by hand. `warn` hears what it couldn't use. */
export function parseBoard(text: string, warn: (problem: string) => void = () => {}): Board {
  const doc = YAML.parse(text) ?? {};
  if (typeof doc !== 'object' || Array.isArray(doc)) throw new BoardError('services.yaml should be a map with name and sections.');
  const used = new Set<string>();
  const idFor = (name: string) => {
    const base = slugify(name) || 'service';
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
  const rawSections: unknown[] = Array.isArray(doc.sections) ? doc.sections : [];
  const sections: Section[] = [];
  for (const rs of rawSections) {
    if (!rs || typeof rs !== 'object') continue;
    const r = rs as Record<string, unknown>;
    const name = str(r.name) ?? 'Services';
    const columns = typeof r.columns === 'number' ? Math.min(4, Math.max(1, Math.round(r.columns))) : undefined;
    const lane = typeof r.lane === 'number' && r.lane >= 1 ? Math.round(r.lane) : undefined;
    const services: Service[] = [];
    for (const raw of Array.isArray(r.services) ? r.services : []) {
      if (!raw || typeof raw !== 'object') continue;
      const s = raw as Record<string, unknown>;
      const sname = str(s.name);
      const noPage = hasNoPage(s.page);
      const written = str(s.url) ?? (noPage ? str(s.secondary ?? s.direct) : undefined);
      if (!sname || !(written || noPage)) {
        warn(`${sname ?? written ?? 'A service'} in ${name} has no ${sname ? 'address' : 'name'}, so it is left out.`);
        continue;
      }
      const url = written ? urlOf(written, sname, noPage, warn) : '';
      const svc: Service = { id: idFor(sname), name: sname, url, kind: kindOf(s) };
      const direct = directOf(s.secondary ?? s.direct, url, noPage);
      if (direct) svc.direct = direct;
      const icon = str(s.icon);
      if (icon) svc.icon = icon;
      const logo = str(s.logo);
      if (logo) svc.logo = logo;
      if (noPage) svc.page = false;
      const host = str(s.host);
      if (host) svc.host = host;
      if (isOrder(s.hostOrder)) svc.hostOrder = s.hostOrder;
      const also = alsoOf(s.also);
      if (also.length) svc.also = also;
      const integ = s.integration as Record<string, unknown> | undefined;
      if (integ && typeof integ === 'object' && str(integ.type)) {
        const fields: Record<string, string> = {};
        for (const [k, v] of Object.entries(integ)) if (k !== 'type' && str(v) !== undefined) fields[k] = str(v)!;
        svc.integration = { type: str(integ.type)!, fields };
      }
      services.push(svc);
    }
    const existing = sections.find((x) => x.name === name);
    if (existing) existing.services.push(...services);
    else sections.push({ name, ...(columns ? { columns } : {}), ...(lane ? { lane } : {}), services });
  }
  const display = fromFile(FILE_DISPLAY, doc.addresses);
  const addresses = isDisplay(display) && display !== 'none' ? display : undefined;
  const hosts = hostsOf(doc.hosts);
  const hostColumns = columnsOf(doc.hostColumns);
  return {
    name: str(doc.name) ?? 'HomeLabHome',
    ...(addresses ? { addresses } : {}),
    ...(hosts.length ? { hosts } : {}),
    ...(hostColumns.length ? { hostColumns } : {}),
    sections,
  };
}

/** The longest board name the settings menu accepts; a hand edit may write a longer one. */
export const MAX_BOARD_NAME = 60;

/** The longest section name its rename window accepts; a hand edit may write a longer one. */
export const MAX_SECTION_NAME = 60;

/** The longest host name the Hosts window accepts; a hand edit may write a longer one. */
export const MAX_HOST_NAME = 60;

/** The longest word for what runs on another host that the form accepts; a hand edit may write a longer one. */
export const MAX_AS = 24;

/** How many copies of services.yaml a restore keeps in backups/. */
export const KEEP_SNAPSHOTS = 10;

/** The board in the shape services.yaml keeps it, which a backup file shares. */
export function boardDoc(board: Board) {
  return {
    name: board.name,
    ...(board.addresses ? { addresses: FILE_DISPLAY[board.addresses] ?? board.addresses } : {}),
    ...(board.hosts?.length
      ? {
          hosts: board.hosts.map((h) => ({
            name: h.name,
            ...(h.address ? { address: h.address } : {}),
            ...(h.detail ? { detail: h.detail } : {}),
            ...(h.in ? { in: h.in } : {}),
          })),
        }
      : {}),
    ...(board.hostColumns?.length ? { hostColumns: board.hostColumns } : {}),
    sections: board.sections
      .filter((s) => s.services.length > 0)
      .map((s) => ({
        name: s.name,
        ...(s.columns ? { columns: s.columns } : {}),
        ...(s.lane ? { lane: s.lane } : {}),
        services: s.services.map((v) => ({
          name: v.name,
          ...(v.url ? { url: v.url } : {}),
          ...(v.direct ? { secondary: v.direct } : {}),
          ...(v.icon ? { icon: v.icon } : {}),
          ...(v.logo ? { logo: v.logo } : {}),
          // `check: false` stays beside `kind:` so a HomeLabHome from before kinds still
          // leaves the service unchecked when it reads this file or a backup of it.
          ...(v.kind === 'tracked' ? {} : { check: false, kind: FILE_KIND[v.kind] ?? v.kind }),
          ...(v.page === false ? { page: false } : {}),
          ...(v.host ? { host: v.host } : {}),
          ...(v.hostOrder ? { hostOrder: v.hostOrder } : {}),
          ...(v.also?.length ? { also: v.also } : {}),
          ...(v.integration ? { integration: { type: v.integration.type, ...v.integration.fields } } : {}),
        })),
      })),
  };
}

export function serialiseBoard(board: Board, header: string): string {
  return header + YAML.stringify(boardDoc(board), { lineWidth: 0 });
}

/** The comment block at the top of the file, kept when the form rewrites it. */
export function leadingComments(text: string): string {
  const lines = text.split('\n');
  const head: string[] = [];
  for (const l of lines) {
    if (l.startsWith('#') || (l.trim() === '' && head.length)) head.push(l);
    else break;
  }
  while (head.length && head[head.length - 1].trim() === '') head.pop();
  return head.length ? head.join('\n') + '\n' : '';
}

const warnOf = (problem: string) => console.warn(`services.yaml: ${problem}`);

/**
 * services.yaml on the volume. The form's changes go through here; hand edits are
 * picked up by watching the file. Emits 'change' with the new board.
 */
export class Store extends EventEmitter {
  readonly path: string;
  board: Board;
  /** The last problem reading the file by hand-edit, shown in the log; the last good board stays. */
  lastError: string | null = null;
  private lastText = '';

  constructor(path: string) {
    super();
    this.path = path;
    mkdirSync(dirname(path), { recursive: true });
    if (!existsSync(path)) writeFileSync(path, SEED_YAML);
    this.lastText = readFileSync(path, 'utf8');
    this.board = parseBoard(this.lastText, warnOf);
  }

  watch(intervalMs = 2000) {
    // Polling rather than fs.watch: it survives editors that replace the file, and bind mounts.
    watchFile(this.path, { interval: intervalMs }, () => this.reload());
  }

  close() {
    unwatchFile(this.path);
  }

  reload() {
    let text: string;
    try {
      text = readFileSync(this.path, 'utf8');
    } catch {
      return;
    }
    if (text === this.lastText) return;
    try {
      const board = parseBoard(text, warnOf);
      this.lastText = text;
      this.board = board;
      this.lastError = null;
      this.emit('change', board);
    } catch (e) {
      this.lastError = (e as Error).message;
      console.warn(`services.yaml has a problem, keeping the last good board: ${this.lastError}`);
    }
  }

  private save(board: Board) {
    const text = serialiseBoard(board, leadingComments(this.lastText));
    const tmp = join(dirname(this.path), '.services.yaml.tmp');
    writeFileSync(tmp, text);
    try {
      renameSync(tmp, this.path);
    } catch {
      // A single-file bind mount cannot be replaced by rename; write in place instead.
      writeFileSync(this.path, text);
    }
    this.lastText = text;
    // Parsed back, so ids follow the file as written (a rename changes an id).
    this.board = parseBoard(text);
    this.emit('change', this.board);
  }

  /** Where restores keep the services.yaml they replaced. */
  get snapshotDir(): string {
    return join(dirname(this.path), 'backups');
  }

  /**
   * Replace the whole board (a restore). The file as it is now is copied to
   * backups/services-<timestamp>.yaml first, keeping the last KEEP_SNAPSHOTS.
   * Returns the copy's path.
   */
  replace(board: Board, now = new Date()): string {
    mkdirSync(this.snapshotDir, { recursive: true });
    const snapshot = join(this.snapshotDir, `services-${now.toISOString().replace(/[:.]/g, '-')}.yaml`);
    if (existsSync(this.path)) copyFileSync(this.path, snapshot);
    else writeFileSync(snapshot, this.lastText);
    const old = readdirSync(this.snapshotDir)
      .filter((f) => /^services-.*\.yaml$/.test(f))
      .sort();
    for (const f of old.slice(0, Math.max(0, old.length - KEEP_SNAPSHOTS))) unlinkSync(join(this.snapshotDir, f));
    this.save(structuredClone(board));
    return snapshot;
  }

  find(id: string): { section: Section; service: Service; index: number } | undefined {
    for (const section of this.board.sections) {
      const index = section.services.findIndex((s) => s.id === id);
      if (index >= 0) return { section, service: section.services[index], index };
    }
    return undefined;
  }

  private clone(): Board {
    return structuredClone(this.board);
  }

  private build(input: ServiceInput, prev?: Service, emptied: string[] = []): Service {
    const name = input.name?.trim();
    if (!name) throw new BoardError('A name is needed.');
    const legacy = input as ServiceInput & { check?: unknown };
    if (input.kind !== undefined && !isKind(input.kind)) throw new BoardError(`"${String(input.kind)}" is not a kind of service: it is tracked, shut-down or external.`);
    const noPage = sentNoPage(input, prev);
    const svc: Service = { id: prev?.id ?? '', name, ...addressesOf(input, noPage), kind: input.kind ?? kindOf(legacy) };
    if (input.icon?.trim()) svc.icon = input.icon.trim();
    if (input.logo?.trim()) svc.logo = input.logo.trim();
    if (noPage) svc.page = false;
    const host = str(input.host);
    if (host) {
      // One a hand edit left naming no host stays as it is until another is picked.
      if (host !== prev?.host && !this.board.hosts?.some((h) => h.name === host)) throw new BoardError(`There is no host called "${host}" any more.`);
      svc.host = host;
    }
    // Left out by a page from before there were any, so they stay. One on the host it is on itself says nothing new.
    const also = input.also === undefined ? (prev?.also ?? []) : this.checkAlso(input.also, prev?.also);
    const place = placeOf(svc, this.board.hosts ?? []);
    const elsewhere = also.filter((a) => place.at !== 'host' || place.name !== a.host);
    if (elsewhere.length) svc.also = elsewhere;
    // On another host its old place means nothing: it goes last there.
    if (prev?.hostOrder && svc.host === prev.host) svc.hostOrder = prev.hostOrder;
    // With nowhere to read it from there is no live data.
    if (input.integration?.type && liveAddress(svc)) {
      // A field left empty, or not sent at all as the form does with one nobody typed in, keeps
      // the value already saved, so secrets never need sending back. Not at an address the
      // service didn't have, though: a key is never carried to a new one (app.ts asks for it).
      const keep = prev?.integration?.type === input.integration.type && savedAt(prev, liveAddress(svc));
      const fields: Record<string, string> = keep ? { ...prev.integration!.fields } : {};
      for (const id of emptied) delete fields[id];
      for (const [k, v] of Object.entries(input.integration.fields ?? {})) {
        const value = String(v ?? '').trim();
        if (value) fields[k] = value;
      }
      svc.integration = { type: input.integration.type, fields };
    }
    return svc;
  }

  /** The other hosts as the page sent them. One a hand edit left naming no host may stay. */
  private checkAlso(raw: unknown, prev: AlsoOn[] = []): AlsoOn[] {
    for (const a of Array.isArray(raw) ? raw : []) {
      if (a?.port != null && !portOf(a.port)) throw new BoardError('A port is a number from 1 to 65535.');
    }
    const also = alsoOf(raw);
    for (const a of also) {
      if (!prev.some((p) => p.host === a.host) && !this.board.hosts?.some((h) => h.name === a.host)) throw new BoardError(`There is no host called "${a.host}" any more.`);
      if ((a.as?.length ?? 0) > MAX_AS && !prev.some((p) => p.as === a.as)) throw new BoardError(`What runs on ${a.host} can be at most ${MAX_AS} characters.`);
    }
    return also;
  }

  private sectionFor(board: Board, name: string): Section {
    const n = name?.trim() || 'Services';
    let s = board.sections.find((x) => x.name === n);
    if (!s) {
      s = { name: n, services: [] };
      board.sections.push(s);
    }
    return s;
  }

  add(input: ServiceInput): Service {
    const board = this.clone();
    const svc = this.build(input);
    this.sectionFor(board, input.section).services.push(svc);
    this.save(board);
    return this.findByName(svc.name, input.section)!;
  }

  /** `emptied`: integration fields to drop, where an empty one would otherwise keep its saved value. */
  update(id: string, input: ServiceInput, emptied: string[] = []): Service {
    const board = this.clone();
    const found = findIn(board, id);
    if (!found) throw new BoardError('That service is no longer on the board.');
    const svc = this.build(input, found.service, emptied);
    const target = input.section?.trim() || found.section.name;
    if (target === found.section.name) {
      found.section.services[found.index] = svc;
    } else {
      found.section.services.splice(found.index, 1);
      this.sectionFor(board, target).services.push(svc);
    }
    this.save(board);
    return this.findByName(svc.name, target)!;
  }

  remove(id: string) {
    const board = this.clone();
    const found = findIn(board, id);
    if (!found) throw new BoardError('That service is no longer on the board.');
    found.section.services.splice(found.index, 1);
    this.save(board);
  }

  /** Rename the board, from the settings menu: the name: line in services.yaml. */
  rename(name: unknown) {
    const n = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
    if (!n) throw new BoardError('A name is needed.');
    if (n.length > MAX_BOARD_NAME) throw new BoardError(`A name can be at most ${MAX_BOARD_NAME} characters.`);
    const board = this.clone();
    board.name = n;
    this.save(board);
  }

  /** Rename a section, from its header in edit mode. It keeps its place, its width and its services. */
  renameSection(name: string, to: unknown) {
    const n = typeof to === 'string' ? to.trim().replace(/\s+/g, ' ') : '';
    if (!n) throw new BoardError('A name is needed.');
    const board = this.clone();
    const section = board.sections.find((s) => s.name === name);
    if (!section) throw new BoardError('That section is no longer there.');
    if (n === name) return;
    if (n.length > MAX_SECTION_NAME) throw new BoardError(`A name can be at most ${MAX_SECTION_NAME} characters.`);
    // Two of one name are read back as one section, which a rename shouldn't do by surprise.
    if (board.sections.some((s) => s.name === n)) throw new BoardError(`There is already a section called "${n}".`);
    section.name = n;
    this.save(board);
  }

  /** Which addresses the tiles write out, from the settings menu: the addresses: line. */
  showAddresses(display: unknown) {
    if (!isDisplay(display)) throw new BoardError(`"${String(display)}" is not a choice: it is none, name, direct or both.`);
    const board = this.clone();
    if (display === 'none') delete board.addresses;
    else board.addresses = display;
    this.save(board);
  }

  // ---------------------------------------------------------------- hosts

  /** Check a host from the Hosts window. `prev` is the one being changed. */
  private buildHost(board: Board, input: HostInput, prev?: Host): Host {
    const hosts = board.hosts ?? [];
    const name = (str(input.name) ?? '').replace(/\s+/g, ' ');
    if (!name) throw new BoardError('A name is needed.');
    if (name !== prev?.name) {
      if (name.length > MAX_HOST_NAME) throw new BoardError(`A name can be at most ${MAX_HOST_NAME} characters.`);
      if (hosts.some((h) => h.name === name)) throw new BoardError(`There is already a host called "${name}".`);
    }
    const host: Host = { name };
    const address = str(input.address);
    if (address) {
      // A pasted http://192.0.2.10:8096 is that machine's address too.
      const hostname = hostnameOf(address);
      if (!hostname) throw new BoardError(`"${address}" is not an IP address or a hostname.`);
      host.address = hostname.replace(/^\[|\]$/g, '');
    }
    const detail = str(input.detail);
    if (detail) host.detail = detail;
    const parent = str(input.in);
    if (parent) {
      if (!hosts.some((h) => h.name === parent)) throw new BoardError(`There is no host called "${parent}" any more.`);
      if (prev && withinHost(hosts, prev.name).has(parent)) throw new BoardError(`${prev.name} can't go inside ${parent === prev.name ? 'itself' : `${parent}, which is inside it`}.`);
      host.in = parent;
    }
    return host;
  }

  /** Put the ticked services on `name`, and send the unticked ones back to automatic. */
  private runHere(board: Board, name: string, input: HostInput) {
    const tick = new Set(input.tick ?? []);
    const untick = new Set(input.untick ?? []);
    for (const svc of board.sections.flatMap((s) => s.services)) {
      const host = tick.has(svc.id) ? name : untick.has(svc.id) ? undefined : svc.host;
      if (host === svc.host) continue;
      delete svc.hostOrder;
      if (host) svc.host = host;
      else delete svc.host;
    }
  }

  addHost(input: HostInput) {
    const board = this.clone();
    const host = this.buildHost(board, input);
    board.hosts = [...(board.hosts ?? []), host];
    this.runHere(board, host.name, input);
    this.save(board);
  }

  /** Change a host. A new name follows through to the services and the hosts that name it. */
  updateHost(name: string, input: HostInput) {
    const board = this.clone();
    const at = board.hosts?.findIndex((h) => h.name === name) ?? -1;
    if (at < 0) throw new BoardError('That host is no longer there.');
    const hosts = board.hosts!;
    const host = this.buildHost(board, input, hosts[at]);
    hosts[at] = host;
    if (host.name !== name) {
      for (const h of hosts) if (h.in === name) h.in = host.name;
      for (const svc of board.sections.flatMap((s) => s.services)) {
        if (svc.host === name) svc.host = host.name;
        for (const a of svc.also ?? []) if (a.host === name) a.host = host.name;
      }
      board.hostColumns = board.hostColumns?.map((c) => c.map((n) => (n === name ? host.name : n)));
    }
    this.runHere(board, host.name, input);
    this.save(board);
  }

  /** Remove a host. Its services go back to automatic, agents on it go, and the hosts inside it move up a level. */
  removeHost(name: string) {
    const board = this.clone();
    const hosts = board.hosts ?? [];
    if (!hosts.some((h) => h.name === name)) throw new BoardError('That host is no longer there.');
    const parents = parentsOf(hosts);
    const up = parents.get(name);
    for (const h of hosts) {
      if (parents.get(h.name) !== name) continue;
      if (up) h.in = up;
      else delete h.in;
    }
    for (const svc of board.sections.flatMap((s) => s.services)) {
      svc.also = svc.also?.filter((a) => a.host !== name);
      if (svc.host !== name) continue;
      delete svc.host;
      delete svc.hostOrder;
    }
    board.hosts = hosts.filter((h) => h.name !== name);
    board.hostColumns = board.hostColumns?.map((c) => c.filter((n) => n !== name)).filter((c) => c.length);
    this.save(board);
  }

  /** Put the hosts in this order. One the page did not mention (added by hand meanwhile) goes last. */
  orderHosts(names: unknown) {
    if (!Array.isArray(names)) throw new BoardError('An order is a list of host names.');
    const board = this.clone();
    sortHosts(board, names);
    // Arranged cards keep their columns, and follow the new order down each.
    board.hostColumns = board.hostColumns?.map((column) => {
      const inOrder = board.hosts!.map((h) => h.name).filter((n) => column.includes(n));
      return column.map((n) => (board.hosts!.some((h) => h.name === n) ? inOrder.shift()! : n));
    });
    this.save(board);
  }

  /** Save edit mode's moves: every section's ids in their new order, and what was moved in the Hosts view. */
  layout(input: LayoutInput) {
    const board = this.clone();
    const all = new Map(board.sections.flatMap((s) => s.services.map((v) => [v.id, v] as const)));
    const placed = new Set<string>();
    const sections: Section[] = [];
    for (const ls of input.sections ?? []) {
      const prev = board.sections.find((s) => s.name === ls.name);
      const services = ls.ids.map((id) => all.get(id)).filter((v): v is Service => !!v && !placed.has(v.id));
      services.forEach((v) => placed.add(v.id));
      const { lane: _old, ...rest } = prev ?? { name: ls.name };
      sections.push({ ...rest, ...(ls.lane ? { lane: ls.lane } : {}), ...(isTilesAcross(ls.columns) ? { columns: ls.columns } : {}), services });
    }
    // Anything the page did not mention (added by hand meanwhile) stays where it was.
    for (const s of board.sections) {
      const rest = s.services.filter((v) => !placed.has(v.id));
      if (!rest.length) continue;
      const target = sections.find((x) => x.name === s.name);
      if (target) target.services.push(...rest);
      else sections.push({ ...s, services: rest });
    }
    board.sections = sections;
    this.arrangeHosts(board, input.hosts);
    this.save(board);
  }

  private arrangeHosts(board: Board, moved: LayoutInput['hosts']) {
    if (Array.isArray(moved?.order)) sortHosts(board, moved.order);
    if (Array.isArray(moved?.columns)) board.hostColumns = columnsOf(moved.columns);
    for (const t of Array.isArray(moved?.tiles) ? moved.tiles : []) {
      const svc = findIn(board, t.id)?.service;
      if (!svc) continue;
      if (t.host && t.host !== svc.host && !board.hosts?.some((h) => h.name === t.host)) throw new BoardError(`There is no host called "${t.host}" any more.`);
      if (t.host) svc.host = t.host;
      else delete svc.host;
      if (isOrder(t.order)) svc.hostOrder = t.order;
      else delete svc.hostOrder;
      if (t.also) svc.also = this.checkAlso(t.also, svc.also);
    }
  }

  private findByName(name: string, section: string): Service | undefined {
    const s = this.board.sections.find((x) => x.name === (section?.trim() || 'Services'));
    const matches = s?.services.filter((v) => v.name === name) ?? [];
    return matches[matches.length - 1];
  }
}

/** Put the hosts in this order. One not named goes last. */
function sortHosts(board: Board, names: unknown[]) {
  const place = (h: Host) => (names.includes(h.name) ? names.indexOf(h.name) : names.length);
  board.hosts = (board.hosts ?? []).toSorted((a, b) => place(a) - place(b));
}

const isTilesAcross = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 4;

function findIn(board: Board, id: string) {
  for (const section of board.sections) {
    const index = section.services.findIndex((s) => s.id === id);
    if (index >= 0) return { section, service: section.services[index], index };
  }
  return undefined;
}
