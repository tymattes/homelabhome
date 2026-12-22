// What the TrueNAS module hands its tile: shared by the server half
// (src/server/integrations/truenas.ts) and the drawing half (src/client/integrations/truenas.tsx).

/** `warn` is worth a look, `bad` is broken. */
export type Tone = 'warn' | 'bad';

export interface TruenasPool {
  name: string;
  /** Bytes, as files see them: what redundancy takes is already off. Null when TrueNAS doesn't say. */
  free: number | null;
  size: number | null;
  /** Why it wants a look: "degraded", because "sdd faulted, 14 read errors". Not there when it doesn't. */
  problem?: { reason: string; detail: string; tone: Tone };
  /** Its disks that aren't well, in words: "sdd faulted, 14 read errors". */
  disks: string[];
  /** The scrub or resilver going on now, or the last one. Null when there never was one. */
  scan: { kind: 'scrub' | 'resilver'; state: 'running' | 'finished' | 'cancelled'; percent: number; secondsLeft: number | null; errors: number; endedAt: number | null } | null;
}

export interface TruenasAlert {
  /** TrueNAS's own words, without its markup. */
  text: string;
  /** TrueNAS's own level, in lower case: "info", "warning", "critical". */
  level: string;
  /** Not there for what is only a notice. */
  tone?: Tone;
  /** Milliseconds since 1970. */
  at: number | null;
  /** The pool whose own problem says the same. */
  pool?: string;
}

export interface TruenasData {
  /** "25.10.4", or empty when unknown. */
  version: string;
  /** When it started, in milliseconds since 1970. */
  upSince: number | null;
  pools: TruenasPool[];
  /** Those nobody has dismissed. */
  alerts: TruenasAlert[];
}
