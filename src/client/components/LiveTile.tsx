import { useCallback, useRef, useState } from 'react';
import type { TileSize } from '../../shared/integration';
import type { ResolvedLogo, Status } from '../../shared/types';
import type { LiveView, LiveViewProps } from '../integrations/types';
import { ExpandPanel } from './ExpandPanel';
import { ExpandButton } from './ExpandButton';
import { ExternalIcon } from './icons';
import { Marked } from './Marked';
import { Addresses, Logo, stateWords, StatusMark } from './Tile';

export interface LiveTileProps {
  view: LiveView<unknown>;
  data: unknown;
  size: TileSize;
  serviceId: string;
  name: string;
  /** What a click opens. Left out, the tile is not a link. */
  url?: string;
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
 * does: the link lies under the content, and only what looks like a button or link of its
 * own (an ExpandButton, the addresses) sits above it. The
 * dot is still the address check; live data never changes it.
 */
export function LiveTile(p: LiveTileProps) {
  const { view, data } = p;
  const [open, setOpen] = useState(false);
  const tile = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const expand = useCallback(() => setOpen(true), []);
  const props: LiveViewProps<unknown> = { data, serviceId: p.serviceId, name: p.name, url: p.url, image: (ref) => imageUrl(p.serviceId, ref) };
  const more = view.Expanded ? view.more?.(data) : null;
  const summary = view.summary(data);
  const summaryClass = `lt-summary${view.warn?.(data) ? ' warn' : ''}`;
  const { Body, Expanded } = view;

  // A pill in the corner takes more of the last line than the dot does.
  const words = `${p.name}, ${stateWords(p.status, p.viaDirect)}: ${summary}`;
  const pill = p.status !== 'checking' && (p.status !== 'up' || p.viaDirect);

  return (
    <div ref={tile} className={`lt ${p.size}${p.status === 'down' ? ' down' : ''}${pill ? ' pill' : ''}${p.viaDirect ? ' via' : ''}${p.url ? '' : ' no-page'}`} {...(!p.url && { role: 'group', 'aria-label': words })}>
      {p.url && <a className="lt-link" data-opens={p.name} href={p.url} target="_blank" rel="noreferrer" aria-label={`Open ${words}`} />}
      <div className={`lt-head${p.addresses?.length ? ' addressed' : ''}`}>
        <Logo name={p.name} logo={p.logo} small />
        <div className="lt-lines">
          <div className="lt-line">
            <span className="lt-name">
              <Marked text={p.name} />
            </span>
            <span className={summaryClass}>{summary}</span>
            {more && (
              <ExpandButton open={open} onClick={expand}>
                {more}
              </ExpandButton>
            )}
          </div>
          {!!p.addresses?.length && <Addresses name={p.name} urls={p.addresses} oneLine />}
        </div>
      </div>
      <div className="lt-body">
        <Body {...props} expand={Expanded && expand} />
      </div>
      <StatusMark status={p.status} viaDirect={p.viaDirect} />
      {open && Expanded && tile.current && (
        <ExpandPanel anchor={tile.current} label={`${p.name}: ${summary}`} onClose={close}>
          <div className="lt-head panel-head">
            <Logo name={p.name} logo={p.logo} small />
            <span className="lt-name">{p.name}</span>
            <span className={summaryClass}>{summary}</span>
            <button type="button" className="panel-close" aria-label="Close" onClick={close}>
              <CloseIcon />
            </button>
          </div>
          <div className="panel-body">
            <Expanded {...props} />
          </div>
          {p.url && (
            <a className="panel-open" href={p.url} target="_blank" rel="noreferrer">
              Open {p.name}
              <ExternalIcon />
            </a>
          )}
        </ExpandPanel>
      )}
    </div>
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
