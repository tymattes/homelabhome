import type { DragEvent } from 'react';
import type { TileSize } from '../../shared/integration';
import type { LiveData, ResolvedLogo, Status } from '../../shared/types';
import { liveViews } from '../integrations';
import { LiveTile } from './LiveTile';
import { monogramOf } from '../monogram';
import { ExternalIcon, GripIcon, PenIcon, PowerIcon } from './icons';

export interface TileProps {
  /** The service's id; live tiles use it for their images. */
  serviceId?: string;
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

export const WORD: Record<Status, string> = { up: 'up', down: 'no reply', checking: 'checking', 'shut-down': 'stopped', external: 'external' };

export function Logo({ name, logo, small }: { name: string; logo: ResolvedLogo; small?: boolean }) {
  if (logo.src) return <img className={small ? 'lt-logo' : 'tile-logo'} src={logo.src} alt="" draggable={false} />;
  const m = monogramOf(name);
  return (
    <div className={small ? 'monogram lt-logo' : 'monogram'} style={{ background: m.bg, color: m.fg }}>
      {m.mark}
    </div>
  );
}

/**
 * Up is the quiet default: a dot. Anything else says so in words. Stopped and
 * external are not checked, so they get neutral pills rather than a dot: neither may
 * read as up, nor as broken.
 */
export function StatusMark({ status }: { status: Status }) {
  if (status === 'up') return <span className="dot up" />;
  if (status === 'checking') return <span className="dot checking" />;
  if (status === 'down') return <span className="no-reply">no reply</span>;
  if (status === 'shut-down')
    return (
      <span className="kind-pill shut-down">
        <PowerIcon />
        stopped
      </span>
    );
  return (
    <span className="kind-pill external">
      <ExternalIcon />
      external
    </span>
  );
}

const TILE_STATE: Partial<Record<Status, string>> = { down: ' down', 'shut-down': ' shut-down' };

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
  const view = p.integration ? liveViews[p.integration] : undefined;
  if (view && p.live?.ok && p.serviceId) {
    const size = p.liveSize ?? 'small';
    return (
      <div className={`lt-cell ${size}`}>
        <LiveTile view={view} data={p.live.data} size={size} serviceId={p.serviceId} name={p.name} url={p.url} logo={p.logo} status={p.status} />
      </div>
    );
  }

  return (
    <a
      className={`tile${TILE_STATE[p.status] ?? ''}`}
      href={p.url}
      target="_blank"
      rel="noreferrer"
      aria-label={`Open ${p.name}, ${WORD[p.status]}`}
    >
      <span className="tile-name">{p.name}</span>
      <Logo name={p.name} logo={p.logo} />
      {view && p.live && !p.live.ok && <span className="live-error">{p.live.error}</span>}
      <StatusMark status={p.status} />
    </a>
  );
}
