// What the Jellyfin module hands its tile: shared by the server half
// (src/server/integrations/jellyfin.ts) and the drawing half (src/client/integrations/jellyfin.tsx).

export interface JellyfinStream {
  id: string;
  /** "Northern Lights", or the movie's name. */
  title: string;
  /** "S2 E4 · The Long Night" for an episode; absent for a movie. */
  episode?: string;
  user: string;
  device: string;
  /** 0–1. */
  progress: number;
  /** Seconds left, or null when the length is unknown. */
  remaining: number | null;
  paused: boolean;
  /** Null when it plays directly. */
  transcode: null | {
    /** In words: "audio codec not supported". */
    reasons: string[];
    /** True for a GPU or other hardware encoder, false for the CPU, null when Jellyfin doesn't say. */
    hardware: boolean | null;
  };
  /** An image ref for the tile's poster (see the module's `image`). */
  poster?: string;
}

export interface JellyfinItem {
  id: string;
  title: string;
  /** ISO date it was last played, finished or not. */
  played: string;
  /** Who played it, when the server has more than one person. */
  user?: string;
  poster?: string;
}

export interface JellyfinData {
  version: string;
  /** Transcodes first, then by most progress. */
  streams: JellyfinStream[];
  /** A library scan running now, or null. */
  scan: null | { percent: number };
  counts: null | { movies: number; series: number; episodes: number };
  /** Played last first, by anyone, one per show. */
  played: JellyfinItem[];
}
