import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { IntegrationDefinition } from '../../shared/integration';
import { reachOf, type Addressed } from '../../shared/reach';
import type { AppState, SectionView, ServiceView, Status } from '../../shared/types';
import { CARD_GAP, cardWidth, NARROW_COLUMNS, narrowTile, planFromKey, planKey, TILE, TILE_GAP } from '../layout';
import { arrange, moveBeside, moveTo, withLanes, type Drop } from '../reorder';
import { spanOf } from '../span';
import { tileStyle, useBoardRoom } from '../useBoardRoom';
import { useNarrow } from '../useNarrow';
import { GripIcon } from './icons';
import { Marked } from './Marked';
import { ServiceTile } from './ServiceTile';

export function statusOf(svc: Addressed, status: AppState['status']): Status {
  return reachOf(svc, status).status;
}

interface Props {
  state: AppState;
  editing: boolean;
  /** The services a search leaves, by id; null when not searching. The plan is still the whole board's, so they keep their size and place. */
  found: Set<string> | null;
  integrations: IntegrationDefinition[];
  onEdit: (svc: ServiceView, section: string) => void;
  onReorder: (sections: SectionView[]) => void;
}

const order = (sections: SectionView[]) => JSON.stringify(sections.map((s) => [s.name, s.lane ?? 0, s.services.map((v) => v.id)]));
const sameDrop = (a: Drop | null, b: Drop | null) => JSON.stringify(a) === JSON.stringify(b);

export function Board({ state, editing, found, integrations, onEdit, onReorder }: Props) {
  const { ref, width, height, boardWidth } = useBoardRoom();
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

  // A pushed board replaces the draft once the reorder has been saved.
  useEffect(() => {
    if (!dragId) setDraft(null);
  }, [state.board, dragId]);

  // The stored lanes when cards have been arranged, else worked out. During a drag the
  // board keeps still; a section drag marks where the card will land.
  // On a phone: one lane, never planned, and the stored lanes left as they are.
  const key = planKey(planned, planned.map((s) => s.services.map((v) => spanOf(v, integrations))));
  const plan = useMemo(() => planFromKey(key, narrow, width, height), [key, narrow, width, height]);
  const tile = narrow ? narrowTile(boardWidth) : plan.tile;
  const names = planned.map((s) => s.name);
  const laneNames = plan.lanes.map((lane) => lane.map((i) => names[i]));

  // ---------------------------------------------------------------- tiles

  // Set while a drag is live, so drop and dragend (both fire) commit it only once.
  const dragging = useRef(false);
  // Where the pointer was when a tile last gave way to the dragged one.
  const movedAt = useRef('');

  const startDrag = (e: DragEvent, id: string) => {
    dragging.current = true;
    movedAt.current = '';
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

  // A tile's left half lands before it, its right half after it. Tiles differ in width, so
  // a move can slide another tile under the pointer: nothing more moves until the pointer does.
  const overTile = (e: DragEvent, target: string) => {
    if (!dragId) return;
    e.preventDefault();
    e.stopPropagation();
    const at = `${e.clientX},${e.clientY}`;
    if (at === movedAt.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const cur = draft ?? state.board.sections;
    const next = moveBeside(cur, dragId, target, e.clientX > r.left + r.width / 2);
    if (next === cur) return;
    movedAt.current = at;
    setDraft(next);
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

  const hidden = new Set(found ? sections.filter((s) => !s.services.some((v) => found.has(v.id))).map((s) => s.name) : []);

  const renderSection = (name: string, cols: number, stretch: boolean) => {
    const sec = sections.find((s) => s.name === name);
    if (!sec) return null;
    const services = found ? sec.services.filter((v) => found.has(v.id)) : sec.services;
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
            <h2>
              <Marked text={name} />
            </h2>
            <span className="mono count">{services.length}</span>
          </div>
        )}
        <div
          className={`tiles${dragId ? ' drop-target' : ''}`}
          style={
            narrow
              ? { gridTemplateColumns: `repeat(${NARROW_COLUMNS}, minmax(0, 1fr))`, gridAutoRows: `${tile}px` }
              : { gridTemplateColumns: `repeat(${cols}, minmax(${tile}px, 1fr))` }
          }
          onDragOver={(e) => overSection(e, name)}
          onDrop={(e) => {
            if (sectionDrag) return;
            e.preventDefault();
            endDrag();
          }}
        >
          {services.map((svc) => (
            <ServiceTile
              key={svc.id}
              svc={svc}
              state={state}
              integrations={integrations}
              narrow={narrow}
              columns={narrow ? NARROW_COLUMNS : cols}
              editing={editing}
              dragging={dragId === svc.id}
              onEdit={() => onEdit(svc, name)}
              onDragStart={(e) => startDrag(e, svc.id)}
              onDragEnd={endDrag}
              onDragOver={(e) => overTile(e, svc.id)}
            />
          ))}
        </div>
      </section>
    );
  };

  // The New column box takes the margin right of the board, never more, so that picking a
  // card up does not widen the page: a box with room for one, else a strip down the side.
  const margin = (boardWidth - plan.metrics.reduce((w, m) => w + m.width, CARD_GAP * (plan.lanes.length - 1))) / 2;
  const roomy = margin >= 130;
  const newColumn = roomy ? { width: Math.min(160, margin - 20) } : { width: Math.max(6, margin - 10) };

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
        {sectionDrag && end && g > 0 ? (
          <span className={roomy ? undefined : 'strip'} style={newColumn}>
            {roomy || margin >= 26 ? 'New column' : null}
          </span>
        ) : null}
      </div>
    );
  };

  return (
    <div className={`board${narrow ? ' narrow' : ''}${sectionDrag ? ' arranging' : ''}${!narrow && tile < TILE ? ' compact' : ''}`} ref={ref} style={narrow ? undefined : tileStyle(tile)}>
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>
      {plan.lanes.flatMap((lane, li) => {
        const m = plan.metrics[li];
        const out = [gap(li)];
        out.push(
          <div className="lane" key={`lane-${li}`} style={narrow ? undefined : { width: m.width }} onDragOver={(e) => overLane(e, laneNames[li])} onDrop={drop}>
            {m.rows.map((full, ri) => {
              // A card with nothing found goes, and a row with no cards left goes with it.
              const row = full.filter((i) => !hidden.has(names[lane[i]]));
              if (!row.length) return null;
              const natural = row.reduce((s, i) => s + cardWidth(m.columns[i], tile), 0) + CARD_GAP * (row.length - 1);
              // Stretch a row to its lane only by less than a tile, as Hosting / NAS is under the two above.
              const stretch = narrow || (row.length === full.length && m.width - natural < tile + TILE_GAP);
              return (
                <div className="lane-row" key={ri}>
                  {row.map((i) => renderSection(names[lane[i]], m.columns[i], stretch))}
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
