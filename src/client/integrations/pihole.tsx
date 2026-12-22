import type { PiholeData, PiholeTop } from '../../shared/integrations/pihole';
import { ExpandButton } from '../components/ExpandButton';
import { count, timeLeft } from './format';
import { defineView, type LiveViewProps } from './types';

const HEADER = { enabled: 'blocking on', disabled: 'blocking off', failed: 'blocking failed', unknown: 'blocking unknown' };

export function piholeSummary(d: PiholeData): string {
  return HEADER[d.blocking] ?? HEADER.unknown;
}

/** What the tile leads with when Pi-hole isn't blocking, or can't say; null when all is well. */
export function notBlocking(d: PiholeData): { word: string; why: string } | null {
  if (d.blocking === 'enabled') return null;
  if (d.blocking === 'disabled') return { word: 'Not blocking', why: d.timer == null ? 'until turned back on' : `back on in ${timeLeft(d.timer)}` };
  return { word: 'Not sure', why: d.blocking === 'failed' ? 'blocking failed to start' : "Pi-hole doesn't know" };
}

/** 31.4 → "31%", and a little is never "0%". */
export function percentWords(p: number): string {
  return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
}

function Count({ n, label, warn }: { n: string; label: string; warn?: boolean }) {
  return (
    <div className={`ph-count${warn ? ' warn' : ''}`}>
      <span>{n}</span>
      <span>{label}</span>
    </div>
  );
}

function Bar({ share, off }: { share: number; off?: boolean }) {
  return (
    <div className={`ph-bar${off ? ' off' : ''}`} role="presentation">
      <div style={{ width: `${Math.min(100, Math.max(0, share))}%` }} />
    </div>
  );
}

function Body({ data, expand }: LiveViewProps<PiholeData>) {
  const off = notBlocking(data);
  return (
    <div className="ph-tile">
      <div className="ph-counts">
        {off && <Count n={off.word} label={off.why} warn />}
        <Count n={percentWords(data.percent)} label="blocked" />
        <Count n={count(data.queries)} label="queries, 24 h" />
        {!off && <Count n={count(data.blocked)} label="blocked, 24 h" />}
      </div>
      <Bar share={data.percent} off={!!off} />
      <div className="ph-foot">{expand && data.topBlocked.length + data.topClients.length > 0 && <ExpandButton onClick={expand}>Top domains and clients</ExpandButton>}</div>
    </div>
  );
}

function Top({ title, items }: { title: string; items: PiholeTop[] }) {
  if (!items.length) return null;
  return (
    <section className="ph-top" aria-label={title}>
      <h3>{title}</h3>
      {items.map((it, i) => (
        <div key={i} className="ph-row">
          <div className="ph-line">
            <span className="ph-name">{it.name}</span>
            <span className="ph-n mono">{count(it.count)}</span>
          </div>
          <Bar share={(100 * it.count) / (items[0].count || 1)} />
        </div>
      ))}
    </section>
  );
}

function Expanded({ data }: LiveViewProps<PiholeData>) {
  return (
    <div className="ph-panel">
      <Top title="Top blocked domains" items={data.topBlocked} />
      <Top title="Top clients" items={data.topClients} />
      <span className="ph-sum">
        {count(data.blocked)} of {count(data.queries)} queries blocked in 24 h{data.version && ` · Pi-hole ${data.version}`}
      </span>
    </div>
  );
}

export const piholeView = defineView<PiholeData>({
  summary: piholeSummary,
  warn: (d) => d.blocking !== 'enabled',
  Body,
  Expanded,
});
