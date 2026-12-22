import type { DragEvent } from 'react';
import { CARD_GAP } from '../layout';

interface Props {
  /** 0 is left of the first lane, `lanes` right of the last. */
  at: number;
  lanes: number;
  /** A card is being dragged, so this takes a drop. */
  armed: boolean;
  /** The card would land here. */
  active: boolean;
  /** The room beside the board. */
  margin: number;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
}

/** The room beside a board whose lanes are these widths. */
export const marginBeside = (boardWidth: number, widths: number[]) => (boardWidth - widths.reduce((w, m) => w + m, CARD_GAP * (widths.length - 1))) / 2;

/** Between lanes and at either end: a place to start a new lane, live while a card is dragged. */
export function LaneGap({ at, lanes, armed, active, margin, onDragOver, onDrop }: Props) {
  const end = at === 0 || at === lanes;
  // The New column box takes the margin right of the board, never more, so that picking a
  // card up does not widen the page: a box with room for one, else a strip down the side.
  const roomy = margin >= 130;
  const newColumn = roomy ? { width: Math.min(160, margin - 20) } : { width: Math.max(6, margin - 10) };
  return (
    <div className={`lane-gap${at === 0 ? ' start' : end ? ' end' : ''}${armed ? ' armed' : ''}${active ? ' active' : ''}`} onDragOver={onDragOver} onDrop={onDrop}>
      {armed && end && at > 0 ? (
        <span className={roomy ? undefined : 'strip'} style={newColumn}>
          {roomy || margin >= 26 ? 'New column' : null}
        </span>
      ) : null}
    </div>
  );
}
