// What the Homebridge module hands its tile: shared by the server half
// (src/server/integrations/homebridge.ts) and the drawing half (src/client/integrations/homebridge.tsx).

/** `starting` passes by itself. `stopped` is a child bridge someone stopped on purpose. */
export type BridgeState = 'up' | 'starting' | 'down' | 'stopped';

export interface HomebridgeBridge {
  name: string;
  /** The plugin a child bridge runs. Null for the main bridge, which is Homebridge itself. */
  plugin: string | null;
  state: BridgeState;
}

export interface HomebridgeUpdate {
  /** "Homebridge", "Homebridge UI", "Node.js" or a plugin's name. */
  name: string;
  installed: string;
  latest: string;
}

export interface HomebridgeData {
  version: string;
  ui: string;
  node: string;
  /** Installed plugins, the UI not counted. Null when the list couldn't be read. */
  plugins: number | null;
  /** The main bridge first, then each child bridge. */
  bridges: HomebridgeBridge[];
  updates: HomebridgeUpdate[];
}
