// What the ratgdo module hands its tile: shared by the server half
// (src/server/integrations/ratgdo.ts) and the drawing half (src/client/integrations/ratgdo.tsx).

/** `stopped` is part way. `unknown` is until the opener has told it, as just after a restart. */
export type DoorState = 'open' | 'closed' | 'opening' | 'closing' | 'stopped' | 'unknown';

export interface RatgdoData {
  door: DoorState;
  /** Seconds since the door got to this state. Null when it hasn't moved since ratgdo restarted, which forgets when. */
  since: number | null;
  /** Seconds since it was last fully open, and last fully closed. Null as above. */
  lastOpen: number | null;
  lastClosed: number | null;
  /** Something is in the way of the sensor. */
  obstructed: boolean;
  light: boolean;
  /** Whether remote controls work the door. Null when the opener hasn't said. */
  remotes: boolean | null;
}
