// What the Pi-hole module hands its tile: shared by the server half
// (src/server/integrations/pihole.ts) and the drawing half (src/client/integrations/pihole.tsx).

export interface PiholeTop {
  /** A domain; for a client its name, or its address when it has none. */
  name: string;
  count: number;
}

export interface PiholeData {
  /** "v6.4", or empty when Pi-hole doesn't say. */
  version: string;
  /** Pi-hole's own word for it. "failed" and "unknown" are its, too. */
  blocking: 'enabled' | 'disabled' | 'failed' | 'unknown';
  /** Seconds until blocking changes back by itself, or null when it stays as it is. */
  timer: number | null;
  /** The last 24 hours, which is what Pi-hole keeps in memory. */
  queries: number;
  blocked: number;
  /** 0–100. */
  percent: number;
  /** Most first. Empty when Pi-hole's privacy level hides them. */
  topBlocked: PiholeTop[];
  topClients: PiholeTop[];
}
