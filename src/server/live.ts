import { EventEmitter } from 'node:events';
import { fetch as undiciFetch } from 'undici';
import type { Board, LiveData } from '../shared/types.js';
import type { IntegrationContext, IntegrationModule } from './integrations/types.js';
import { insecureAgent } from './status.js';

export const moduleFetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
  undiciFetch(input as never, { ...(init as object), dispatcher: insecureAgent } as never)) as unknown as typeof fetch;

export function contextFor(address: string, fields: Record<string, string>): IntegrationContext {
  return { address, fields, fetch: moduleFetch };
}

/**
 * Runs each connected service's module on its own interval and keeps the latest
 * result for its tile. A failure is kept too, in words, and never touches the dot.
 */
export class LiveRunner extends EventEmitter {
  readonly data = new Map<string, LiveData>();
  private timers = new Map<string, { key: string; timer: NodeJS.Timeout }>();

  constructor(private modules: IntegrationModule[]) {
    super();
  }

  /** Start, restart or stop each service's fetch to match the board. */
  sync(board: Board) {
    const wanted = new Map<string, { mod: IntegrationModule; key: string; url: string; fields: Record<string, string> }>();
    for (const s of board.sections.flatMap((x) => x.services)) {
      const mod = s.integration && this.modules.find((m) => m.id === s.integration!.type);
      if (!mod || !s.integration) continue;
      // A shut-down service is never requested, live data included.
      if (s.kind === 'shut-down') continue;
      const missing = mod.fields.some((f) => f.required && !s.integration!.fields[f.id]);
      if (missing) continue;
      wanted.set(s.id, { mod, url: s.url, fields: s.integration.fields, key: JSON.stringify([mod.id, s.url, s.integration.fields]) });
    }
    for (const [id, t] of this.timers) {
      if (wanted.get(id)?.key !== t.key) {
        clearInterval(t.timer);
        this.timers.delete(id);
        if (this.data.delete(id)) this.emit('change');
      }
    }
    for (const [id, w] of wanted) {
      if (this.timers.has(id)) continue;
      const run = async () => {
        let result: LiveData;
        try {
          result = { ok: true, data: await w.mod.fetch.run(contextFor(w.url, w.fields)), at: new Date().toISOString() };
        } catch (e) {
          result = { ok: false, error: `can't read ${w.mod.name}: ${(e as Error).message}`, at: new Date().toISOString() };
        }
        if (this.timers.get(id)?.key !== w.key) return;
        this.data.set(id, result);
        this.emit('change');
      };
      this.timers.set(id, { key: w.key, timer: setInterval(run, Math.max(5, w.mod.fetch.intervalSeconds) * 1000) });
      void run();
    }
  }

  stop() {
    for (const t of this.timers.values()) clearInterval(t.timer);
    this.timers.clear();
  }

  snapshot(): Record<string, LiveData> {
    return Object.fromEntries(this.data);
  }
}
