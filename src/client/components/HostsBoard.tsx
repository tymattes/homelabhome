import { useMemo, type CSSProperties } from 'react';
import { groupByHost, hostSub, OFF_NETWORK, type HostGroup } from '../../shared/hosts';
import type { IntegrationDefinition } from '../../shared/integration';
import type { AppState, Host, ServiceView } from '../../shared/types';
import { planHosts, type HostSize, type PlacedHost, type Span } from '../hostLayout';
import { liveViews } from '../integrations';
import { CARD_GAP, NARROW_COLUMNS, narrowTile, TILE, TILE_GAP } from '../layout';
import { useBoardWidth } from '../useBoardWidth';
import { useNarrow } from '../useNarrow';
import { HostIcon, PenIcon } from './icons';
import { ServiceTile } from './ServiceTile';

interface Props {
  state: AppState;
  editing: boolean;
  integrations: IntegrationDefinition[];
  onEdit: (svc: ServiceView, section: string) => void;
  onEditHost: (name: string) => void;
}

type Group = HostGroup<ServiceView>;

/**
 * The room a service's tile takes. A connected service keeps its live tile's room whether
 * or not its data is here, so the cards don't move when a fetch fails or edit mode opens.
 */
function spanOf(svc: ServiceView, integrations: IntegrationDefinition[]): Span {
  const type = svc.integration?.type;
  if (!type || !liveViews[type] || svc.kind === 'shut-down') return { cols: 1, rows: 1 };
  return { cols: 2, rows: integrations.find((m) => m.id === type)?.tile.size === 'large' ? 2 : 1 };
}

/** What the line under a card's name says. */
const subOf = (g: Group) => (g.host ? hostSub(g.host) : g.name === OFF_NETWORK ? 'External services' : 'No host has their address');

/** The board by machine (HostsBoard, HostsMobile): the same tiles, grouped by the host they run on. */
export function HostsBoard({ state, editing, integrations, onEdit, onEditHost }: Props) {
  const { ref, width, boardWidth } = useBoardWidth();
  const narrow = useNarrow();
  const { board } = state;

  const groups = useMemo(() => groupByHost(board.hosts ?? [], board.sections.flatMap((s) => s.services)), [board]);
  const sectionOf = useMemo(() => new Map(board.sections.flatMap((s) => s.services.map((v) => [v.id, s.name] as const))), [board]);
  const lanes = useMemo(() => {
    if (narrow) return [];
    const size = (g: Group): HostSize => ({ tiles: g.services.map((s) => spanOf(s, integrations)), boxes: g.boxes.map(size) });
    return planHosts(groups.map(size), width);
  }, [groups, integrations, narrow, width]);

  const pen = (host: Host | undefined) =>
    editing &&
    host && (
      <button type="button" className="host-pen" aria-label={`Edit host ${host.name}`} title={`Edit host ${host.name}`} onClick={() => onEditHost(host.name)}>
        <PenIcon size={13} color="#BD93F9" />
      </button>
    );

  const tiles = (g: Group, columns: number) =>
    g.services.length > 0 && (
      <div
        className="tiles"
        style={
          narrow
            ? { gridTemplateColumns: `repeat(${NARROW_COLUMNS}, minmax(0, 1fr))`, gridAutoRows: `${narrowTile(boardWidth)}px` }
            : { gridTemplateColumns: `repeat(${columns}, minmax(${TILE}px, 1fr))` }
        }
      >
        {g.services.map((svc) => (
          <ServiceTile
            key={svc.id}
            svc={svc}
            state={state}
            integrations={integrations}
            narrow={narrow}
            editing={editing}
            movable={false}
            onEdit={() => onEdit(svc, sectionOf.get(svc.id)!)}
          />
        ))}
      </div>
    );

  // `p` is where the plan put it; on a phone there is no plan, and everything stacks.
  const render = (g: Group, depth: number, p?: PlacedHost) => {
    const boxes = g.boxes.length > 0 && (
      <div className="host-boxes">
        {p
          ? p.rows.map((row, i) => (
              <div className="host-row" key={i}>
                {row.map((b) => render(g.boxes[b.index], depth + 1, b))}
              </div>
            ))
          : g.boxes.map((b) => render(b, depth + 1))}
      </div>
    );
    const style: CSSProperties | undefined = p && { width: p.width };
    const Tag = depth ? 'div' : 'section';
    return (
      <Tag
        key={g.host ? `host-${g.name}` : g.name}
        className={depth ? `host-box depth-${Math.min(depth, 2)}` : 'section host'}
        role={depth ? 'group' : undefined}
        aria-label={g.name}
        style={style}
      >
        {depth ? (
          <div className="section-head">
            <h3>{g.name}</h3>
            {pen(g.host)}
            <span className="mono count">{g.services.length}</span>
          </div>
        ) : (
          <div className="host-head">
            <HostIcon size={17} />
            <div className="host-title">
              <h2>{g.name}</h2>
              {subOf(g) && <span className="mono">{subOf(g)}</span>}
            </div>
            {pen(g.host)}
          </div>
        )}
        {p?.beside ? (
          <div className="host-split">
            <div style={{ width: p.columns * TILE + (p.columns - 1) * TILE_GAP }}>{tiles(g, p.columns)}</div>
            {boxes}
          </div>
        ) : (
          <>
            {tiles(g, p?.columns ?? NARROW_COLUMNS)}
            {boxes}
          </>
        )}
      </Tag>
    );
  };

  return (
    <div className={`board hosts${narrow ? ' narrow' : ''}`} ref={ref} style={narrow ? undefined : { gap: CARD_GAP }}>
      {narrow ? (
        <div className="lane">{groups.map((g) => render(g, 0))}</div>
      ) : (
        lanes.map((lane, li) => (
          <div className="lane" key={li} style={{ width: lane.width }}>
            {lane.rows.map((row, ri) => (
              <div className="host-row" key={ri}>
                {row.map((p) => render(groups[p.index], 0, p))}
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
}
