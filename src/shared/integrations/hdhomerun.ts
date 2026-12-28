// What the HDHomeRun module hands its tile: shared by the server half
// (src/server/integrations/hdhomerun.ts) and the drawing half (src/client/integrations/hdhomerun.tsx).

/** Never who is watching: HDHomeRun only knows an address, and that stays on the server. */
export interface HdhrTuner {
  /** As HDHomeRun numbers them, from 0. */
  n: number;
  /** What it is tuned to, or null when it is free. */
  channel: { number: string; name: string } | null;
  /** Signal quality, 0 to 100. Null when free or not told. */
  quality: number | null;
}

export interface HdhrData {
  /** "HDHomeRun FLEX DUO" */
  model: string;
  firmware: string;
  /** Newer firmware is out for it. */
  update: boolean;
  /** Those in use first. */
  tuners: HdhrTuner[];
  /** How many channels it found. Null when it didn't say. */
  channels: number | null;
}
