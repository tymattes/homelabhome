import { EventEmitter } from 'node:events';
import { connect } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { Agent, request } from 'undici';
import { isPort } from '../shared/reach.js';
import type { CheckResult } from '../shared/types.js';

/** Accepts self-signed certificates: plenty of homelab apps serve one. */
export const insecureAgent = new Agent({ connect: { rejectUnauthorized: false } });

/** Whether a port accepts a connection. Nothing is sent: what listens there may speak anything. */
function checkPort(address: string, timeoutMs: number): Promise<CheckResult> {
  return new Promise((resolve) => {
    const { hostname, port } = new URL(address);
    const socket = connect({ host: hostname.replace(/^\[|\]$/g, ''), port: Number(port) });
    const done = (result: CheckResult) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => done('down'), timeoutMs);
    socket.once('connect', () => done('up')).once('error', () => done('down'));
  });
}

/**
 * One request to the address, or for a port, `tcp://host:port`, one connection. Any HTTP reply counts as up, 401 and 500 included, and
 * redirects are not followed (a redirect is a reply). A timeout, a refused connection
 * or an unknown host is "no reply". A 502, 503 or 504 is told apart, as it is what a proxy
 * answers for an app it can't reach; shared/reach.ts says when that matters.
 */
export async function checkAddress(url: string, timeoutMs = 10_000): Promise<CheckResult> {
  if (isPort(url)) return checkPort(url, timeoutMs);
  try {
    const res = await request(url, {
      method: 'GET',
      dispatcher: insecureAgent,
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'HomeLabHome', accept: '*/*' },
      headersTimeout: timeoutMs,
    });
    res.body.destroy();
    return [502, 503, 504].includes(res.statusCode) ? 'gateway' : 'up';
  } catch {
    return 'down';
  }
}

/**
 * Checks every address it is given once a minute. Emits 'change' when any result
 * changes. An address with no result yet is "checking" to the page. One that stops answering
 * is asked again a few seconds later, and only then is down: a blip is not an outage.
 */
export class StatusMonitor extends EventEmitter {
  readonly results = new Map<string, CheckResult>();
  private urls = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private inFlight = new Set<string>();

  constructor(
    private intervalMs = 60_000,
    private check: (url: string) => Promise<CheckResult> = checkAddress,
    private recheckMs = 5_000,
  ) {
    super();
  }

  /** The addresses to check. New ones are checked straight away; dropped ones are forgotten. */
  setUrls(urls: Iterable<string>) {
    const next = new Set(urls);
    let changed = false;
    for (const u of this.results.keys()) {
      if (!next.has(u)) {
        this.results.delete(u);
        changed = true;
      }
    }
    const added = [...next].filter((u) => !this.urls.has(u));
    this.urls = next;
    if (changed) this.emit('change');
    if (this.timer) added.forEach((u) => void this.checkOne(u));
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.checkAll(), this.intervalMs);
    void this.checkAll();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async checkAll() {
    await Promise.all([...this.urls].map((u) => this.checkOne(u)));
  }

  private async checkOne(url: string) {
    if (this.inFlight.has(url)) return;
    this.inFlight.add(url);
    try {
      let result = await this.check(url);
      if (result === 'down' && this.results.get(url) !== 'down') {
        await sleep(this.recheckMs, undefined, { ref: false });
        if (!this.urls.has(url)) return;
        result = await this.check(url);
      }
      if (!this.urls.has(url)) return;
      if (this.results.get(url) !== result) {
        this.results.set(url, result);
        this.emit('change');
      }
    } finally {
      this.inFlight.delete(url);
    }
  }

  snapshot(): Record<string, CheckResult> {
    return Object.fromEntries(this.results);
  }
}
