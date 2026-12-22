import { EventEmitter } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, unwatchFile, watchFile, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import YAML from 'yaml';
import { slugify } from '../shared/integration.js';
import { ADDRESS_DISPLAYS, SERVICE_KINDS, type AddressDisplay, type Board, type LayoutInput, type Section, type Service, type ServiceInput, type ServiceKind } from '../shared/types.js';
import { SEED_YAML } from './seed.js';

export class BoardError extends Error {}

/** Normalise an address typed without a scheme ("192.0.2.1:8080") and check it. */
export function normaliseUrl(raw: string): string {
  let s = raw.trim();
  if (!s) throw new BoardError('An address is needed.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new BoardError(`"${raw}" is not an address.`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new BoardError('The address must start with http:// or https://.');
  return s;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() || undefined : undefined);

const isDisplay = (v: unknown): v is AddressDisplay => ADDRESS_DISPLAYS.includes(v as AddressDisplay);

const isKind = (v: unknown): v is ServiceKind => SERVICE_KINDS.includes(v as ServiceKind);

/**
 * A service's kind as the file says it. `kind:` wins when it is one HomeLabHome knows.
 * Otherwise a file from before kinds existed had only `check: false`, which the form
 * offered for things off the network, so that reads as external.
 */
export function kindOf(raw: { kind?: unknown; check?: unknown }): ServiceKind {
  if (isKind(raw.kind)) return raw.kind;
  return raw.check === false ? 'external' : 'tracked';
}

/** A direct address as the file has it. One that isn't an address is left out, not fatal. */
function directOf(raw: unknown, url: string): string | undefined {
  const s = str(raw);
  if (!s) return undefined;
  try {
    const direct = normaliseUrl(s);
    return direct === url ? undefined : direct;
  } catch {
    return undefined;
  }
}

/** Turn the parsed file into a Board, tolerating the things people write by hand. */
export function parseBoard(text: string): Board {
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
      const url = str(s.url);
      if (!sname || !url) continue;
      const svc: Service = { id: idFor(sname), name: sname, url, kind: kindOf(s) };
      const direct = directOf(s.direct, url);
      if (direct) svc.direct = direct;
      const icon = str(s.icon);
      if (icon) svc.icon = icon;
      const logo = str(s.logo);
      if (logo) svc.logo = logo;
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
  const addresses = isDisplay(doc.addresses) && doc.addresses !== 'none' ? doc.addresses : undefined;
  return { name: str(doc.name) ?? 'HomeLabHome', ...(addresses ? { addresses } : {}), sections };
}

/** The longest board name the settings menu accepts; a hand edit may write a longer one. */
export const MAX_BOARD_NAME = 60;

/** How many copies of services.yaml a restore keeps in backups/. */
export const KEEP_SNAPSHOTS = 10;

/** The board in the shape services.yaml keeps it, which a backup file shares. */
export function boardDoc(board: Board) {
  return {
    name: board.name,
    ...(board.addresses ? { addresses: board.addresses } : {}),
    sections: board.sections
      .filter((s) => s.services.length > 0)
      .map((s) => ({
        name: s.name,
        ...(s.columns ? { columns: s.columns } : {}),
        ...(s.lane ? { lane: s.lane } : {}),
        services: s.services.map((v) => ({
          name: v.name,
          url: v.url,
          ...(v.direct ? { direct: v.direct } : {}),
          ...(v.icon ? { icon: v.icon } : {}),
          ...(v.logo ? { logo: v.logo } : {}),
          // `check: false` stays beside `kind:` so a HomeLabHome from before kinds still
          // leaves the service unchecked when it reads this file or a backup of it.
          ...(v.kind === 'tracked' ? {} : { check: false, kind: v.kind }),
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
    this.board = parseBoard(this.lastText);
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
      const board = parseBoard(text);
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

  private build(input: ServiceInput, prev?: Service): Service {
    const name = input.name?.trim();
    if (!name) throw new BoardError('A name is needed.');
    const legacy = input as ServiceInput & { check?: unknown };
    if (input.kind !== undefined && !isKind(input.kind)) throw new BoardError(`"${String(input.kind)}" is not a kind of service: it is tracked, shut-down or external.`);
    const svc: Service = { id: prev?.id ?? '', name, url: normaliseUrl(input.url ?? ''), kind: input.kind ?? kindOf(legacy) };
    if (input.direct?.trim()) {
      let direct: string;
      try {
        direct = normaliseUrl(input.direct);
      } catch {
        throw new BoardError(`The direct address "${input.direct.trim()}" is not an http:// or https:// address.`);
      }
      if (direct !== svc.url) svc.direct = direct;
    }
    if (input.icon?.trim()) svc.icon = input.icon.trim();
    if (input.logo?.trim()) svc.logo = input.logo.trim();
    if (input.integration?.type) {
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.integration.fields ?? {})) {
        const value = String(v ?? '').trim();
        // An empty value keeps the one already saved, so secrets never need sending back.
        if (value) fields[k] = value;
        else if (prev?.integration?.type === input.integration.type && prev.integration.fields[k]) fields[k] = prev.integration.fields[k];
      }
      svc.integration = { type: input.integration.type, fields };
    }
    return svc;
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

  update(id: string, input: ServiceInput): Service {
    const board = this.clone();
    const found = findIn(board, id);
    if (!found) throw new BoardError('That service is no longer on the board.');
    const svc = this.build(input, found.service);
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

  /** Which addresses the tiles write out, from the settings menu: the addresses: line. */
  showAddresses(display: unknown) {
    if (!isDisplay(display)) throw new BoardError(`"${String(display)}" is not a choice: it is none, name, direct or both.`);
    const board = this.clone();
    if (display === 'none') delete board.addresses;
    else board.addresses = display;
    this.save(board);
  }

  /** Reorder from the board's edit mode: every section's ids, in their new order. */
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
      sections.push({ ...rest, ...(ls.lane ? { lane: ls.lane } : {}), services });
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
    this.save(board);
  }

  private findByName(name: string, section: string): Service | undefined {
    const s = this.board.sections.find((x) => x.name === (section?.trim() || 'Services'));
    const matches = s?.services.filter((v) => v.name === name) ?? [];
    return matches[matches.length - 1];
  }
}

function findIn(board: Board, id: string) {
  for (const section of board.sections) {
    const index = section.services.findIndex((s) => s.id === id);
    if (index >= 0) return { section, service: section.services[index], index };
  }
  return undefined;
}
