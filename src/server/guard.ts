// Keeps other websites from using the API through the browser of someone on the network.
// There is no sign-in (docs/design.md), so any page that browser opens could otherwise add
// a service, or have a saved key sent somewhere.

import type { Context, MiddlewareHandler } from 'hono';
import { BoardError } from './store.js';

/** A host and port with the scheme's default port left out, so "nas:443" is "nas" over HTTPS. */
function hostIn(scheme: string, host: string): string | null {
  try {
    return new URL(`${scheme}//${host}`).host;
  } catch {
    return null;
  }
}

/**
 * Whether a request comes from another site's page. Browsers say so in Sec-Fetch-Site, but
 * leave it out on a plain-HTTP LAN address, where Origin is all there is: it has to name the
 * host that was asked. With neither, it isn't a page's request (curl, a script).
 */
export function isCrossSite(header: (name: string) => string | undefined): boolean {
  const site = header('sec-fetch-site');
  if (site) return site === 'cross-site';
  const origin = header('origin');
  if (!origin) return false;
  try {
    const from = new URL(origin);
    return !from.host || from.host !== hostIn(from.protocol, header('host') ?? '');
  } catch {
    return true; // "null": a sandboxed page or a local file
  }
}

export const sameSiteOnly: MiddlewareHandler = async (c, next) => {
  if (isCrossSite((name) => c.req.header(name))) {
    return c.json({ error: 'Refused: this request came from another site. Behind a reverse proxy, have it pass the Host header on unchanged.' }, 403);
  }
  await next();
};

/** Only a declared JSON body: a form or a text/plain one is what another site can send without asking. */
export const jsonOnly: MiddlewareHandler = async (c, next) => {
  const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return c.json({ error: 'Send this as application/json.' }, 415);
  await next();
};

/** The JSON object a request carries, or the reason it can't be read. */
export async function jsonBody<T extends object>(c: Context): Promise<T> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new BoardError("That isn't JSON.");
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BoardError('That should be a JSON object.');
  return body as T;
}
