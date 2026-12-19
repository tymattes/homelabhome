import type { DragEvent } from 'react';
import type { TileSize } from '../../shared/integration';
import type { LiveData, ResolvedLogo, Status } from '../../shared/types';
import { liveTiles } from '../integrations';
import { monogramOf } from '../monogram';
import { GripIcon, PenIcon } from './icons';

export interface TileProps {
  name: string;
  url: string;
  logo: ResolvedLogo;
  status: Status;
  editing?: boolean;
  dragging?: boolean;
  /** The integration type, and its latest data, when the service is connected. */
  integration?: string;
  live?: LiveData;
  liveSize?: TileSize;
  onEdit?: () => void;
  onDragStart?: (e: DragEvent) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: DragEvent) => void;
}

const WORD: Record<Status, string> = { up: 'up', down: 'no reply', checking: 'checking', off: 'not checked' };

function Logo({ name, logo }: { name: string; logo: ResolvedLogo }) {
  if (logo.src) return <img className="tile-logo" src={logo.src} alt="" draggable={false} />;
  const m = monogramOf(name);
  return (
    <div className="monogram" style={{ background: m.bg, color: m.fg }}>
      {m.mark}
    </div>
  );
}

/** Up is the quiet default: a dot. Anything else says so in words. */
function StatusMark({ status }: { status: Status }) {
  if (status === 'up') return <span className="dot up" />;
  if (status === 'checking') return <span className="dot checking" />;
  if (status === 'down') return <span className="no-reply">no reply</span>;
  return null;
}

export function Tile(p: TileProps) {
  if (p.editing) {
    return (
      <button
        type="button"
        className={`tile editing${p.dragging ? ' dragging' : ''}`}
        aria-label={`Edit ${p.name}`}
        draggable
        onClick={p.onEdit}
        onDragStart={p.onDragStart}
        onDragEnd={p.onDragEnd}
        onDragOver={p.onDragOver}
      >
        <span className="tile-name">{p.name}</span>
        <Logo name={p.name} logo={p.logo} />
        <span className="grip" aria-hidden="true">
          <GripIcon />
        </span>
        <span className="pen" aria-hidden="true">
          <PenIcon size={12} color="#BD93F9" />
        </span>
      </button>
    );
  }

  // A connected integration draws its own tile once it has data; until then, and on
  // any failure to draw, the tile is its plain self.
  const Live = p.integration ? liveTiles[p.integration] : undefined;
  if (Live && p.live?.ok) {
    const span = { gridColumn: 'span 2', gridRow: p.liveSize === 'large' ? 'span 2' : undefined };
    return (
      <div style={span}>
        <Live data={p.live.data} name={p.name} url={p.url} />
      </div>
    );
  }

  return (
    <a
      className={`tile${p.status === 'down' ? ' down' : ''}`}
      href={p.url}
      target="_blank"
      rel="noreferrer"
      aria-label={`Open ${p.name}, ${WORD[p.status]}`}
    >
      <span className="tile-name">{p.name}</span>
      <Logo name={p.name} logo={p.logo} />
      {Live && p.live && !p.live.ok && <span className="live-error">{p.live.error}</span>}
      <StatusMark status={p.status} />
    </a>
  );
}
