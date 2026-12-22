import type { IntegrationDefinition } from '../../shared/integration';
import { reachOf, shownAddresses } from '../../shared/reach';
import type { AppState, ServiceView } from '../../shared/types';
import { Tile, type TileProps } from './Tile';

interface Props extends Pick<TileProps, 'editing' | 'movable' | 'dragging' | 'onEdit' | 'onDragStart' | 'onDragEnd' | 'onDragOver'> {
  svc: ServiceView;
  state: AppState;
  integrations: IntegrationDefinition[];
  narrow: boolean;
}

/** A service's tile as either view draws it: its status, live data and addresses from the state. */
export function ServiceTile({ svc, state, integrations, narrow, ...edit }: Props) {
  const integ = svc.integration?.type;
  const reach = reachOf(svc, state.status);
  return (
    <Tile
      serviceId={svc.id}
      name={svc.name}
      url={reach.href}
      logo={svc.resolvedLogo}
      status={reach.status}
      viaDirect={reach.viaDirect}
      // A phone's tiles are too small to write an address on.
      addresses={narrow ? undefined : shownAddresses(svc, state.board.addresses)}
      integration={integ}
      live={state.live[svc.id]}
      liveSize={integrations.find((m) => m.id === integ)?.tile.size}
      {...edit}
    />
  );
}
