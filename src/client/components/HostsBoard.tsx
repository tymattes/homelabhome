import { useMemo, type CSSProperties } from 'react';
import { groupByHost, OFF_NETWORK, type HostGroup } from '../../shared/hosts';
import type { IntegrationDefinition } from '../../shared/integration';
import type { AppState, Host, ServiceView } from '../../shared/types';
import { fitHosts, HOST_HEADER, SUB_LINE, type HostSize, type PlacedHost } from '../hostLayout';
import { CARD_GAP, NARROW_COLUMNS, narrowTile, TILE, TILE_GAP } from '../layout';
import { spanOf } from '../span';
import { fitText } from '../fitText';
import { tileStyle, useBoardRoom } from '../useBoardRoom';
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

/** What the line under a card's name says, in parts: a host's address and its detail. */
const subOf = (g: Group): string[] =>
  g.host ? [g.host.address, g.host.detail].filter((s): s is string => !!s) : [g.name === OFF_NETWORK ? 'External services' : 'No host has their address'];

/** The board by machine (HostsBoard, HostsMobile): the same tiles, grouped by the host they run on. */
export function HostsBoard({ state, editing, integrations, onEdit, onEditHost }: Props) {
  const { ref, width, height, boardWidth } = useBoardRoom();
  const narrow = useNarrow();
  const { board } = state;

  const groups = useMemo(() => groupByHost(board.hosts ?? [], board.sections.flatMap((s) => s.services)), [board]);
  const sectionOf = useMemo(() => new Map(board.sections.flatMap((s) => s.services.map((v) => [v.id, s.name] as const))), [board]);
  const { lanes, tile } = useMemo(() => {
    if (narrow) return { lanes: [], tile: TILE };
    const size = (g: Group): HostSize => ({ sub: subOf(g).map((s) => s.length), tiles: g.services.map((s) => spanOf(s, integrations)), boxes: g.boxes.map(size) });
    return fitHosts(groups.map(size), width, height);
  }, [groups, integrations, narrow, width, height]);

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
            : { gridTemplateColumns: `repeat(${columns}, minmax(${tile}px, 1fr))` }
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
  const render = (g: Group, depth: number, p?: PlacedHost, lines = 1) => {
    const sub = p && p.lines > 1 ? subOf(g) : [subOf(g).join(' · ')].filter(Boolean);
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
          <div className="host-head" style={p && { height: HOST_HEADER + (lines - 1) * SUB_LINE }}>
            <HostIcon size={17} />
            <div className="host-title">
              <h2>{g.name}</h2>
              {sub.map((s) => (
                <span className="mono" key={s} title={s} style={fitText(s)}>
                  {s}
                </span>
              ))}
            </div>
            {pen(g.host)}
          </div>
        )}
        {p?.beside ? (
          <div className="host-split">
            <div style={{ width: p.columns * tile + (p.columns - 1) * TILE_GAP }}>{tiles(g, p.columns)}</div>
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
    <div className={`board hosts${narrow ? ' narrow' : ''}${tile < TILE ? ' compact' : ''}`} ref={ref} style={narrow ? undefined : { gap: CARD_GAP, ...tileStyle(tile) }}>
      {narrow ? (
        <div className="lane">{groups.map((g) => render(g, 0))}</div>
      ) : (
        lanes.map((lane, li) => (
          <div className="lane" key={li} style={{ width: lane.width }}>
            {lane.rows.map((row, ri) => (
              <div className="host-row" key={ri}>
                {row.map((p) => render(groups[p.index], 0, p, Math.max(...row.map((r) => r.lines))))}
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
}
