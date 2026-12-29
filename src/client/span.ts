import { OFF_NETWORK, type HostGroup } from '../shared/hosts';
import type { IntegrationDefinition } from '../shared/integration';
import type { ServiceView } from '../shared/types';
import type { HostSize } from './hostLayout';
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

/** What the line under a card's name says, in parts: a host's address and its detail. */
export const subOf = (g: HostGroup<unknown>): string[] =>
  g.host ? [g.host.address, g.host.detail].filter((s): s is string => !!s) : [g.name === OFF_NETWORK ? 'External services' : 'No host has their address'];

/** The room a host's card or box takes, for planning the Hosts view. */
export function sizeOf(g: HostGroup<ServiceView>, integrations: IntegrationDefinition[]): HostSize {
  return { sub: subOf(g).map((s) => s.length), tiles: g.services.map((s) => spanOf(s, integrations)), boxes: g.boxes.map((b) => sizeOf(b, integrations)) };
}
