import { EventEmitter } from 'node:events';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { Board } from '../shared/types.js';
import { IntegrationError, type HomePage, type IntegrationModule } from './integrations/types.js';
import { liveAddress } from '../shared/reach.js';
import { contextFor, moduleFetch } from './live.js';

const PAGE_TIMEOUT_MS = 5000;
/** More of a page than any title or app name needs, and a stop for an address that streams. */
const PAGE_LIMIT = 256 * 1024;

/** An app's home page, or null when there was no reply (or only a proxy's, for an app it can't reach). */
export async function readHomePage(address: string): Promise<HomePage | null> {
  try {
    const res = await moduleFetch(address.split('#')[0], { headers: { accept: 'text/html,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
    if (res.status >= 500) {
      await res.body?.cancel();
      return null;
    }
    let html = '';
    const decoder = new TextDecoder();
    const reader = res.body?.getReader();
    while (reader && html.length < PAGE_LIMIT) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
    }
    await reader?.cancel();
    return { html, title: /<title[^>]*>([^<]*)/i.exec(html)?.[1].trim() ?? '' };
  } catch {
    return null;
  }
}

/** What an address was found to be. `asked` are the integrations there were then: a "none of them" is asked again when one is added. */
interface Known {
  app: string | null;
  asked: string[];
}

/**
 * Finds which integration's app answers at an address, by asking the app and never by the
 * service's name. The home page is read once and narrows the list, then the likely ones
 * ask their own question (a module's `detect`). No key is ever sent.
 *
 * The answer is kept, in a file on the volume, so an outage doesn't lose it: only another
 * app identifying itself at the address replaces it. An address that hasn't answered is
 * asked again every minute until it does.
 */
export class AppDetector extends EventEmitter {
  private known = new Map<string, Known>();
  private onBoard = new Set<string>();
  private wanted = new Set<string>();
  private inFlight = new Map<string, Promise<boolean>>();
  private timer: NodeJS.Timeout | null = null;
  private written = '';

  constructor(
    private modules: IntegrationModule<unknown>[],
    private file?: string,
    private intervalMs = 60_000,
  ) {
    super();
    if (!file) return;
    try {
      for (const [address, k] of Object.entries(JSON.parse(readFileSync(file, 'utf8')) as Record<string, Known>)) {
        if ((typeof k?.app === 'string' || k?.app === null) && Array.isArray(k.asked)) this.known.set(address, { app: k.app, asked: k.asked });
      }
    } catch {
      /* none yet, or unreadable: everything is asked again */
    }
  }

  /** The integration known to be at an address, if any. */
  appAt(address: string): string | undefined {
    const app = this.known.get(address)?.app;
    return app && this.modules.some((m) => m.id === app) ? app : undefined;
  }

  /** Ask an address now. Resolves to whether it gave a clear answer; `appAt` has the result. */
  look(address: string): Promise<boolean> {
    const running = this.inFlight.get(address);
    if (running) return running;
    const run = this.ask(address)
      .then((app) => {
        if (app === undefined) return false;
        // "None of them" doesn't unseat an app that identified itself before: a login page may now be in front.
        const was = this.appAt(address);
        this.known.set(address, { app: app ?? was ?? null, asked: this.modules.map((m) => m.id) });
        this.save();
        if (this.appAt(address) !== was) this.emit('change');
        return true;
      })
      .finally(() => this.inFlight.delete(address));
    this.inFlight.set(address, run);
    return run;
  }

  /** An integration's id, null for an app that is none of them, undefined for no clear answer. */
  private async ask(address: string): Promise<string | null | undefined> {
    const page = await readHomePage(address);
    if (!page) return undefined;
    const answers = await Promise.all(
      this.modules.map(async ({ detect, ...m }) => {
        try {
          if (!detect.page && !detect.ask) return false;
          if (detect.page && !detect.page(page)) return false;
          return detect.ask ? await detect.ask(contextFor(address, {}, { apiBase: m.apiBase })) : true;
        } catch (e) {
          return e instanceof IntegrationError && e.temporary ? undefined : false;
        }
      }),
    );
    const at = answers.indexOf(true);
    if (at >= 0) return this.modules[at].id;
    return answers.includes(undefined) ? undefined : null;
  }

  /** Follow the board. Only tracked services are asked: the others are never requested by themselves. */
  sync(board: Board) {
    const services = board.sections.flatMap((s) => s.services);
    this.onBoard = new Set(services.map(liveAddress).filter(Boolean));
    this.wanted = new Set(services.filter((s) => s.kind === 'tracked').map(liveAddress).filter(Boolean));
    for (const a of this.known.keys()) if (!this.onBoard.has(a)) this.known.delete(a);
    this.save();
    if (this.timer) this.round();
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.round(), this.intervalMs);
    this.round();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Ask every address that has not given a clear answer yet. */
  private round() {
    for (const a of this.wanted) {
      const k = this.known.get(a);
      const settled = k && (this.appAt(a) || this.modules.every((m) => k.asked.includes(m.id)));
      if (!settled) void this.look(a);
    }
  }

  /** Only the board's addresses are kept, not every one typed into the form. */
  private save() {
    if (!this.file) return;
    const text = JSON.stringify(Object.fromEntries([...this.known].filter(([a]) => this.onBoard.has(a))), null, 2);
    if (text === this.written) return;
    try {
      writeFileSync(`${this.file}.tmp`, text);
      renameSync(`${this.file}.tmp`, this.file);
      this.written = text;
    } catch (e) {
      console.error(`Can't save ${this.file}: ${(e as Error).message}`);
    }
  }
}
