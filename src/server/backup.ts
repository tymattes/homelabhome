// Backup and restore: the whole board as one JSON file, uploaded logos inside it.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Board, BoardCounts, RestoreSummary } from '../shared/types.js';
import { uploadName, type LogoResolver } from './logos.js';
import { boardDoc, BoardError, parseBoard, type Store, hasNoPage } from './store.js';

export const BACKUP_FORMAT = 'homelabhome-backup';
/**
 * What backups were called before the rename. They restore the same way.
 * TODO(tech debt): remove once no backups made before the rename are kept, along with
 * its test in test/seed-data.test.ts ("reads a backup made before the rename").
 * An old file can be converted instead: set its "format" to "homelabhome-backup".
 */
export const OLD_BACKUP_FORMATS: readonly string[] = ['stackwatch-backup'];
export const BACKUP_VERSION = 1;
/** The most a restore will read. Uploads are at most 2 MB each, and base64 grows them by a third. */
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  /** The board in services.yaml's own shape, integration keys included: this is a full backup. */
  board: ReturnType<typeof boardDoc>;
  /** Uploaded logos, by file name under the logo folder's uploads/, as base64. */
  uploads: Record<string, string>;
}

const UPLOAD_PREFIX = 'uploads/';
/** A name a backup may give an upload: no folders, nothing that climbs out of uploads/. */
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/**
 * The backup for this board. Cached dashboard-icons and app icons are left out, since they
 * are found again; only uploads, which can't be, go in.
 */
export function makeBackup(board: Board, logosDir: string, now = new Date()): BackupFile {
  const uploads: Record<string, string> = {};
  for (const svc of board.sections.flatMap((s) => s.services)) {
    if (!svc.logo?.startsWith(UPLOAD_PREFIX)) continue;
    const name = svc.logo.slice(UPLOAD_PREFIX.length);
    const path = join(logosDir, svc.logo);
    if (!SAFE_NAME.test(name) || uploads[name] || !existsSync(path)) continue;
    uploads[name] = readFileSync(path).toString('base64');
  }
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), board: boardDoc(board), uploads };
}

export function backupFilename(exportedAt: string): string {
  return `homelabhome-backup-${exportedAt.slice(0, 10)}.json`;
}

export function countsOf(board: Board): BoardCounts {
  const services = board.sections.flatMap((s) => s.services);
  return {
    sections: board.sections.filter((s) => s.services.length > 0).length,
    services: services.length,
    uploads: services.filter((s) => s.logo?.startsWith(UPLOAD_PREFIX)).length,
    connected: services.filter((s) => s.integration).length,
    hosts: board.hosts?.length ?? 0,
  };
}

export interface RestorePlan {
  board: Board;
  /** Uploads to write before the board, each under the name its content gives it. */
  uploads: Buffer[];
  summary: RestoreSummary;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

/**
 * Read a backup file and work out the restore, touching nothing. A file HomeLabHome can't
 * restore from throws a BoardError saying why; things it can leave out become problems.
 */
export function planRestore(body: string, current: Board, logosDir: string): RestorePlan {
  if (Buffer.byteLength(body) > MAX_BACKUP_BYTES) throw new BoardError(`That file is over ${MAX_BACKUP_BYTES / 1024 / 1024} MB, which is more than a backup can be.`);
  let doc: unknown;
  try {
    doc = JSON.parse(body);
  } catch {
    throw new BoardError("That file isn't a HomeLabHome backup: it isn't JSON.");
  }
  if (!isObject(doc) || !(doc.format === BACKUP_FORMAT || OLD_BACKUP_FORMATS.includes(doc.format as string))) throw new BoardError(`That file isn't a HomeLabHome backup: it has no "format": "${BACKUP_FORMAT}".`);
  if (typeof doc.version !== 'number') throw new BoardError("That backup doesn't say which version it is.");
  if (doc.version > BACKUP_VERSION) throw new BoardError(`That backup is version ${doc.version}, from a newer HomeLabHome. This one reads version ${BACKUP_VERSION}.`);
  if (doc.version !== BACKUP_VERSION) throw new BoardError(`That backup is version ${doc.version}, which this HomeLabHome can't read.`);
  if (!isObject(doc.board) || !Array.isArray(doc.board.sections)) throw new BoardError('That backup has no board in it.');

  const problems: string[] = [];

  // What the tolerant reader will drop, said before it drops it.
  for (const rs of doc.board.sections) {
    if (!isObject(rs)) continue;
    const section = text(rs.name) || 'Services';
    for (const raw of Array.isArray(rs.services) ? rs.services : []) {
      if (!isObject(raw)) problems.push(`Something in ${section} isn't a service.`);
      else if (!text(raw.name)) problems.push(`A service in ${section} has no name${text(raw.url) ? ` (${text(raw.url)})` : ''}.`);
      else if (!text(raw.url) && !hasNoPage(raw.page)) problems.push(`${text(raw.name)}, in ${section}, has no address.`);
    }
  }

  for (const raw of Array.isArray(doc.board.hosts) ? doc.board.hosts : []) {
    if (!text(isObject(raw) ? raw.name : raw)) problems.push('A host has no name.');
  }

  // JSON is YAML, so the board goes through the same reader as a hand-edited services.yaml.
  let board: Board;
  try {
    board = parseBoard(JSON.stringify(doc.board));
  } catch (e) {
    throw new BoardError(`That backup's board can't be read: ${(e as Error).message}`);
  }
  if (!board.sections.some((s) => s.services.length > 0)) throw new BoardError('That backup has no services on it, so there is nothing to restore.');

  // Uploads: checked as images and renamed by their content, as an upload from the form is.
  const uploads: Buffer[] = [];
  const renamed = new Map<string, string>();
  const rawUploads = isObject(doc.uploads) ? doc.uploads : {};
  for (const [name, data] of Object.entries(rawUploads)) {
    if (!SAFE_NAME.test(name) || typeof data !== 'string') {
      problems.push(`The uploaded logo "${name.slice(0, 60)}" can't be read.`);
      continue;
    }
    const bytes = Buffer.from(data, 'base64');
    try {
      renamed.set(UPLOAD_PREFIX + name, uploadName(bytes));
      uploads.push(bytes);
    } catch (e) {
      problems.push(`The uploaded logo ${name} is left out: ${(e as Error).message}`);
    }
  }
  for (const svc of board.sections.flatMap((s) => s.services)) {
    if (!svc.logo) continue;
    const kept = renamed.get(svc.logo);
    if (kept) svc.logo = kept;
    else if (!(svc.logo.startsWith(UPLOAD_PREFIX) && SAFE_NAME.test(svc.logo.slice(UPLOAD_PREFIX.length)) && existsSync(join(logosDir, svc.logo)))) {
      problems.push(`${svc.name}'s uploaded logo isn't in the file, so its logo will be found again.`);
      delete svc.logo;
    }
  }

  const exportedAt = typeof doc.exportedAt === 'string' && !Number.isNaN(Date.parse(doc.exportedAt)) ? doc.exportedAt : null;
  return {
    board,
    uploads,
    summary: { now: countsOf(current), file: { ...countsOf(board), name: board.name, exportedAt }, problems },
  };
}

/** Write the uploads, then replace the board (which keeps a copy of the old one first). */
export function applyRestore(plan: RestorePlan, store: Store, logos: LogoResolver): string {
  for (const bytes of plan.uploads) logos.saveUpload(bytes);
  return store.replace(plan.board);
}
