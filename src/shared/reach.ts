// Which of a service's two addresses answers: what its tile shows and what a click opens.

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
  /** Up, but only at its direct address: the name (a proxy or DNS) is what failed. */
  viaDirect: boolean;
}

/**
 * With a direct address, that decides whether the app is up, because a proxy answers 502
 * for an app that is gone. The name only decides which address a click opens.
 */
export function reachOf(svc: Addressed, results: Record<string, CheckResult>): Reach {
  const at = (status: Status): Reach => ({ status, href: svc.url, viaDirect: false });
  if (svc.kind !== 'tracked') return at(svc.kind);
  const name = results[svc.url];
  if (!svc.direct) return at(!name ? 'checking' : name === 'down' ? 'down' : 'up');
  const direct = results[svc.direct];
  if (!direct) return at('checking');
  if (direct === 'down') return at('down');
  // A gateway error at both addresses is the app's own answer, passed on by the proxy.
  if (name === 'down' || (name === 'gateway' && direct === 'up')) return { status: 'up', href: svc.direct, viaDirect: true };
  return at('up');
}

/**
 * How many services are open only at their direct address, when that looks like one shared
 * cause (the proxy, or DNS): two or more, and at least half of those that could tell. 0 otherwise.
 */
export function namesDown(services: Addressed[], results: Record<string, CheckResult>): number {
  const telling = services.filter((s) => s.kind === 'tracked' && s.direct && results[s.url] && reachOf(s, results).status === 'up');
  const via = telling.filter((s) => reachOf(s, results).viaDirect).length;
  return via >= 2 && via * 2 >= telling.length ? via : 0;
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

/** The addresses a tile writes out, for the board's setting. */
export function shownAddresses(svc: { url: string; direct?: string }, display: AddressDisplay = 'none'): string[] {
  if (display === 'none') return [];
  if (display === 'name') return [svc.url];
  // A service whose only address is an IP has that as its direct one.
  if (display === 'direct') return svc.direct ? [svc.direct] : isIp(svc.url) ? [svc.url] : [];
  return svc.direct ? [svc.url, svc.direct] : [svc.url];
}
