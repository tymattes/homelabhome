// What the Dozzle module hands its tile: shared by the server half
// (src/server/integrations/dozzle.ts) and the drawing half (src/client/integrations/dozzle.tsx).

/** How far back it counts, a bar an hour. The last bar is the hour going on now. */
export const HOURS = 24;

export interface DozzleContainer {
  name: string;
  /** The machine it runs on, as Dozzle names it. */
  host: string;
  /** Error lines in the last 24 hours, as Dozzle tells them. */
  errors: number;
  /** Every line in the last 24 hours. */
  lines: number;
  /** True when its log was too long to count to the start, so both numbers are at least this. */
  partial: boolean;
  /** What its bars draw, an hour each, the oldest first: its errors, or its lines when nothing has errors. Empty when no bars are drawn. */
  hours: number[];
}

export interface DozzleData {
  version: string;
  machines: { name: string; up: boolean }[];
  /** The most errors first, then the most lines. */
  containers: DozzleContainer[];
  /** Containers whose log couldn't be counted. */
  unread: number;
}
