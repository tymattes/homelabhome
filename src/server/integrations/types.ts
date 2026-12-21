import type { IntegrationDefinition, TestResult } from '../../shared/integration.js';

/** Options for a request a module makes to its service. */
export interface RequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Default 8 s. A service that takes longer reads as "no reply". */
  timeoutMs?: number;
}

/** What a module is handed: the service's own address, and the values of its fields. */
export interface IntegrationContext {
  address: string;
  fields: Record<string, string>;
  /** fetch that accepts self-signed certificates, as the address check does. Prefer `json` and `bytes`. */
  fetch: typeof globalThis.fetch;
  /**
   * Request `path` from the service and parse its JSON. `path` is relative to the
   * module's API base (`apiBase`, else the address without its query or #fragment).
   * Failures throw an `IntegrationError` already in words: "key refused", "no reply",
   * "not found: /System/Info", "answered 500".
   */
  json<T = unknown>(path: string, options?: RequestOptions): Promise<T>;
  /** As `json`, for an image or other file: its bytes and content type. */
  bytes(path: string, options?: RequestOptions): Promise<{ body: ArrayBuffer; type: string }>;
  /**
   * Run `fn` at most once every `seconds` for this service, and hand back the last
   * result in between. For the parts of a fetch that change slowly (library counts,
   * recently added) while the rest runs on the module's own interval. A failure is not
   * kept: the next run tries again.
   */
  every<T>(key: string, seconds: number, fn: () => Promise<T>): Promise<T>;
}

/** A failure a module reports, in words the tile shows after "can't read <name>: ". */
export class IntegrationError extends Error {}

/**
 * The server half of an integration module. Secrets reach it here and nowhere else:
 * the browser never calls a service's API, and gets back only what `fetch` returns
 * for the tile to draw.
 */
export interface IntegrationModule<Data = unknown> extends IntegrationDefinition {
  /** Where the API lives, from the address the tile opens. Default: the address without query or fragment. */
  apiBase?(address: string): string;
  /** Fetch: how to get the data, and how often. Return only what the tile draws. */
  fetch: {
    intervalSeconds: number;
    run(ctx: IntegrationContext): Promise<Data>;
  };
  /** Test connection: the app's version on success, words on failure. */
  test(ctx: IntegrationContext): Promise<TestResult>;
  /**
   * Optional: an image the tile shows (a poster, a thumbnail), fetched by the server so
   * the browser never calls the service and never sees its key. `ref` is a value the
   * module put in its own data; it must check it and refuse anything else.
   */
  image?(ctx: IntegrationContext, ref: string): Promise<{ body: ArrayBuffer; type: string }>;
}

/** The part of a module that is safe to send to the page. */
export function definitionOf(m: IntegrationModule<unknown>): IntegrationDefinition {
  return { id: m.id, name: m.name, logo: m.logo, matches: m.matches, pitch: m.pitch, fields: m.fields, tile: m.tile };
}

/** For a module file: keeps its data type, and lets it sit in the one `modules` list. */
export function defineModule<Data>(m: IntegrationModule<Data>): IntegrationModule<unknown> {
  return m as IntegrationModule<unknown>;
}
