// The integration contract (design/README.md, "The integration contract").
//
// An integration is one self-contained module. This is the part of it the page can
// see: its identity, its fields and its tile size. The server half (fetch and test)
// is in src/server/integrations/types.ts, and the drawing half is a component
// registered in src/client/integrations/index.ts. Adding one never changes the form,
// the board or the stored services.

export type FieldKind = 'text' | 'secret' | 'url' | 'number';

export interface IntegrationField {
  id: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  /** Where to find it, e.g. "In Jellyfin: Dashboard, API keys, then +." */
  hint: string;
  placeholder?: string;
}

/** `small` is 2×1, `large` is 2×2. A generic tile is 1×1 and needs no module. */
export type TileSize = 'small' | 'large';

export interface IntegrationDefinition {
  /** Identity */
  id: string;
  name: string;
  /** dashboard-icons name */
  logo: string;
  /** Service names it matches on, as slugs ("jellyfin", "pi-hole"). */
  matches: string[];
  /** One line the form shows when it offers this integration. */
  pitch: string;
  /** Fields, beyond the address, which is shared and never asked for again. */
  fields: IntegrationField[];
  /** Tile */
  tile: { size: TileSize };
}

export type TestResult = { ok: true; version: string } | { ok: false; error: string };

/** "Pi-hole 1" → "pi-hole-1". Shared so the page and the server match names the same way. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * The module whose names match the service name, if any. A name matches on its slug,
 * on its slug without a trailing number ("Pi-hole 2"), or on its first word.
 */
export function matchIntegration<T extends IntegrationDefinition>(name: string, modules: T[]): T | undefined {
  const slug = slugify(name);
  if (!slug) return undefined;
  const candidates = [slug, slug.replace(/-\d+$/, ''), slug.split('-')[0]];
  for (const c of candidates) {
    const found = modules.find((m) => m.matches.includes(c));
    if (found) return found;
  }
  return undefined;
}
