import { HOURS, type DozzleContainer, type DozzleData } from '../../shared/integrations/dozzle';
import { count, moreLabel } from './format';
import { defineView, type LiveViewProps } from './types';

/** Containers the tile has room for. */
export const ROWS = 2;

const plural = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;
const failing = (d: DozzleData) => d.containers.filter((c) => c.errors > 0);
const away = (d: DozzleData) => d.machines.filter((m) => !m.up);

/** Only a machine out of reach: its errors are missing from the count. Errors themselves are ordinary. */
export function worthALook(d: DozzleData): boolean {
  return away(d).length > 0;
}

function awayWords(d: DozzleData): string {
  const gone = away(d);
  return `${gone.length === 1 ? gone[0].name : `${gone.length} machines`} not answering`;
}

const total = (d: DozzleData) => d.containers.reduce((n, c) => n + c.errors, 0);

export function dozzleSummary(d: DozzleData): string {
  if (worthALook(d)) return awayWords(d);
  const n = total(d);
  return `${n ? plural(n, 'error') : 'no errors'} · ${HOURS} h`;
}

/** The tile's rows: the most errors, or the busiest logs when there are none. */
export function tileRows(d: DozzleData): DozzleContainer[] {
  const errors = failing(d);
  return (errors.length ? errors : d.containers).slice(0, ROWS);
}

/** How long since the last bar with anything in it: "this hour", "3h ago". Bars are whole hours, so no closer than that. */
export function lastSeen(hours: number[]): string {
  const last = hours.findLastIndex((n) => n > 0);
  if (last < 0) return '';
  const back = hours.length - 1 - last;
  return back ? `${back}h ago` : 'this hour';
}

/** "42", or "42+" when the log was too long to count to its start. */
const atLeast = (n: number, c: DozzleContainer) => `${count(n)}${c.partial ? '+' : ''}`;

function Bars({ c }: { c: DozzleContainer }) {
  const most = Math.max(...c.hours, 1);
  return (
    <div className={`dz-bars${c.errors ? '' : ' quiet'}`} aria-hidden="true">
      {c.hours.map((n, i) => (
        // An hour with one error beside one with a thousand still shows.
        <span key={i} className={n ? 'some' : undefined} style={n ? { height: `max(3px, ${(n / most) * 100}%)` } : undefined} />
      ))}
    </div>
  );
}

function Body({ data }: LiveViewProps<DozzleData>) {
  const rows = tileRows(data);
  if (!rows.length) return <div className="dz-none">No containers to count</div>;
  return (
    <div className="dz-tile">
      {rows.map((c, i) => (
        <div key={`${i}-${c.name}`} className="dz-row">
          <span className="dz-name">{c.name}</span>
          <span className="dz-count">{atLeast(c.errors || c.lines, c)}</span>
          <span className="dz-when">{c.errors ? lastSeen(c.hours) : 'lines'}</span>
          <Bars c={c} />
        </div>
      ))}
    </div>
  );
}

function Expanded({ data }: LiveViewProps<DozzleData>) {
  const several = data.machines.length > 1;
  const row = (c: DozzleContainer, i: number) => (
    <div key={`${i}-${c.name}`} className="dz-line">
      <span>{c.name}</span>
      {several && <span className="dz-host">{c.host}</span>}
      {c.errors > 0 && <Bars c={c} />}
      {c.errors > 0 && <span className="dz-count">{atLeast(c.errors, c)}</span>}
      <span className="dz-lines">{`${atLeast(c.lines, c)} ${c.lines === 1 ? 'line' : 'lines'}`}</span>
    </div>
  );
  const errors = failing(data);
  const fine = data.containers.filter((c) => !c.errors);
  return (
    <div className="dz-panel">
      {errors.length > 0 && <span className="dz-head">With errors</span>}
      {errors.map(row)}
      {fine.length > 0 && <span className="dz-head">No errors</span>}
      {fine.map(row)}
      <span className="dz-sum">
        {[
          `Last ${HOURS} hours`,
          plural(data.containers.length + data.unread, 'container') + (several ? ` on ${data.machines.length} machines` : ''),
          data.unread > 0 && `${data.unread} couldn't be counted`,
          worthALook(data) && awayWords(data),
          data.version && `Dozzle ${data.version}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </div>
  );
}

export const dozzleView = defineView<DozzleData>({
  summary: dozzleSummary,
  warn: worthALook,
  more: (d) => moreLabel(failing(d).length, ROWS),
  Body,
  Expanded,
  machines: (d) => d.machines,
});
