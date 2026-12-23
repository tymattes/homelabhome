// What the Uptime Kuma module hands its tile: shared by the server half
// (src/server/integrations/uptime-kuma.ts) and the drawing half (src/client/integrations/uptime-kuma.tsx).

/** Kuma's own four. `pending` is failing, but still being tried again. */
export type MonitorState = 'down' | 'pending' | 'maintenance' | 'up';

/** Never its address: that can hold a secret, as a healthchecks.io one does. */
export interface KumaMonitor {
  name: string;
  /** What kind of check it is, in words: "HTTP", "DNS", "TCP port". */
  type: string;
  state: MonitorState;
  /** The last response time in milliseconds. Null when there is none. */
  ms: number | null;
}

export interface KumaData {
  /** "2.0.2", or empty when unknown. */
  version: string;
  /** Problems first, then by name. Paused ones are missing: Kuma leaves them out of its metrics. */
  monitors: KumaMonitor[];
}
