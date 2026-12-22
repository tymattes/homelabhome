import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { IntegrationDefinition } from '../../shared/integration';
import { reachOf, shownAddresses, type Addressed } from '../../shared/reach';
import type { AppState, SectionView, ServiceView, Status } from '../../shared/types';
import { CARD_GAP, cardWidth, columnsOf, NARROW_COLUMNS, narrowTile, planNarrow, planSections, TILE, TILE_GAP } from '../layout';
import { arrange, moveTo, withLanes, type Drop } from '../reorder';
import { useNarrow } from '../useNarrow';
import { GripIcon } from './icons';
import { Tile } from './Tile';

export function statusOf(svc: Addressed, status: AppState['status']): Status {
  return reachOf(svc, status).status;
}

interface Props {
  state: AppState;
  editing: boolean;
  integrations: IntegrationDefinition[];
  onEdit: (svc: ServiceView, section: string) => void;
  onReorder: (sections: SectionView[]) => void;
}

const order = (sections: SectionView[]) => JSON.stringify(sections.map((s) => [s.name, s.lane ?? 0, s.services.map((v) => v.id)]));
const sameDrop = (a: Drop | null, b: Drop | null) => JSON.stringify(a) === JSON.stringify(b);

export function Board({ state, editing, integrations, onEdit, onReorder }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1384);
  const [boardWidth, setBoardWidth] = useState(1440);
  const narrow = useNarrow();
  const [draft, setDraft] = useState<SectionView[] | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  // A section being dragged by its header, and where it would land.
  const [sectionDrag, setSectionDrag] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<Drop | null>(null);
  const [announce, setAnnounce] = useState('');
  const sections = draft ?? state.board.sections;
  // Lanes follow the saved board during a tile drag, and the latest arrangement otherwise.
  const planned = dragId ? state.board.sections : sections;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The room for lanes: the board's width less its padding, which is tighter on smaller screens.
    const measure = () => {
      const cs = getComputedStyle(el);
      setBoardWidth(el.clientWidth);
      setWidth(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A pushed board replaces the draft once the reorder has been saved.
  useEffect(() => {
    if (!dragId) setDraft(null);
  }, [state.board, dragId]);

  // The stored lanes when cards have been arranged, else worked out. During a drag the
  // board keeps still; a section drag marks where the card will land.
  // On a phone: one lane, never planned, and the stored lanes left as they are.
  const plan = useMemo(() => (narrow ? planNarrow(planned) : planSections(planned, width)), [narrow, planned, width]);
  const tile = narrow ? narrowTile(boardWidth) : TILE;
  const names = planned.map((s) => s.name);
  const laneNames = plan.lanes.map((lane) => lane.map((i) => names[i]));

  // ---------------------------------------------------------------- tiles

  // Set while a drag is live, so drop and dragend (both fire) commit it only once.
  const dragging = useRef(false);

  const startDrag = (e: DragEvent, id: string) => {
    dragging.current = true;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
    setDragId(id);
    setDraft(state.board.sections);
  };

  const endDrag = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (draft && order(draft) !== order(state.board.sections)) onReorder(draft);
    else setDraft(null);
    setDragId(null);
  };

  const overTile = (e: DragEvent, section: string, index: number) => {
    if (!dragId) return;
    e.preventDefault();
    e.stopPropagation();
    setDraft((d) => {
      const cur = d ?? state.board.sections;
      const sec = cur.find((s) => s.name === section);
      if (sec?.services[index]?.id === dragId) return cur;
      const next = moveTo(cur, dragId, section, index);
      return order(next) === order(cur) ? cur : next;
    });
  };

  const overSection = (e: DragEvent, section: string) => {
    if (!dragId) return;
    e.preventDefault();
    setDraft((d) => {
      const cur = d ?? state.board.sections;
      const sec = cur.find((s) => s.name === section);
      if (sec?.services.some((v) => v.id === dragId)) return cur;
      return moveTo(cur, dragId, section, null);
    });
  };

  // ---------------------------------------------------------------- sections

  const startSectionDrag = (e: DragEvent, name: string) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', name);
    const card = (e.currentTarget as HTMLElement).closest('section');
    if (card) e.dataTransfer.setDragImage(card, 24, 16);
    setSectionDrag(name);
  };

  const endSectionDrag = () => {
    setSectionDrag(null);
    setDropAt(null);
  };

  /** Mark a landing place, or none when dropping there would change nothing. */
  const aim = (e: DragEvent, drop: Drop) => {
    if (!sectionDrag) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    const next = arrange(laneNames, sectionDrag, drop) === laneNames ? null : drop;
    setDropAt((d) => (sameDrop(d, next) ? d : next));
  };

  // A card's top half lands above it, its bottom half below it, in its lane.
  const overCard = (e: DragEvent, target: string) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    aim(e, { target, after: e.clientY > r.top + r.height / 2 });
  };

  // The empty space under a lane's last card lands at the bottom of that lane.
  const overLane = (e: DragEvent, lane: string[]) => aim(e, { target: lane[lane.length - 1], after: true });

  const drop = (e: DragEvent) => {
    if (!sectionDrag) return;
    e.preventDefault();
    e.stopPropagation();
    if (dropAt) {
      const lanes = arrange(laneNames, sectionDrag, dropAt);
      const next = withLanes(sections, lanes);
      if (order(next) !== order(sections)) {
        setDraft(next);
        onReorder(next);
        const li = lanes.findIndex((l) => l.includes(sectionDrag));
        setAnnounce(`${sectionDrag} moved to column ${li + 1} of ${lanes.length}, ${lanes[li].indexOf(sectionDrag) + 1} from the top.`);
      }
    }
    endSectionDrag();
  };

  const renderSection = (name: string, stretch: boolean) => {
    const sec = sections.find((s) => s.name === name);
    if (!sec) return null;
    const cols = columnsOf(state.board.sections.find((s) => s.name === name) ?? sec);
    const mark = dropAt && 'target' in dropAt && dropAt.target === name ? ` drop-${dropAt.after ? 'after' : 'before'}` : '';
    return (
      <section
        key={name}
        data-section={name}
        className={`section${stretch ? ' stretch' : ''}${sectionDrag === name ? ' moving' : ''}${mark}`}
        aria-label={name}
        onDragOver={(e) => overCard(e, name)}
        onDrop={drop}
      >
        {editing ? (
          <div className="section-head editing" draggable onDragStart={(e) => startSectionDrag(e, name)} onDragEnd={endSectionDrag} title={`Drag to move ${name}`}>
            <span className="grip" aria-hidden="true">
              <GripIcon />
            </span>
            <h2>{name}</h2>
            <span className="mono count">{sec.services.length}</span>
          </div>
        ) : (
          <div className="section-head">
            <h2>{name}</h2>
            <span className="mono count">{sec.services.length}</span>
          </div>
        )}
        <div
          className={`tiles${dragId ? ' drop-target' : ''}`}
          style={
            narrow
              ? { gridTemplateColumns: `repeat(${NARROW_COLUMNS}, minmax(0, 1fr))`, gridAutoRows: `${tile}px` }
              : { gridTemplateColumns: `repeat(${cols}, minmax(${TILE}px, 1fr))` }
          }
          onDragOver={(e) => overSection(e, name)}
          onDrop={(e) => {
            if (sectionDrag) return;
            e.preventDefault();
            endDrag();
          }}
        >
          {sec.services.map((svc, i) => {
            const integ = svc.integration?.type;
            const reach = reachOf(svc, state.status);
            return (
              <Tile
                key={svc.id}
                serviceId={svc.id}
                name={svc.name}
                url={reach.href}
                logo={svc.resolvedLogo}
                status={reach.status}
                viaDirect={reach.viaDirect}
                // A phone's tiles are too small to write an address on.
                addresses={narrow ? undefined : shownAddresses(svc, state.board.addresses)}
                editing={editing}
                dragging={dragId === svc.id}
                integration={integ}
                live={state.live[svc.id]}
                liveSize={integrations.find((m) => m.id === integ)?.tile.size}
                onEdit={() => onEdit(svc, name)}
                onDragStart={(e) => startDrag(e, svc.id)}
                onDragEnd={endDrag}
                onDragOver={(e) => overTile(e, name, i)}
              />
            );
          })}
        </div>
      </section>
    );
  };

  // Between lanes and at either end: a place to start a new lane, live during a section drag.
  const gap = (g: number) => {
    if (narrow) return null;
    const end = g === 0 || g === plan.lanes.length;
    const active = !!dropAt && 'gap' in dropAt && dropAt.gap === g;
    return (
      <div
        key={`gap-${g}`}
        className={`lane-gap${g === 0 ? ' start' : end ? ' end' : ''}${sectionDrag ? ' armed' : ''}${active ? ' active' : ''}`}
        onDragOver={(e) => aim(e, { gap: g })}
        onDrop={drop}
      >
        {sectionDrag && end && g > 0 ? <span>New column</span> : null}
      </div>
    );
  };

  return (
    <div className={`board${narrow ? ' narrow' : ''}${sectionDrag ? ' arranging' : ''}`} ref={ref}>
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>
      {plan.lanes.flatMap((lane, li) => {
        const sizes = lane.map((i) => ({ columns: columnsOf(planned[i]) }));
        const m = plan.metrics[li];
        const out = [gap(li)];
        out.push(
          <div className="lane" key={`lane-${li}`} style={narrow ? undefined : { width: m.width }} onDragOver={(e) => overLane(e, laneNames[li])} onDrop={drop}>
            {m.rows.map((row, ri) => {
              const natural = row.reduce((s, i) => s + cardWidth(sizes[i].columns), 0) + CARD_GAP * (row.length - 1);
              // Stretch a row to its lane only by less than a tile, as Hosting / NAS is under the two above.
              const stretch = narrow || m.width - natural < TILE + TILE_GAP;
              return (
                <div className="lane-row" key={ri}>
                  {row.map((i) => renderSection(names[lane[i]], stretch))}
                </div>
              );
            })}
          </div>,
        );
        if (li === plan.lanes.length - 1) out.push(gap(li + 1));
        return out;
      })}
    </div>
  );
}
