import type { CSSProperties, DragEvent } from 'react';
import type { TileSize } from '../../shared/integration';
import type { LiveData, ResolvedLogo, Status } from '../../shared/types';
import { hostOf } from '../../shared/reach';
import { liveViews } from '../integrations';
import { fitText } from '../fitText';
import type { Span } from '../layout';
import { LiveTile } from './LiveTile';
import { Marked } from './Marked';
import { markDarkOnly } from '../logoPlate';
import { monogramOf } from '../monogram';
import { ExternalIcon, GripIcon, PenIcon, PowerIcon } from './icons';

export interface TileProps {
  /** The service's id; live tiles use it for their images. */
  serviceId?: string;
  name: string;
  /** A line under the name: what of the service runs here, on an agent's tile, or that it has no page. */
  note?: string;
  /** What a click opens. Left out, the tile is not a link. */
  url?: string;
  logo: ResolvedLogo;
  status: Status;
  /** Up only at its secondary address, which is then what `url` is. */
  viaDirect?: boolean;
  /** The addresses to write out, each its own link. */
  addresses?: string[];
  editing?: boolean;
  dragging?: boolean;
  /** Which side of it a dragged tile will land on. */
  mark?: 'before' | 'after';
  /** In edit mode, the room it takes: what its live tile does on the board. */
  span?: Span;
  /** The integration type, and its latest data, when the service is connected. */
  integration?: string;
  live?: LiveData;
  liveSize?: TileSize;
  onEdit?: () => void;
  onDragStart?: (e: DragEvent) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: DragEvent) => void;
}

/** The line under the name of a service with no page to open. */
export const NO_PAGE = 'no page';

export const WORD: Record<Status, string> = { up: 'up', down: 'no reply', checking: 'checking', 'shut-down': 'stopped', external: 'external', unchecked: 'not checked' };

export function Logo({ name, logo, small }: { name: string; logo: ResolvedLogo; small?: boolean }) {
  if (logo.src) return <img className={small ? 'lt-logo' : 'tile-logo'} src={logo.src} alt="" draggable={false} onLoad={markDarkOnly} />;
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
export function StatusMark({ status, viaDirect }: { status: Status; viaDirect?: boolean }) {
  if (status === 'up' && viaDirect)
    return (
      <span className="kind-pill via" title="Its main address isn't answering, so this opens its secondary address">
        2nd address
      </span>
    );
  if (status === 'up') return <span className="dot up" />;
  if (status === 'checking') return <span className="dot checking" />;
  if (status === 'down') return <span className="no-reply">no reply</span>;
  if (status === 'unchecked')
    return (
      <span className="kind-pill unchecked" title="Nothing to check. Give it an address in its form, or a port under Also runs on">
        not checked
      </span>
    );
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

/** What a tile's link says of its status. */
export const stateWords = (status: Status, viaDirect?: boolean) => (viaDirect ? `${WORD[status]} at its secondary address` : WORD[status]);

/** The addresses a tile writes out, a line each or side by side. The tile's own link lies under them. */
export function Addresses({ name, urls, oneLine }: { name: string; urls: string[]; oneLine?: boolean }) {
  const hosts = urls.map(hostOf);
  return (
    <span className="addresses" style={oneLine ? fitText(hosts.join('  ')) : fitText(...hosts)}>
      {urls.map((u) => (
        <a key={u} href={u} target="_blank" rel="noreferrer" title={u} aria-label={`Open ${name} at ${hostOf(u)}`}>
          <Marked text={hostOf(u)} />
        </a>
      ))}
    </span>
  );
}

const TILE_STATE: Partial<Record<Status, string>> = { down: ' down', 'shut-down': ' shut-down' };

/** A tile's name, and the line under it when it has one. */
function TileTitle({ name, note }: { name: string; note?: string }) {
  const title = (
    <span className="tile-name">
      <Marked text={name} />
    </span>
  );
  if (!note) return title;
  return (
    <span className="tile-title">
      {title}
      <span className="tile-note">
        <Marked text={note} />
      </span>
    </span>
  );
}

export function Tile(p: TileProps) {
  const noted = p.note ? ' noted' : '';
  const called = p.note ? `${p.name}, ${p.note}` : p.name;
  if (p.editing) {
    const { cols, rows } = p.span ?? { cols: 1, rows: 1 };
    const style: CSSProperties | undefined = cols > 1 || rows > 1 ? { gridColumn: `span ${cols}`, gridRow: `span ${rows}` } : undefined;
    return (
      <button
        type="button"
        className={`tile editing${noted}${p.dragging ? ' dragging' : ''}${p.mark ? ` drop-${p.mark}` : ''}`}
        style={style}
        aria-label={`Edit ${called}`}
        draggable
        onClick={p.onEdit}
        onDragStart={p.onDragStart}
        onDragEnd={p.onDragEnd}
        onDragOver={p.onDragOver}
      >
        <TileTitle name={p.name} note={p.note} />
        <Logo name={p.name} logo={p.logo} />
        <span className="grip" aria-hidden="true">
          <GripIcon />
        </span>
        <span className="pen" aria-hidden="true">
          <PenIcon size={12} color="var(--primary)" />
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
        <LiveTile view={view} data={p.live.data} size={size} serviceId={p.serviceId} name={p.name} url={p.url} logo={p.logo} status={p.status} viaDirect={p.viaDirect} addresses={p.addresses} />
      </div>
    );
  }

  const error = view && p.live && !p.live.ok && <span className="live-error">{p.live.error}</span>;

  // Links can't nest, so with addresses to show the tile's link is laid under them.
  if (p.addresses?.length) {
    return (
      <div className={`tile addressed${TILE_STATE[p.status] ?? ''}`}>
        <a className="tile-link" data-opens={p.name} href={p.url} target="_blank" rel="noreferrer" aria-label={`Open ${p.name}, ${stateWords(p.status, p.viaDirect)}`} />
        <span className="tile-name">
          <Marked text={p.name} />
        </span>
        <Logo name={p.name} logo={p.logo} />
        {error || <Addresses name={p.name} urls={p.addresses} />}
        <StatusMark status={p.status} viaDirect={p.viaDirect} />
      </div>
    );
  }

  const className = `tile${noted}${TILE_STATE[p.status] ?? ''}`;
  const words = `${called}, ${stateWords(p.status, p.viaDirect)}`;
  const inside = (
    <>
      <TileTitle name={p.name} note={p.note} />
      <Logo name={p.name} logo={p.logo} />
      {error}
      <StatusMark status={p.status} viaDirect={p.viaDirect} />
    </>
  );
  if (!p.url)
    return (
      <div className={className} role="group" aria-label={words}>
        {inside}
      </div>
    );
  return (
    <a
      className={className}
      data-opens={p.name}
      href={p.url}
      target="_blank"
      rel="noreferrer"
      aria-label={`Open ${words}`}
    >
      {inside}
    </a>
  );
}
