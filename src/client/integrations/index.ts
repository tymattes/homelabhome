import { jellyfinView } from './jellyfin';
import type { LiveView } from './types';

export type { LiveView, LiveViewProps } from './types';

// The drawing half of each integration module, keyed by the module's id (the server
// half is listed in src/server/integrations/index.ts). How to add one:
// docs/integrations.md. A service whose module has no view here, or whose data has not
// arrived, is drawn as its plain 1×1 self.
export const liveViews: Record<string, LiveView<unknown>> = {
  jellyfin: jellyfinView,
};
