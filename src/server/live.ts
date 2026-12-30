import { EventEmitter } from 'node:events';
import { fetch as undiciFetch } from 'undici';
import { liveAddress } from '../shared/reach.js';
import type { Board, LiveData } from '../shared/types.js';
import { defaultApiBase, requestBytes, requestJson, secureBase } from './integrations/http.js';
import { openSocket } from './integrations/socket.js';
import type { IntegrationContext, IntegrationModule } from './integrations/types.js';
import { insecureAgent } from './status.js';

export const moduleFetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
  undiciFetch(input as never, { ...(init as object), dispatcher: insecureAgent } as never)) as unknown as typeof fetch;

/** What `every` keeps for one service between runs. */
export type RunCache = Map<string, { at: number; value: unknown }>;

/**
 * Everything a module's fetch, test or image is handed. `cache` is the service's own,
 * kept across runs by the LiveRunner; a test connection gets a fresh one.
 */
export function contextFor(
  address: string,
  fields: Record<string, string>,
  mod?: Pick<IntegrationModule<unknown>, 'apiBase' | 'secure'>,
  cache: RunCache = new Map(),
): IntegrationContext {
  const base = () => {
    const at = (mod?.apiBase ?? defaultApiBase)(address);
    return mod?.secure ? secureBase(at) : at;
  };
  return {
    address,
    fields,
    fetch: moduleFetch,
    json: async (path, options) => requestJson(moduleFetch, base(), path, options),
    bytes: async (path, options) => requestBytes(moduleFetch, base(), path, options),
    socket: async (path, timeoutMs) => openSocket(base(), path, timeoutMs),
    async every(key, seconds, fn) {
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < seconds * 1000) return hit.value as never;
      const value = await fn();
      cache.set(key, { at: Date.now(), value });
      return value;
    },
    forget(key) {
      const value = cache.get(key)?.value;
      cache.delete(key);
      return value as never;
    },
  };
}

interface Running {
  key: string;
  timer: NodeJS.Timeout;
  /** The run going on now, if one is. */
  run?: Promise<void>;
  close(): Promise<void>;
}

/**
 * Runs each connected service's module on its own interval and keeps the latest
 * result for its tile. A failure is kept too, in words, and never touches the dot.
 */
export class LiveRunner extends EventEmitter {
  readonly data = new Map<string, LiveData>();
  private timers = new Map<string, Running>();
  /** Services whose module is handing back what it kept open. */
  private closing = new Set<Promise<void>>();

  constructor(private modules: IntegrationModule<unknown>[]) {
    super();
  }

  /** Start, restart or stop each service's fetch to match the board. */
  sync(board: Board) {
    const wanted = new Map<string, { mod: IntegrationModule<unknown>; key: string; url: string; fields: Record<string, string> }>();
    for (const s of board.sections.flatMap((x) => x.services)) {
      const mod = s.integration && this.modules.find((m) => m.id === s.integration!.type);
      if (!mod || !s.integration) continue;
      // A shut-down service is never requested, live data included.
      if (s.kind === 'shut-down') continue;
      const missing = mod.fields.some((f) => f.required && !s.integration!.fields[f.id]);
      if (missing || !liveAddress(s)) continue;
      wanted.set(s.id, { mod, url: liveAddress(s), fields: s.integration.fields, key: JSON.stringify([mod.id, liveAddress(s), s.integration.fields]) });
    }
    for (const [id, t] of this.timers) {
      if (wanted.get(id)?.key !== t.key) {
        this.timers.delete(id);
        this.end(t);
        if (this.data.delete(id)) this.emit('change');
      }
    }
    for (const [id, w] of wanted) {
      if (this.timers.has(id)) continue;
      const ctx = contextFor(w.url, w.fields, w.mod, new Map());
      const fetchOnce = async () => {
        let result: LiveData;
        try {
          result = { ok: true, data: await w.mod.fetch.run(ctx), at: new Date().toISOString() };
        } catch (e) {
          result = { ok: false, error: `can't read ${w.mod.name}: ${(e as Error).message}`, at: new Date().toISOString() };
        }
        if (this.timers.get(id) !== entry) return;
        this.data.set(id, result);
        this.emit('change');
      };
      // One run at a time: a slow app is not asked again on top of itself.
      const run = () => {
        entry.run ??= fetchOnce().finally(() => (entry.run = undefined));
      };
      const entry: Running = {
        key: w.key,
        timer: setInterval(run, Math.max(5, w.mod.fetch.intervalSeconds) * 1000),
        close: async () => w.mod.close?.(ctx),
      };
      this.timers.set(id, entry);
      run();
    }
  }

  /** Stops a service's runs, then lets its module hand back what they kept, once the last has finished. */
  private end(t: Running) {
    clearInterval(t.timer);
    const done: Promise<void> = Promise.resolve(t.run)
      .then(t.close)
      .catch(() => {})
      .finally(() => this.closing.delete(done));
    this.closing.add(done);
  }

  /** Stops everything. Resolves when every module has handed back what it kept open. */
  async stop() {
    for (const t of this.timers.values()) this.end(t);
    this.timers.clear();
    await Promise.all(this.closing);
  }

  snapshot(): Record<string, LiveData> {
    return Object.fromEntries(this.data);
  }
}
