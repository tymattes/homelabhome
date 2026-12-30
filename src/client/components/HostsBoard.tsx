import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type RefObject } from 'react';
import { arrangedCards, dropTile, groupByHost, moveHost, orderMachines, placeName, type HostDrop, type HostGroup, type TileDrop } from '../../shared/hosts';
import type { IntegrationDefinition } from '../../shared/integration';
import type { AppState, BoardView, Host, ServiceView } from '../../shared/types';
import { AGENT } from '../agents';
import { fitHosts, HOST_HEADER, SUB_LINE, type HostSize, type PlacedHost } from '../hostLayout';
import { NARROW_COLUMNS, narrowTile, TILE, TILE_GAP } from '../layout';
import { arrange, type Drop } from '../reorder';
import { sizeOf, subOf } from '../span';
import { fitText } from '../fitText';
import { tileStyle, useBoardRoom, type Room } from '../useBoardRoom';
import { useNarrow } from '../useNarrow';
import { GripIcon, HostIcon, PenIcon } from './icons';
import { LaneGap, marginBeside } from './LaneGap';
import { Marked } from './Marked';
import { ServiceTile } from './ServiceTile';

interface Props {
  state: AppState;
  editing: boolean;
  /** The services a search leaves, by id; null when not searching. The plan is still the whole board's, so they keep their size and place. */
  found: Set<string> | null;
  integrations: IntegrationDefinition[];
  onEdit: (svc: ServiceView, section: string) => void;
  onEditHost: (name: string) => void;
  /** Something was moved: the parts of the board it changed. */
  onMove: (changed: Partial<BoardView>) => void;
  /** Told the room there is for cards, which Optimize layout arranges them for. */
  roomRef: RefObject<Room | null>;
}

type Group = HostGroup<ServiceView>;

/** What is being dragged: a tile by its id, a machine's card, or a box within its parent. */
type Dragged = { tile: string } | { card: string } | { box: string };
/** Where it would land. The board keeps still until the drop. */
type Landing = { tile: TileDrop } | { card: Drop } | { box: HostDrop };

/** The board by machine (HostsBoard, HostsMobile): the same tiles, grouped by the host they run on. */
export function HostsBoard({ state, editing, found, integrations, onEdit, onEditHost, onMove, roomRef }: Props) {
  const { ref, width, height, boardWidth } = useBoardRoom();
  const narrow = useNarrow();
  const { board } = state;
  useEffect(() => {
    roomRef.current = { width, height };
  }, [roomRef, width, height]);

  const { groups, runs } = useMemo(() => arrangedCards(groupByHost(board.hosts ?? [], board.sections.flatMap((s) => s.services)), board.hostColumns), [board]);
  /** Opens a tile's service, which for an agent's tile is the one it is of. */
  const edit = (tileOf: ServiceView) => {
    const id = tileOf.agent?.of ?? tileOf.id;
    for (const s of board.sections) {
      const svc = s.services.find((v) => v.id === id);
      if (svc) return onEdit(svc, s.name);
    }
  };
  // Planned from the sizes as text, so a push that only changes a status doesn't plan again.
  const sizes = JSON.stringify([groups.map((g) => sizeOf(g, integrations)), runs]);
  const { lanes, tile } = useMemo(
    () => {
      if (narrow) return { lanes: [], tile: TILE };
      const [hosts, perLane] = JSON.parse(sizes) as [HostSize[], number[] | null];
      return fitHosts(hosts, width, height, perLane);
    },
    [sizes, narrow, width, height],
  );

  // ---------------------------------------------------------------- moving

  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [landing, setLanding] = useState<Landing | null>(null);
  // The same, for a drop that comes before the last landing place is drawn.
  const lands = useRef<Landing | null>(null);
  const [announce, setAnnounce] = useState('');
  const laneNames = lanes.map((l) => l.rows.flat().map((p) => groups[p.index].name));
  const tileDrop = landing && 'tile' in landing ? landing.tile : null;

  /** What dropping there changes, or null when that is nothing. */
  const change = (what: Dragged, to: Landing): Partial<BoardView> | null => {
    const hosts = board.hosts ?? [];
    if ('tile' in what && 'tile' in to) {
      const sections = dropTile(board.sections, hosts, what.tile, to.tile);
      return sections === board.sections ? null : { sections };
    }
    if ('box' in what && 'box' in to) {
      const next = moveHost(hosts, what.box, to.box);
      return next === hosts ? null : { hosts: next };
    }
    if ('card' in what && 'card' in to) {
      const hostColumns = arrange(laneNames, what.card, to.card);
      // The list of hosts follows, as it is the order in the Hosts window.
      return hostColumns === laneNames ? null : { hostColumns, hosts: orderMachines(hosts, hostColumns.flat()) };
    }
    return null;
  };

  const start = (e: DragEvent, what: Dragged, name: string) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', name);
    const card = 'tile' in what ? null : (e.currentTarget as HTMLElement).closest('.section, .host-box');
    if (card) e.dataTransfer.setDragImage(card, 24, 16);
    setDragged(what);
  };

  const end = () => {
    setDragged(null);
    lands.current = null;
    setLanding(null);
  };

  /** Mark a landing place, or none when dropping there would change nothing. */
  const aim = (e: DragEvent, to: Landing) => {
    if (!dragged) return;
    e.stopPropagation();
    const next = change(dragged, to) ? to : null;
    if (next) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    }
    lands.current = next;
    setLanding((l) => (JSON.stringify(l) === JSON.stringify(next) ? l : next));
  };

  const drop = (e: DragEvent) => {
    if (!dragged) return;
    e.preventDefault();
    e.stopPropagation();
    const to = lands.current;
    const changed = to && change(dragged, to);
    if (changed) {
      onMove(changed);
      setAnnounce(`${e.dataTransfer.getData('text/plain')} moved${'tile' in to ? ` on ${placeName(to.tile.at)}` : ''}.`);
    }
    end();
  };

  const rightHalf = (e: DragEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientX > r.left + r.width / 2;
  };
  /** Over a card or box: its far half is the right one where it shares its row, else the bottom one. */
  const farHalf = (e: DragEvent, shared: boolean) => {
    const r = e.currentTarget.getBoundingClientRect();
    return shared ? rightHalf(e) : e.clientY > r.top + r.height / 2;
  };

  const overTile = (e: DragEvent, g: Group, target: string) => {
    if (dragged && 'tile' in dragged) aim(e, { tile: { at: g.at, target, after: rightHalf(e) } });
  };

  /** Over a card or box, off its tiles. A dragged box looks for the one beside it that this is, or is in. */
  const overGroup = (e: DragEvent, g: Group, depth: number, shared: boolean, siblings: Group[]) => {
    if (!dragged) return;
    if ('tile' in dragged) aim(e, { tile: { at: g.at, target: null, after: true } });
    else if ('card' in dragged && !depth) aim(e, { card: { target: g.name, after: farHalf(e, shared) } });
    else if ('box' in dragged && (!depth || siblings.some((s) => s.name === dragged.box))) aim(e, { box: { target: depth ? g.name : dragged.box, after: farHalf(e, shared) } });
  };

  const markOn = (g: Group, depth: number, shared: boolean): string => {
    const at = landing && (depth ? 'box' in landing && landing.box : 'card' in landing && 'target' in landing.card && landing.card);
    const bar = at && at.target === g.name ? ` drop-${at.after ? 'after' : 'before'}${shared ? ' beside' : ''}` : '';
    const moving = dragged && (depth ? 'box' in dragged && dragged.box === g.name : 'card' in dragged && dragged.card === g.name);
    const under = tileDrop && tileDrop.at.at === g.at.at && (tileDrop.at.at !== 'host' || tileDrop.at.name === g.name);
    return `${bar}${moving ? ' moving' : ''}${under ? ' landing' : ''}`;
  };

  // ---------------------------------------------------------------- drawing

  const left = (g: Group) => (found ? g.services.filter((s) => found.has(s.id)) : g.services);
  // Whether a card still has anything in it, in its own tiles or in a box at any depth.
  const shows = (g: Group): boolean => !found || left(g).length > 0 || g.boxes.some(shows);

  const pen = (host: Host | undefined) =>
    editing &&
    host && (
      <button type="button" className="host-pen" aria-label={`Edit host ${host.name}`} title={`Edit host ${host.name}`} onClick={() => onEditHost(host.name)}>
        <PenIcon size={13} color="var(--primary)" />
      </button>
    );

  const tiles = (g: Group, columns: number) =>
    left(g).length > 0 && (
      <div
        className="tiles"
        style={
          narrow
            ? { gridTemplateColumns: `repeat(${NARROW_COLUMNS}, minmax(0, 1fr))`, gridAutoRows: `${narrowTile(boardWidth)}px` }
            : { gridTemplateColumns: `repeat(${columns}, minmax(${tile}px, 1fr))` }
        }
      >
        {left(g).map((svc) => (
          <ServiceTile
            key={svc.id}
            svc={svc}
            state={state}
            integrations={integrations}
            narrow={narrow}
            columns={columns}
            editing={editing}
            dragging={!!dragged && 'tile' in dragged && dragged.tile === svc.id}
            mark={tileDrop?.target === svc.id ? (tileDrop.after ? 'after' : 'before') : undefined}
            onDragStart={(e) => start(e, { tile: svc.id }, svc.agent ? `${svc.name}, ${svc.agent.as ?? AGENT},` : svc.name)}
            onDragEnd={end}
            onDragOver={(e) => overTile(e, g, svc.id)}
            onEdit={() => edit(svc)}
          />
        ))}
      </div>
    );

  // `p` is where the plan put it; on a phone there is no plan, and everything stacks.
  // `siblings` are the cards or boxes it can be moved among, and `shared` says one is beside it.
  const render = (g: Group, depth: number, siblings: Group[], p?: PlacedHost, lines = 1, shared = false) => {
    // Only what has somewhere to go is a handle.
    const movable = editing && siblings.length > 1;
    const handle = movable && {
      draggable: true,
      title: `Drag to move ${g.name}`,
      onDragStart: (e: DragEvent) => start(e, depth ? { box: g.name } : { card: g.name }, g.name),
      onDragEnd: end,
    };
    const grip = (
      <span className="grip" aria-hidden="true">
        <GripIcon />
      </span>
    );
    const sub = p && p.lines > 1 ? subOf(g) : [subOf(g).join(' · ')].filter(Boolean);
    const boxes = g.boxes.some(shows) && (
      <div className="host-boxes">
        {p
          ? p.rows.map((row, i) => {
              const kept = row.filter((b) => shows(g.boxes[b.index]));
              return (
                kept.length > 0 && (
                  <div className="host-row" key={i}>
                    {kept.map((b) => render(g.boxes[b.index], depth + 1, g.boxes, b, 1, row.length > 1))}
                  </div>
                )
              );
            })
          : g.boxes.filter(shows).map((b) => render(b, depth + 1, g.boxes))}
      </div>
    );
    const style: CSSProperties | undefined = p && { width: p.width };
    const Tag = depth ? 'div' : 'section';
    return (
      <Tag
        key={g.host ? `host-${g.name}` : g.name}
        className={`${depth ? `host-box depth-${Math.min(depth, 2)}` : 'section host'}${markOn(g, depth, shared)}`}
        role={depth ? 'group' : undefined}
        aria-label={g.name}
        style={style}
        onDragOver={(e) => overGroup(e, g, depth, shared, siblings)}
      >
        {depth ? (
          <div className={`section-head${movable ? ' movable' : ''}`} {...handle}>
            {movable && grip}
            <h3>
              <Marked text={g.name} />
            </h3>
            {pen(g.host)}
            <span className="mono count">{left(g).length}</span>
          </div>
        ) : (
          <div className={`host-head${movable ? ' movable' : ''}`} style={p && { height: HOST_HEADER + (lines - 1) * SUB_LINE }} {...handle}>
            {movable ? grip : <HostIcon size={17} />}
            <div className="host-title">
              <h2>
                <Marked text={g.name} />
              </h2>
              {sub.map((s) => (
                <span className="mono" key={s} title={s} style={fitText(s)}>
                  <Marked text={s} />
                </span>
              ))}
            </div>
            {pen(g.host)}
          </div>
        )}
        {p?.beside ? (
          <div className="host-split">
            {left(g).length > 0 && <div className="host-own" style={{ width: p.columns * tile + (p.columns - 1) * TILE_GAP }}>{tiles(g, p.columns)}</div>}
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

  const margin = marginBeside(boardWidth, lanes.map((l) => l.width));
  const gap = (g: number) => (
    <LaneGap
      key={`gap-${g}`}
      at={g}
      lanes={lanes.length}
      armed={!!dragged && 'card' in dragged}
      active={!!landing && 'card' in landing && 'gap' in landing.card && landing.card.gap === g}
      margin={margin}
      onDragOver={(e) => aim(e, { card: { gap: g } })}
      onDrop={drop}
    />
  );

  return (
    <div className={`board hosts${narrow ? ' narrow' : ''}${tile < TILE ? ' compact' : ''}`} ref={ref} style={narrow ? undefined : tileStyle(tile)} onDrop={drop}>
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>
      {narrow ? (
        <div className="lane">{groups.filter(shows).map((g) => render(g, 0, groups))}</div>
      ) : (
        lanes.flatMap((lane, li) => [
          gap(li),
          // The empty space under a lane's last card lands at the bottom of that lane.
          <div className="lane" key={li} style={{ width: lane.width }} onDragOver={(e) => aim(e, { card: { target: laneNames[li].at(-1)!, after: true } })}>
            {lane.rows.map((row, ri) => {
              const kept = row.filter((p) => shows(groups[p.index]));
              return (
                kept.length > 0 && (
                  <div className="host-row" key={ri}>
                    {kept.map((p) => render(groups[p.index], 0, groups, p, Math.max(...kept.map((r) => r.lines)), row.length > 1))}
                  </div>
                )
              );
            })}
          </div>,
          ...(li === lanes.length - 1 ? [gap(lanes.length)] : []),
        ])
      )}
    </div>
  );
}
