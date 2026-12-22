// What the Portainer module hands its tile: shared by the server half
// (src/server/integrations/portainer.ts) and the drawing half (src/client/integrations/portainer.tsx).

export interface PortainerContainer {
  /** Without its stack's name in front, when Docker put it there ("media-sonarr-1" is "sonarr"). */
  name: string;
  /** Empty for a container that belongs to none. */
  stack: string;
  /** `restarting` and `unhealthy` always come with a problem. `created` was never started. */
  state: 'running' | 'unhealthy' | 'restarting' | 'exited' | 'stopped' | 'paused' | 'created' | 'dead';
  /** Seconds since it last started or stopped, as roughly as Docker tells it; null when it doesn't. */
  age: number | null;
  /** Whether it was made then too, rather than started again. An updated app is a new container. */
  made: boolean;
  /** Why it wants a look. Not there when it doesn't. */
  problem?: { reason: string; tone: 'warn' | 'bad' };
}

export interface PortainerEnvironment {
  name: string;
  /** False when Portainer couldn't get an answer from it; its containers are then unknown. */
  reachable: boolean;
  containers: PortainerContainer[];
  /** How many more it has that the token's user isn't allowed to see. */
  hidden: number;
}

export interface PortainerData {
  /** "2.37.0" */
  version: string;
  environments: PortainerEnvironment[];
}
