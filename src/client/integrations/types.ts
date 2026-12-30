import type { ComponentType } from 'react';

/** What an integration's views are handed. */
export interface LiveViewProps<Data> {
  /** What the module's fetch returned. */
  data: Data;
  serviceId: string;
  name: string;
  url?: string;
  /** The page's address for an image ref the module put in its data (served by the module's `image`). */
  image(ref: string): string;
  /**
   * Opens the panel (`Expanded`), for a Body with its own way in: an ExpandButton, never bare
   * content, since the rest of the tile opens the app. Not there inside the panel.
   */
  expand?(): void;
}

/**
 * The drawing half of an integration. The shared shell (components/LiveTile.tsx) draws
 * the frame every enriched tile has: the whole tile opening the app, its logo and
 * name, the dot, the header, the expand button and the panel. A view only fills in:
 *
 * - `summary`: the header's few words ("2 playing", "nothing playing").
 * - `warn`: whether those words are worth a look ("blocking off"), which turns them orange.
 * - `Body`: what fits in the tile. At 2×1 that is about 90 px of height under the header.
 *   Show the exceptions and count the rest.
 * - `more` and `Expanded`: what the tile left out. When `more` gives a label ("+3 more"),
 *   the header shows it as a button that opens `Expanded` in a panel over the board.
 *   Give no label when nothing is left out, and the button stays away. A Body can also
 *   open the panel from its own content, with an ExpandButton that calls `expand`.
 */
export interface LiveView<Data> {
  summary(data: Data): string;
  /** True when the summary itself is worth a look: it is then orange. */
  warn?(data: Data): boolean;
  Body: ComponentType<LiveViewProps<Data>>;
  more?(data: Data): string | null;
  Expanded?: ComponentType<LiveViewProps<Data>>;
  /**
   * For an app with agents on other machines: each machine as the app names it, and whether it
   * answers the app. It is where the tile for "Also runs on" gets its status (agents.ts).
   */
  machines?(data: Data): Machine[];
}

export interface Machine {
  name: string;
  up: boolean;
}

/** For a view file: keeps its data type, and lets it sit in the one `liveViews` list. */
export function defineView<Data>(v: LiveView<Data>): LiveView<unknown> {
  return v as unknown as LiveView<unknown>;
}
