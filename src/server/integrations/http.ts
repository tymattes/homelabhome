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

/** One request to a service, with every failure turned into an `IntegrationError` in words. */
export async function request(
  fetchFn: typeof globalThis.fetch,
  base: string,
  path: string,
  options: RequestOptions = {},
): Promise<Response> {
  let res: Response;
  try {
    res = await fetchFn(joinPath(base, path), {
      method: options.method ?? 'GET',
      headers: options.headers,
      body: options.body,
      redirect: 'follow',
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });
  } catch (e) {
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
