// What the UniFi module hands its tile: shared by the server half
// (src/server/integrations/unifi.ts) and the drawing half (src/client/integrations/unifi.tsx).

/** `trouble` is reachable but not well: its connection comes and goes, or it is cut off from the rest. */
export type DeviceGroup = 'offline' | 'trouble' | 'updating' | 'online';

export interface UnifiDevice {
  name: string;
  model: string;
  group: DeviceGroup;
  /** UniFi's own state, in words: "offline", "interrupted", "getting ready". */
  state: string;
  /** How many clients are connected through it. */
  clients: number;
  /** New firmware is waiting. */
  update: boolean;
}

export interface UnifiData {
  /** UniFi Network's, "9.1.120", or empty when unknown. */
  version: string;
  /** Problems first, then by name. */
  devices: UnifiDevice[];
  /** Only counted: who they are stays on the server. */
  clients: { total: number; wireless: number; wired: number; vpn: number };
  /** Null when UniFi doesn't say, or has no gateway to say it. */
  internet: { up: boolean; upSeconds: number | null; ms: number | null } | null;
}
