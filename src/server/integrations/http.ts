import { IntegrationError, type RequestOptions } from './types.js';

/** The address without its query or #fragment, and without a trailing slash. */
export function defaultApiBase(address: string): string {
  const u = new URL(address);
  return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
}

/** The same place over HTTPS, for a module whose key must not travel in the clear. */
export function secureBase(base: string): string {
  const u = new URL(base);
  if (u.protocol === 'https:') return base;
  // Which port HTTPS is on is anyone's guess beside a port of its own.
  if (u.port) throw new IntegrationError('needs an https:// address');
  return `https://${u.host}${u.pathname}`.replace(/\/+$/, '');
}

export function joinPath(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** Why a request failed, in the words a tile shows. */
function wordsFor(e: unknown): string {
  if (e instanceof IntegrationError) return e.message;
  const err = e as { name?: string; cause?: { code?: string } };
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return 'no reply';
  const code = err.cause?.code;
  if (code === 'ECONNREFUSED') return 'connection refused';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'address not found';
  if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'EHOSTUNREACH') return 'no reply';
  return (e as Error).message || 'request failed';
}

/** Headers that say nothing about who is asking. */
const PLAIN_HEADERS = ['accept', 'content-type'];
const MAX_REDIRECTS = 5;

/** The same place, or the same machine's HTTPS side, where a proxy sends plain HTTP. */
const isSamePlace = (from: URL, to: URL) => from.origin === to.origin || (from.hostname === to.hostname && from.protocol === 'http:' && to.protocol === 'https:');

/**
 * Follows redirects itself, as fetch would hand a key in a header of the app's own (X-API-Key) to
 * wherever it is sent. A request with a key, or with a body, which may hold a password, only goes
 * on within the same place; one with neither goes anywhere.
 */
async function fetchFollowing(fetchFn: typeof globalThis.fetch, address: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  const secret = init.body != null || [...headers.keys()].some((h) => !PLAIN_HEADERS.includes(h));
  let url = new URL(address);
  let { method, body } = init;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchFn(url.href, { ...init, method, body, headers, redirect: 'manual' });
    const location = [301, 302, 303, 307, 308].includes(res.status) ? res.headers.get('location') : null;
    if (!location) return res;
    await res.body?.cancel();
    const next = new URL(location, url);
    if (secret && !isSamePlace(url, next)) throw new IntegrationError(`sends HomeLabHome on to ${next.host}: use that address`);
    if (method !== 'GET' && (res.status === 303 || (res.status < 303 && method === 'POST'))) {
      method = 'GET';
      body = undefined;
      headers.delete('content-type');
    }
    url = next;
  }
  throw new IntegrationError('redirects too many times');
}

/** One request to a service, with every failure turned into an `IntegrationError` in words. */
export async function request(
  fetchFn: typeof globalThis.fetch,
  base: string,
  path: string,
  options: RequestOptions = {},
): Promise<Response> {
  let res: Response;
  try {
    res = await fetchFollowing(fetchFn, joinPath(base, path), {
      method: options.method ?? 'GET',
      headers: options.headers,
      body: options.body,
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });
  } catch (e) {
    if (e instanceof IntegrationError) throw e;
    throw new IntegrationError(wordsFor(e), true);
  }
  if (res.ok) return res;
  const bare = `/${path.replace(/^\/+/, '').split('?')[0]}`;
  if (res.status === 401 || res.status === 403) throw new IntegrationError('key refused', false, res.status);
  if (res.status === 404) throw new IntegrationError(`not found: ${bare}`, false, res.status);
  throw new IntegrationError(`answered ${res.status} to ${bare}`, res.status >= 500, res.status);
}

export async function requestJson<T>(fetchFn: typeof globalThis.fetch, base: string, path: string, options?: RequestOptions): Promise<T> {
  const res = await request(fetchFn, base, path, options);
  try {
    return (await res.json()) as T;
  } catch {
    throw new IntegrationError('answered, but not with JSON: is the address right?');
  }
}

export async function requestBytes(fetchFn: typeof globalThis.fetch, base: string, path: string, options?: RequestOptions) {
  const res = await request(fetchFn, base, path, options);
  return { body: await res.arrayBuffer(), type: res.headers.get('content-type') ?? 'application/octet-stream' };
}
