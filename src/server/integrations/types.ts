import type { IntegrationDefinition, TestResult } from '../../shared/integration.js';

/** Options for a request a module makes to its service. */
export interface RequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Default 8 s. A service that takes longer reads as "no reply". */
  timeoutMs?: number;
}

/** An open WebSocket that carries JSON, for an app with no HTTP API to poll. */
export interface JsonSocket {
  /** False once either end has closed it. */
  readonly open: boolean;
  /**
   * Send `message` and resolve with the first message to arrive that `isAnswer` says yes to.
   * Rejects in words, as `json` does: "no reply" after `timeoutMs` (default 8 s), "connection lost".
   */
  ask<M>(message: unknown, isAnswer: (m: M) => boolean, timeoutMs?: number): Promise<M>;
  close(): void;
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
   * Open a WebSocket at `path`, as `json` reads it. Keep it with `every(key, Infinity, …)` and
   * close it in the module's `close`. It never reconnects by itself: look at `open`.
   */
  socket(path: string, timeoutMs?: number): Promise<JsonSocket>;
  /**
   * Run `fn` at most once every `seconds` for this service, and hand back the last
   * result in between. For the parts of a fetch that change slowly (library counts,
   * recently played) while the rest runs on the module's own interval. A failure is not
   * kept: the next run tries again.
   */
  every<T>(key: string, seconds: number, fn: () => Promise<T>): Promise<T>;
  /**
   * Drop what `every` kept under `key` before its time, so the next `every` runs again, and
   * hand it back (undefined when there was nothing). For a session the app has ended.
   */
  forget<T>(key: string): T | undefined;
}

/** A failure a module reports, in words the tile shows after "can't read <name>: ". */
export class IntegrationError extends Error {
  /** `temporary`: no reply, or a server error. It says nothing about which app this is, so it is worth asking again. */
  constructor(
    message: string,
    readonly temporary = false,
    /** The HTTP status it answered with, when it answered. */
    readonly status?: number,
  ) {
    super(message);
  }
}

/** What detection reads first: the app's home page, after any redirects. */
export interface HomePage {
  title: string;
  html: string;
}

/**
 * The server half of an integration module. Secrets reach it here and nowhere else:
 * the browser never calls a service's API, and gets back only what `fetch` returns
 * for the tile to draw.
 */
export interface IntegrationModule<Data = unknown> extends IntegrationDefinition {
  /** Where the API lives, from the address the tile opens. Default: the address without query or fragment. */
  apiBase?(address: string): string;
  /**
   * For an app whose key must not travel in the clear. `json`, `bytes` and `socket` then only
   * use HTTPS: an http:// address without a port is asked at https:// on the same host, and one
   * with a port is refused in words. Detection sends no key, so it still uses the address as it is.
   */
  secure?: boolean;
  /** Fetch: how to get the data, and how often. Return only what the tile draws. */
  fetch: {
    intervalSeconds: number;
    run(ctx: IntegrationContext): Promise<Data>;
  };
  /**
   * How to recognise the app, whatever the service is called. Asked without a key. A module
   * gives at least one of the two, and both is best.
   */
  detect: {
    /** Whether the home page could be this app's. Read once for every module, so it is what keeps detection cheap. */
    page?(page: HomePage): boolean;
    /**
     * Ask the app itself, on something only it says (`ctx.fields` is empty). Never settle for
     * "it answered": many apps answer any path with their own page. With `page`, asked only
     * when that said yes.
     */
    ask?(ctx: IntegrationContext): Promise<boolean>;
  };
  /** Test connection: the app's version on success, words on failure. It must also make sure this is the app: a new connection is only saved if this passes. */
  test(ctx: IntegrationContext): Promise<TestResult>;
  /**
   * Optional: an image the tile shows (a poster, a thumbnail), fetched by the server so
   * the browser never calls the service and never sees its key. `ref` is a value the
   * module put in its own data; it must check it and refuse anything else.
   */
  image?(ctx: IntegrationContext, ref: string): Promise<{ body: ArrayBuffer; type: string }>;
  /**
   * Optional: hand back what the runs kept open (a session), when the service is removed,
   * stopped or its connection changed, and when HomeLabHome stops. `ctx` is the one the runs
   * had, so `forget` gives what they kept. Never called while a run is still going.
   */
  close?(ctx: IntegrationContext): Promise<void>;
}

/** The part of a module that is safe to send to the page. */
export function definitionOf(m: IntegrationModule<unknown>): IntegrationDefinition {
  return { id: m.id, name: m.name, logo: m.logo, pitch: m.pitch, fields: m.fields, tile: m.tile };
}

/** For a module file: keeps its data type, and lets it sit in the one `modules` list. */
export function defineModule<Data>(m: IntegrationModule<Data>): IntegrationModule<unknown> {
  return m as IntegrationModule<unknown>;
}
