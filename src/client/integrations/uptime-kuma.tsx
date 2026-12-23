import type { KumaData, KumaMonitor, MonitorState } from '../../shared/integrations/uptime-kuma';
import { ExpandButton } from '../components/ExpandButton';
import { count } from './format';
import { defineView, type LiveViewProps } from './types';

/** Monitors that are down named on the tile, and on one too low for them all (styles.css hides the last there). */
export const ROWS = 2;
export const LOW_ROWS = 1;
/** More monitors than this are too thin to draw one by one. */
const EACH = 60;

const STATES: MonitorState[] = ['down', 'pending', 'maintenance', 'up'];
const WORDS: Record<MonitorState, string> = { down: 'Down', pending: 'Pending', maintenance: 'Maintenance', up: 'Up' };

const those = (d: KumaData, state: MonitorState) => d.monitors.filter((m) => m.state === state);

export function kumaSummary(d: KumaData): string {
  const down = those(d, 'down').length;
  if (!d.monitors.length) return 'none active';
  if (down) return `${count(down)} down`;
  return d.monitors.every((m) => m.state === 'up') ? 'all up' : 'none down';
}

/** The button's words where `rows` fit. Never "all": Kuma doesn't say how many are paused. */
export function buttonLabel(d: KumaData, rows: number): string {
  const down = those(d, 'down').length;
  if (down > rows) return `+${count(down - rows)} more`;
  return `${count(d.monitors.length)} monitor${d.monitors.length === 1 ? '' : 's'}`;
}

/** Its name, and what kind of check it is when another has the same name. */
export function nameAmong(m: KumaMonitor, all: KumaMonitor[]): string {
  return m.type && all.some((o) => o !== m && o.name === m.name) ? `${m.name} · ${m.type}` : m.name;
}

const time = (m: KumaMonitor) => (m.ms === null ? '' : `${count(m.ms)} ms`);

/** A number for every state, whatever it is. */
function Counts({ data }: { data: KumaData }) {
  return (
    <div className="uk-counts">
      {(['up', 'down', 'pending', 'maintenance'] as const).map((state) => {
        const n = those(data, state).length;
        return (
          <span key={state} className={n ? state : undefined}>
            <b>{count(n)}</b> {state === 'maintenance' ? <Maintenance /> : state}
          </span>
        );
      })}
    </div>
  );
}

const Maintenance = () => (
  <>
    <span className="uk-wide">maintenance</span>
    <span className="uk-narrow" title="maintenance">
      maint.
    </span>
  </>
);

/** One bar a monitor, or one a state when there are too many. The numbers under it say the same in words. */
function Bars({ data }: { data: KumaData }) {
  const n = data.monitors.length;
  return (
    <div className={`uk-bars${n > EACH / 2 ? ' tight' : ''}`} aria-hidden="true">
      {n > EACH
        ? STATES.map((s) => ({ s, n: those(data, s).length })).map((g) => g.n > 0 && <div key={g.s} className={g.s} style={{ flexGrow: g.n }} />)
        : data.monitors.map((m, i) => <div key={i} className={m.state} />)}
    </div>
  );
}

function Row({ m }: { m: KumaMonitor }) {
  return (
    <div className="uk-row">
      <span className="uk-name">{m.name}</span>
      <span className="uk-detail">{[m.type, time(m)].filter(Boolean).join(' · ')}</span>
      <span className={`uk-state ${m.state}`}>{m.state}</span>
    </div>
  );
}

function Body({ data, expand }: LiveViewProps<KumaData>) {
  const down = those(data, 'down');
  const none = !data.monitors.length;
  return (
    <div className="uk-tile">
      <div className={`uk-rows${down.length ? ' problem' : ''}`}>
        {down.slice(0, ROWS).map((m, i) => (
          <Row key={i} m={m} />
        ))}
        {none && (
          <div className="uk-none">
            <span>No active monitors</span>
            <span>Add one in Uptime Kuma, or resume a paused one.</span>
          </div>
        )}
        {!none && down.length < ROWS && <Bars data={data} />}
        <Counts data={data} />
      </div>
      <div className="uk-foot">
        {expand && !none && (
          <ExpandButton onClick={expand}>
            <span className="uk-high">{buttonLabel(data, ROWS)}</span>
            <span className="uk-low">{buttonLabel(data, LOW_ROWS)}</span>
          </ExpandButton>
        )}
      </div>
    </div>
  );
}

function Expanded({ data }: LiveViewProps<KumaData>) {
  return (
    <div className="uk-panel">
      <Counts data={data} />
      {STATES.map((state) => {
        const some = those(data, state);
        if (!some.length) return null;
        return (
          <section key={state} aria-label={WORDS[state]}>
            <h3>
              {WORDS[state]} · {count(some.length)}
            </h3>
            {state === 'up' ? (
              <div className="uk-grid">
                {some.map((m, i) => (
                  <div key={i} className="uk-item">
                    <span>{nameAmong(m, data.monitors)}</span>
                    <span>{time(m)}</span>
                  </div>
                ))}
              </div>
            ) : (
              some.map((m, i) => <Row key={i} m={m} />)
            )}
          </section>
        );
      })}
      <span className="uk-sum">{[data.version && `Uptime Kuma ${data.version}`, "paused monitors aren't listed"].filter(Boolean).join(' · ')}</span>
    </div>
  );
}

export const uptimeKumaView = defineView<KumaData>({
  summary: kumaSummary,
  warn: (d) => those(d, 'down').length > 0,
  Body,
  Expanded,
});
