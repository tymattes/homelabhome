import type { ComponentType } from 'react';

/** What an integration's tile is handed: the data its module's fetch returned. */
export interface LiveTileProps {
  data: unknown;
  name: string;
  url: string;
}

// The drawing half of each integration module, keyed by the module's id. v1 ships none.
// A service whose module has no tile here, or whose data has not arrived, is drawn as
// its plain 1×1 self.
export const liveTiles: Record<string, ComponentType<LiveTileProps>> = {};
