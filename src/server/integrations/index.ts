import { dozzle } from './dozzle.js';
import { hdhomerun } from './hdhomerun.js';
import { homebridge } from './homebridge.js';
import { jellyfin } from './jellyfin.js';
import { pihole } from './pihole.js';
import { portainer } from './portainer.js';
import { ratgdo } from './ratgdo.js';
import { truenas } from './truenas.js';
import { unifi } from './unifi.js';
import { uptimeKuma } from './uptime-kuma.js';
import type { IntegrationModule } from './types.js';

// Every integration HomeLabHome knows. How to add one: docs/integrations.md.
//
// In short: a data type in src/shared/integrations/<id>.ts, a module in
// src/server/integrations/<id>.ts (listed here), a view in
// src/client/integrations/<id>.tsx (listed in src/client/integrations/index.ts under the
// same id), and a test against a fake of the service. The form offers it where
// `detect` recognises the app, and the board draws its tile once it has data.
export const modules: IntegrationModule<unknown>[] = [dozzle, hdhomerun, homebridge, jellyfin, pihole, portainer, ratgdo, truenas, unifi, uptimeKuma];
