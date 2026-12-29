import { dozzleView } from './dozzle';
import { hdhomerunView } from './hdhomerun';
import { homebridgeView } from './homebridge';
import { jellyfinView } from './jellyfin';
import { piholeView } from './pihole';
import { portainerView } from './portainer';
import { ratgdoView } from './ratgdo';
import { truenasView } from './truenas';
import { unifiView } from './unifi';
import { uptimeKumaView } from './uptime-kuma';
import type { LiveView } from './types';

export type { LiveView, LiveViewProps, Machine } from './types';

// The drawing half of each integration module, keyed by the module's id (the server
// half is listed in src/server/integrations/index.ts). How to add one:
// docs/integrations.md. A service whose module has no view here, or whose data has not
// arrived, is drawn as its plain 1×1 self.
export const liveViews: Record<string, LiveView<unknown>> = {
  dozzle: dozzleView,
  hdhomerun: hdhomerunView,
  homebridge: homebridgeView,
  jellyfin: jellyfinView,
  pihole: piholeView,
  portainer: portainerView,
  ratgdo: ratgdoView,
  truenas: truenasView,
  unifi: unifiView,
  'uptime-kuma': uptimeKumaView,
};
