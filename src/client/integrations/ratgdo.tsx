import type { DoorState, RatgdoData } from '../../shared/integrations/ratgdo';
import { lengthAgo, lengthOf } from './format';
import { defineView, type LiveViewProps } from './types';

const WORDS: Record<DoorState, string> = { open: 'Open', closed: 'Closed', opening: 'Opening', closing: 'Closing', stopped: 'Stopped', unknown: 'Not sure' };

export function ratgdoSummary(d: RatgdoData): string {
  if (d.obstructed) return 'obstructed';
  return d.door === 'unknown' ? 'state unknown' : WORDS[d.door].toLowerCase();
}

/** Anything but shut, or on its way with nothing to stop it. */
export function worthALook(d: RatgdoData): boolean {
  return d.obstructed || d.door === 'open' || d.door === 'stopped' || d.door === 'unknown';
}

/** The line under the state. */
export function doorDetail(d: RatgdoData): string {
  if (d.obstructed) return 'something in the way';
  if (d.door === 'unknown') return "the opener hasn't said";
  if (d.door === 'opening' || d.door === 'closing') return 'now';
  return d.since === null ? 'since before restart' : `for ${lengthOf(d.since)}`;
}

/** When it was last the other way, which the state alone doesn't say. Null when it isn't known, or there is something better to say. */
export function lastOther(d: RatgdoData): string | null {
  if (d.obstructed || d.door === 'unknown' || d.door === 'stopped') return null;
  const wasOpen = d.door === 'closed' || d.door === 'closing';
  const seconds = wasOpen ? d.lastOpen : d.lastClosed;
  return seconds === null ? null : `last ${wasOpen ? 'open' : 'closed'} ${lengthAgo(seconds)}`;
}

export function extras(d: RatgdoData): string {
  return [`light ${d.light ? 'on' : 'off'}`, d.remotes !== null && `remotes ${d.remotes ? 'on' : 'off'}`].filter(Boolean).join(' · ');
}

/** The door as it stands: four panels down, two part way, or rolled up. */
function Door({ door }: { door: DoorState }) {
  const panels = door === 'closed' ? 4 : door === 'open' || door === 'unknown' ? 0 : 2;
  return (
    <svg className="rg-door" viewBox="0 0 72 52" aria-hidden="true">
      <path className="rg-frame" d="M4 50V12a6 6 0 0 1 6-6h52a6 6 0 0 1 6 6v38" />
      {Array.from({ length: panels }, (_, i) => (
        <rect key={i} x="9" y={12 + i * 9} width="54" height="7.5" rx="1.5" />
      ))}
      {door === 'open' && <rect x="9" y="12" width="54" height="3" rx="1.5" />}
      {door === 'unknown' && (
        <text x="36" y="39" textAnchor="middle">
          ?
        </text>
      )}
    </svg>
  );
}

function Body({ data }: LiveViewProps<RatgdoData>) {
  const other = lastOther(data);
  return (
    <div className={`rg-tile${worthALook(data) ? ' warn' : ''}`}>
      <Door door={data.door} />
      <div className="rg-says">
        <div className="rg-state">
          <span>{WORDS[data.door]}</span>
          <span>{doorDetail(data)}</span>
        </div>
        {other && <span className="rg-other">{other}</span>}
        <span className="rg-foot">{extras(data)}</span>
      </div>
    </div>
  );
}

export const ratgdoView = defineView<RatgdoData>({ summary: ratgdoSummary, warn: worthALook, Body });
