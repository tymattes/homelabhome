// Which of a service's two addresses answers: what its tile shows and what a click opens.

import { hostnameOf } from './hosts.js';
import type { AddressDisplay, CheckResult, ServiceKind, Status } from './types.js';

export interface Addressed {
  kind: ServiceKind;
  url: string;
  direct?: string;
}

export interface Reach {
  status: Status;
  /** What a click opens. */
  href: string;
  /** Up, but only at its secondary address, so that is what a click opens. */
  viaDirect: boolean;
}

/**
 * A service is up if either of its addresses works, and a click opens the first one that does.
 * Any reply is working, with one exception: a 502, 503 or 504 from the main address is a proxy
 * that can't reach the app, so the secondary one decides. If that says the same, it is the
 * app's own answer. The secondary address is `direct` in the code, from when it had to be
 * the app's own; services.yaml calls it `secondary:` (store.ts).
 */
export function reachOf(svc: Addressed, results: Record<string, CheckResult>): Reach {
  const at = (status: Status): Reach => ({ status, href: svc.url, viaDirect: false });
  if (svc.kind !== 'tracked') return at(svc.kind);
  if (!svc.url) return at('unchecked');
  const main = results[svc.url];
  if (!svc.direct) return at(!main ? 'checking' : main === 'down' ? 'down' : 'up');
  const second = results[svc.direct];
  if (main === 'up') return at('up');
  if (main === 'gateway' && second === 'gateway') return at('up');
  // The secondary works: up, but it is opened only once the main one is known not to answer.
  if (second && second !== 'down') return main ? { status: 'up', href: svc.direct, viaDirect: true } : at('up');
  return at(main && second ? 'down' : 'checking');
}

/** An address as a tile writes it: the host and port, without the scheme or path. */
export function hostOf(url: string): string {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `http://${url}`).host;
  } catch {
    return url;
  }
}

const isIp = (url: string) => /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])(:\d+)?$/i.test(hostOf(url));

/**
 * A service's addresses, the likeliest to be the app itself first: an IP before a name, which
 * may lead to a proxy, and then the secondary before the main one. They may be typed in either order.
 */
export function appAddresses(svc: { url: string; direct?: string }): string[] {
  const both = [svc.direct?.trim(), svc.url.trim()].filter((a): a is string => !!a);
  return [...both.filter(isIp), ...both.filter((a) => !isIp(a))];
}

/** A port to check, `tcp://host:port`, which only a service with no page can have. */
export const isPort = (address: string) => /^tcp:\/\//i.test(address);

/** An address that means whichever machine uses it: to HomeLabHome its own container, to a browser the device it is on. */
export const isLoopback = (address: string): boolean => /^(localhost|.+\.localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?)$/.test(hostnameOf(address) ?? '');

/** Where live data is read and the app is asked what it is, so a proxy being down doesn't matter. Empty when there is nowhere. */
export const liveAddress = (svc: { url: string; direct?: string }): string => appAddresses(svc).find((a) => !isPort(a)) ?? '';

/** An address in one spelling, for comparing: with a scheme, and the slash a bare host has. */
function spelled(address: string): string {
  const s = address.trim();
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`).href;
  } catch {
    return s;
  }
}

/** Whether `address` is one of the service's own, which is where its saved key may be sent. */
export const savedAt = (svc: { url: string; direct?: string }, address: string): boolean =>
  [svc.url, svc.direct].some((a) => !!a && spelled(a) === spelled(address));

/** The addresses a tile writes out, for the board's setting. */
export function shownAddresses(svc: { url: string; direct?: string }, display: AddressDisplay = 'none'): string[] {
  if (display === 'none') return [];
  if (display === 'name') return [svc.url];
  // A service whose only address is an IP has that written out here too.
  if (display === 'direct') return svc.direct ? [svc.direct] : isIp(svc.url) ? [svc.url] : [];
  return svc.direct ? [svc.url, svc.direct] : [svc.url];
}
