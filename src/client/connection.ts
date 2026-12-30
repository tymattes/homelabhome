// The page's line to the server (/api/events), which it never gives up on. The browser's own
// EventSource does: it stops for good when a proxy answers 502 while HomeLabHome restarts, and
// it can't tell a connection that has gone quiet from one with nothing to say.

import type { AppState } from '../shared/types';

/** How long after losing the server it is tried again. */
export const RETRY_MS = 3_000;
/** The server says something at least every 25 seconds (app.ts), so this is two of those missed. */
export const QUIET_MS = 60_000;

interface Listener {
  /** The whole state: on connecting, and whenever anything changes. */
  onState: (state: AppState) => void;
  /** The server is out of touch, and was last heard from then (null: never). Called again for each failed try. */
  onLost: (lastHeard: number | null) => void;
}

/** Listens until the returned function is called. `open` is replaced in tests. */
export function listen({ onState, onLost }: Listener, open: () => EventSource = () => new EventSource('/api/events')): () => void {
  let source: EventSource;
  let timer: ReturnType<typeof setTimeout>;
  let heard: number | null = null;

  const lost = () => {
    source.close();
    clearTimeout(timer);
    timer = setTimeout(connect, RETRY_MS);
    onLost(heard);
  };
  const waitForWord = () => {
    clearTimeout(timer);
    timer = setTimeout(lost, QUIET_MS);
  };
  const connect = () => {
    source = open();
    source.onerror = lost;
    source.addEventListener('ping', () => {
      heard = Date.now();
      waitForWord();
    });
    source.addEventListener('state', (e) => {
      heard = Date.now();
      waitForWord();
      onState(JSON.parse((e as MessageEvent).data));
    });
    waitForWord();
  };

  connect();
  return () => {
    clearTimeout(timer);
    source.close();
  };
}

/** How long ago, as the bar says it. */
export function ago(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'under a minute ago';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.floor(h / 24)} days ago`;
}
