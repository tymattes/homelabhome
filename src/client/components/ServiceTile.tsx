import type { IntegrationDefinition } from '../../shared/integration';
import { reachOf, shownAddresses } from '../../shared/reach';
import type { AppState, ServiceView } from '../../shared/types';
import { AGENT, agentStatus, machinesOf } from '../agents';
import { spanOf } from '../span';
import { NO_PAGE, Tile, type TileProps } from './Tile';

interface Props extends Pick<TileProps, 'editing' | 'mark' | 'dragging' | 'onEdit' | 'onDragStart' | 'onDragEnd' | 'onDragOver'> {
  svc: ServiceView;
  state: AppState;
  integrations: IntegrationDefinition[];
  narrow: boolean;
  /** Tiles across the grid it is in. */
  columns: number;
}

/** A service's tile as either view draws it: its status, live data and addresses from the state. */
export function ServiceTile({ svc, state, integrations, narrow, columns, ...edit }: Props) {
  const integ = svc.integration?.type;
  const reach = reachOf(svc, state.status);
  const noPage = svc.page === false;
  const url = noPage ? undefined : reach.href;
  // An agent has no page or address of its own: its tile opens the service, and is always plain.
  if (svc.agent) {
    const { agent } = svc;
    const of = state.board.sections.flatMap((s) => s.services).find((s) => s.id === agent.of);
    const status = agentStatus(agent, machinesOf(of, state.live[agent.of]), state.board.hosts ?? []);
    return <Tile name={svc.name} note={agent.as ?? AGENT} url={url} logo={svc.resolvedLogo} status={status} {...edit} />;
  }
  // A tile dragged into a card one tile across is drawn that wide until it is dropped.
  const span = spanOf(svc, integrations);
  return (
    <Tile
      serviceId={svc.id}
      name={svc.name}
      note={noPage ? NO_PAGE : undefined}
      url={url}
      logo={svc.resolvedLogo}
      status={reach.status}
      // Which address answers is about what a click opens.
      viaDirect={reach.viaDirect && !noPage}
      // A phone's tiles are too small to write an address on, and one with no page has none to open.
      addresses={narrow || noPage ? undefined : shownAddresses(svc, state.board.addresses)}
      integration={integ}
      live={state.live[svc.id]}
      liveSize={integrations.find((m) => m.id === integ)?.tile.size}
      span={{ ...span, cols: Math.min(span.cols, columns) }}
      {...edit}
    />
  );
}
