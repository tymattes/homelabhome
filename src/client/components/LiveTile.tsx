import { useCallback, useRef, useState } from 'react';
import type { TileSize } from '../../shared/integration';
import type { ResolvedLogo, Status } from '../../shared/types';
import type { LiveView, LiveViewProps } from '../integrations/types';
import { ExpandPanel } from './ExpandPanel';
import { ExternalIcon } from './icons';
import { Addresses, Logo, stateWords, StatusMark } from './Tile';

export interface LiveTileProps {
  view: LiveView<unknown>;
  data: unknown;
  size: TileSize;
  serviceId: string;
  name: string;
  url: string;
  logo: ResolvedLogo;
  status: Status;
  viaDirect?: boolean;
  addresses?: string[];
}

export function imageUrl(serviceId: string, ref: string): string {
  return `/api/live/${encodeURIComponent(serviceId)}/image/${encodeURIComponent(ref)}`;
}

/**
 * The frame every enriched tile shares. The whole tile opens the app, as a plain tile
 * does: the link lies under the content, and only the expand button sits above it. The
 * dot is still the address check; live data never changes it.
 */
export function LiveTile(p: LiveTileProps) {
  const { view, data } = p;
  const [open, setOpen] = useState(false);
  const tile = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const props: LiveViewProps<unknown> = { data, serviceId: p.serviceId, name: p.name, url: p.url, image: (ref) => imageUrl(p.serviceId, ref) };
  const more = view.Expanded ? view.more?.(data) : null;
  const summary = view.summary(data);
  const { Body, Expanded } = view;

  return (
    <div ref={tile} className={`lt ${p.size}${p.status === 'down' ? ' down' : ''}`}>
      <a className="lt-link" href={p.url} target="_blank" rel="noreferrer" aria-label={`Open ${p.name}, ${stateWords(p.status, p.viaDirect)}: ${summary}`} />
      <div className="lt-head">
        <Logo name={p.name} logo={p.logo} small />
        {p.addresses?.length ? (
          <span className="lt-named">
            <span className="lt-name">{p.name}</span>
            <Addresses name={p.name} urls={p.addresses} />
          </span>
        ) : (
          <span className="lt-name">{p.name}</span>
        )}
        <span className="lt-summary">{summary}</span>
        {more && (
          <button type="button" className="lt-more" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
            {more}
            <ExpandIcon />
          </button>
        )}
      </div>
      <div className="lt-body">
        <Body {...props} />
      </div>
      <StatusMark status={p.status} viaDirect={p.viaDirect} />
      {open && Expanded && tile.current && (
        <ExpandPanel anchor={tile.current} label={`${p.name}: ${summary}`} onClose={close}>
          <div className="lt-head panel-head">
            <Logo name={p.name} logo={p.logo} small />
            <span className="lt-name">{p.name}</span>
            <span className="lt-summary">{summary}</span>
            <button type="button" className="panel-close" aria-label="Close" onClick={close}>
              <CloseIcon />
            </button>
          </div>
          <div className="panel-body">
            <Expanded {...props} />
          </div>
          <a className="panel-open" href={p.url} target="_blank" rel="noreferrer">
            Open {p.name}
            <ExternalIcon />
          </a>
        </ExpandPanel>
      )}
    </div>
  );
}

function ExpandIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 3h6v6" />
      <path d="M9 21H3v-6" />
      <path d="M21 3l-7 7" />
      <path d="M3 21l7-7" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </svg>
  );
}
