import type { Tone, TruenasAlert, TruenasData, TruenasPool } from '../../shared/integrations/truenas';
import { ExpandButton } from '../components/ExpandButton';
import { bytes, lengthAgo, lengthOf, timeLeft } from './format';
import { defineView, type LiveViewProps } from './types';

/** Rows on the tile, and on one too low for them all (styles.css hides the last there). */
export const ROWS = 3;
export const LOW_ROWS = 2;
/** More pools than this have no room for a bar each. */
const WITH_BARS = 2;

export interface Problem {
  name: string;
  detail: string;
  reason: string;
  tone: Tone;
}

const since = (at: number, now = Date.now()) => Math.max(0, (now - at) / 1000);

/** 0 to 100, or null when TrueNAS didn't say how large it is. */
export function percentUsed(p: TruenasPool): number | null {
  return p.size && p.free !== null ? Math.round((1 - p.free / p.size) * 100) : null;
}

export const room = (p: TruenasPool) => (p.size && p.free !== null ? `${bytes(p.free)} free of ${bytes(p.size)}` : '');
const usedWords = (p: TruenasPool) => (percentUsed(p) === null ? '' : `${percentUsed(p)}% used`);
const fullestFirst = (d: TruenasData) => [...d.pools].sort((a, b) => (percentUsed(b) ?? -1) - (percentUsed(a) ?? -1));

/** What wants a look, the broken before the worrying: pools, then the alerts that aren't about one of them. */
export function problems(d: TruenasData): Problem[] {
  return [
    ...d.pools.filter((p) => p.problem).map((p): Problem => ({ name: p.name, ...p.problem!, detail: p.problem!.detail || room(p) })),
    ...d.alerts.filter((a) => a.tone && !a.pool).map((a): Problem => ({ name: a.text, detail: '', reason: a.level, tone: a.tone! })),
  ].sort((a, b) => Number(b.tone === 'bad') - Number(a.tone === 'bad'));
}

export function truenasSummary(d: TruenasData): string {
  const n = problems(d).length;
  return n ? `${n} want${n === 1 ? 's' : ''} a look` : 'all well';
}

export function scanWords(scan: TruenasPool['scan'], now = Date.now()): string {
  if (!scan) return 'Never scrubbed';
  const word = scan.kind === 'scrub' ? 'Scrub' : 'Resilver';
  if (scan.state === 'running') {
    const left = scan.secondsLeft ? `, about ${timeLeft(scan.secondsLeft)} left` : '';
    return `${word === 'Scrub' ? 'Scrubbing' : 'Resilvering'} now, ${Math.floor(scan.percent)}%${left}`;
  }
  if (scan.state === 'cancelled') return `Last ${word.toLowerCase()} was cancelled`;
  return `${word === 'Scrub' ? 'Scrubbed' : 'Resilvered'}${scan.endedAt ? ` ${lengthAgo(since(scan.endedAt, now))}` : ''}, ${errorWords(scan.errors)}`;
}

const errorWords = (n: number) => (n ? `${n} error${n === 1 ? '' : 's'}` : 'no errors');

/** The button's words where `rows` fit: what is left out, if anything is. */
export function buttonLabel(d: TruenasData, rows: number): string {
  const wrong = problems(d).length;
  if (wrong > rows) return `+${wrong - rows} more`;
  return d.pools.length > rows ? `All ${d.pools.length} pools` : 'Pools and alerts';
}

function ProblemRow({ p }: { p: Problem }) {
  return (
    <div className="tn-row">
      <span className={`tn-name${p.detail ? '' : ' alone'}`}>{p.name}</span>
      {p.detail && <span className="tn-detail">{p.detail}</span>}
      <span className={`tn-why ${p.tone}`}>{p.reason}</span>
    </div>
  );
}

function Bar({ pool }: { pool: TruenasPool }) {
  const used = percentUsed(pool);
  if (used === null) return null;
  return (
    <div className={`tn-bar${pool.problem?.reason.endsWith('full') ? ' warn' : ''}`}>
      <div style={{ width: `${used}%` }} />
    </div>
  );
}

function PoolRow({ pool, bar }: { pool: TruenasPool; bar?: boolean }) {
  return (
    <div className="tn-pool">
      <div className="tn-row">
        <span className="tn-name">{pool.name}</span>
        <span className="tn-detail">{room(pool)}</span>
        <span className="tn-end">{usedWords(pool)}</span>
      </div>
      {bar && <Bar pool={pool} />}
    </div>
  );
}

function LastScan({ scan }: { scan: TruenasPool['scan'] }) {
  if (!scan?.endedAt || scan.state !== 'finished') return <div className="tn-row tn-end">{scanWords(scan)}</div>;
  return (
    <div className="tn-row">
      <span className="tn-name">Last {scan.kind}</span>
      <span className="tn-detail">{errorWords(scan.errors)}</span>
      <span className="tn-end">{lengthAgo(since(scan.endedAt))}</span>
    </div>
  );
}

function Body({ data, expand }: LiveViewProps<TruenasData>) {
  const wrong = problems(data).slice(0, ROWS);
  const well = fullestFirst(data).filter((p) => !p.problem);
  const bars = !wrong.length && well.length <= WITH_BARS;
  return (
    <div className="tn-tile">
      <div className="tn-rows">
        {wrong.map((p, i) => (
          <ProblemRow key={`w${i}`} p={p} />
        ))}
        {well.slice(0, ROWS - wrong.length).map((p) => (
          <PoolRow key={p.name} pool={p} bar={bars} />
        ))}
        {!wrong.length && well.length === 1 && <LastScan scan={well[0].scan} />}
        {!wrong.length && !well.length && <div className="tn-row tn-name">No pools yet</div>}
      </div>
      <div className="tn-foot">
        {expand && (
          <ExpandButton onClick={expand}>
            <span className="tn-high">{buttonLabel(data, ROWS)}</span>
            <span className="tn-low">{buttonLabel(data, LOW_ROWS)}</span>
          </ExpandButton>
        )}
        <span className="tn-up">{data.upSince !== null && `up ${lengthOf(since(data.upSince))}`}</span>
      </div>
    </div>
  );
}

function AlertRow({ a }: { a: TruenasAlert }) {
  return (
    <div className="tn-alert">
      <div>
        <span>{a.text}</span>
        {a.at !== null && <span className="tn-sum">{lengthAgo(since(a.at))}</span>}
      </div>
      <span className={a.tone ? `tn-why ${a.tone}` : 'tn-end'}>{a.level}</span>
    </div>
  );
}

function Expanded({ data }: LiveViewProps<TruenasData>) {
  const byTone = [...data.alerts].sort((a, b) => Number(b.tone === 'bad') - Number(a.tone === 'bad') || (b.at ?? 0) - (a.at ?? 0));
  const wrong = byTone.filter((a) => a.tone);
  const notices = byTone.filter((a) => !a.tone);
  const rank = (p: TruenasPool) => (p.problem?.tone === 'bad' ? 2 : p.problem ? 1 : 0);
  const pools = fullestFirst(data).sort((a, b) => rank(b) - rank(a));
  return (
    <div className="tn-panel">
      {wrong.length > 0 && (
        <section aria-label="Want a look">
          <h3>Want a look</h3>
          {wrong.map((a, i) => (
            <AlertRow key={i} a={a} />
          ))}
        </section>
      )}
      <section aria-label="Pools">
        <h3>Pools</h3>
        {!pools.length && <span className="tn-sum">No pools yet</span>}
        {pools.map((p) => (
          <div key={p.name} className="tn-pool">
            <div className="tn-row">
              <span className="tn-name">{p.name}</span>
              <span className="tn-detail">{room(p)}</span>
              {p.problem ? <span className={`tn-why ${p.problem.tone}`}>{p.problem.reason}</span> : <span className="tn-end">{usedWords(p)}</span>}
            </div>
            <Bar pool={p} />
            {p.disks.map((disk, i) => (
              <span key={i} className={`tn-disk ${p.problem?.tone ?? ''}`}>
                {disk}
              </span>
            ))}
            <span className="tn-sum">{scanWords(p.scan)}</span>
          </div>
        ))}
      </section>
      {notices.length > 0 && (
        <section aria-label="Notices">
          <h3>Notices</h3>
          {notices.map((a, i) => (
            <AlertRow key={i} a={a} />
          ))}
        </section>
      )}
      <span className="tn-sum">{[data.version && `TrueNAS ${data.version}`, data.upSince !== null && `up ${lengthOf(since(data.upSince))}`].filter(Boolean).join(' · ')}</span>
    </div>
  );
}

export const truenasView = defineView<TruenasData>({
  summary: truenasSummary,
  warn: (d) => problems(d).length > 0,
  Body,
  Expanded,
});
