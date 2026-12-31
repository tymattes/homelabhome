// Keeps other websites from using the API through the browser of someone on the network.
// There is no sign-in (docs/design.md), so any page that browser opens could otherwise add
// a service, or have a saved key sent somewhere.

import { isIP } from 'node:net';
import type { Context, MiddlewareHandler } from 'hono';
import { hostnameOf } from '../shared/hosts.js';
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

/** Endings nobody can register, so a name with one is only ever given by the network itself. */
const LOCAL_NAME = /\.(localhost|local|lan|home|internal|intranet|private|localdomain|home\.arpa|test)$/;

/**
 * Whether HomeLabHome may be opened by this name. A website can point its own name at this
 * server's address (DNS rebinding). Its pages are then the same site as HomeLabHome to a browser,
 * and only the name in Host tells them apart. An IP, a name with no dots and a local one can't
 * be a website's; any other has to be in ALLOWED_HOSTS (config.ts).
 */
export function isKnownHost(host: string | undefined, allowed: readonly string[] = []): boolean {
  // Browsers always send one. Without it, it isn't a page's request.
  if (host === undefined) return true;
  const name = hostnameOf(`http://${host}`);
  if (!name) return false;
  if (isIP(name.replace(/^\[|\]$/g, '')) || !name.includes('.') || LOCAL_NAME.test(name)) return true;
  return allowed.some((a) => a === '*' || a === name || (a.startsWith('*.') && name.endsWith(a.slice(1))));
}

export const knownHostOnly =
  (allowed: readonly string[] = []): MiddlewareHandler =>
  async (c, next) => {
    const host = c.req.header('host');
    if (isKnownHost(host, allowed)) return next();
    const name = hostnameOf(`http://${host}`) ?? 'that name';
    const why = `HomeLabHome doesn't know the name ${name}. If it is yours, set the environment variable ALLOWED_HOSTS to ${name} and start HomeLabHome again. Until then, open it by its IP address.`;
    c.header('X-Content-Type-Options', 'nosniff');
    return c.req.path.startsWith('/api/') ? c.json({ error: why }, 403) : c.text(why, 403);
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
