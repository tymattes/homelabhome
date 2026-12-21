import { jellyfin } from './jellyfin.js';
import type { IntegrationModule } from './types.js';

// Every integration HomeLabHome knows. How to add one: docs/integrations.md.
//
// In short: a data type in src/shared/integrations/<id>.ts, a module in
// src/server/integrations/<id>.ts (listed here), a view in
// src/client/integrations/<id>.tsx (listed in src/client/integrations/index.ts under the
// same id), and a test against a fake of the service. The form offers it to any
// service whose name matches, and the board draws its tile once it has data.
export const modules: IntegrationModule<unknown>[] = [jellyfin];
