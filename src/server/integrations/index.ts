import type { IntegrationModule } from './types.js';

// Every integration HomeLabHome knows. v1 ships none.
//
// To add one: write src/server/integrations/<id>.ts exporting an IntegrationModule,
// list it here, and register its tile component under the same id in
// src/client/integrations/index.ts. The form offers it to any service whose name
// matches, and the board draws its tile once it has data.
export const modules: IntegrationModule[] = [];
