import type { IntegrationDefinition } from '../shared/integration';
import type { ServiceView } from '../shared/types';
import { liveViews } from './integrations';
import type { Span } from './layout';

/**
 * The room a service's tile takes. A connected service keeps its live tile's room whether
 * or not its data is here, so the cards don't move when a fetch fails or edit mode opens.
 */
export function spanOf(svc: ServiceView, integrations: IntegrationDefinition[]): Span {
  const type = svc.integration?.type;
  if (!type || !liveViews[type] || svc.kind === 'shut-down') return { cols: 1, rows: 1 };
  return { cols: 2, rows: integrations.find((m) => m.id === type)?.tile.size === 'large' ? 2 : 1 };
}
