import type { DeviceGroup, UnifiData, UnifiDevice } from '../../shared/integrations/unifi';
import { ExpandButton } from '../components/ExpandButton';
import { count, lengthOf } from './format';
import { defineView, type LiveViewProps } from './types';

/** Problems named on the tile, and on one too low for them all (styles.css hides the last there). */
export const ROWS = 2;
export const LOW_ROWS = 1;

type Tone = 'bad' | 'warn' | 'quiet';
export interface Problem {
  name: string;
  detail: string;
  state: string;
  tone: Tone;
}

const TONES: Record<DeviceGroup, Tone> = { offline: 'bad', trouble: 'warn', updating: 'quiet', online: 'quiet' };
const those = (d: UnifiData, group: DeviceGroup) => d.devices.filter((x) => x.group === group);
const some = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;

/** The internet first, as nothing else matters as much, then devices offline, then those in trouble. */
export function problems(d: UnifiData): Problem[] {
  return [
    ...(d.internet && !d.internet.up ? [{ name: 'Internet', detail: 'no connection', state: 'down', tone: 'bad' as const }] : []),
    ...[...those(d, 'offline'), ...those(d, 'trouble')].map((x) => ({ name: x.name, detail: x.model, state: x.state, tone: TONES[x.group] })),
  ];
}

export function unifiSummary(d: UnifiData): string {
  const n = problems(d).length;
  const offline = those(d, 'offline').length;
  if (n && n === offline) return `${count(n)} offline`;
  if (n === 1 && d.internet?.up === false) return 'internet down';
  if (n) return `${count(n)} want${n === 1 ? 's' : ''} a look`;
  if (!d.devices.length) return 'no devices';
  return d.devices.every((x) => x.group === 'online') ? 'all online' : 'none offline';
}

/** The button's words where `rows` problems fit. */
export function buttonLabel(d: UnifiData, rows: number): string {
  const n = problems(d).length;
  return n > rows ? `+${count(n - rows)} more` : some(d.devices.length, 'device');
}

export const clientWords = ({ clients: c }: UnifiData) => [`${count(c.wireless)} wireless`, `${count(c.wired)} wired`, c.vpn && `${count(c.vpn)} VPN`].filter(Boolean).join(', ');

/** The device most clients are connected through. */
export function busiest(d: UnifiData): UnifiDevice | undefined {
  const [first] = [...d.devices].sort((a, b) => b.clients - a.clients);
  return first?.clients ? first : undefined;
}

/** What stands beside the button: whatever has no row of its own at this height. */
export function footWords(d: UnifiData, low: boolean): string {
  const n = problems(d).length;
  if (low ? n : n >= ROWS) return some(d.clients.total, 'client');
  return d.internet?.up && (low || n) ? 'internet up' : '';
}

function Row({ name, detail, end, tone }: { name: string; detail?: string; end: string; tone?: Tone }) {
  return (
    <div className="uf-row">
      <span className="uf-name">{name}</span>
      <span className="uf-detail">{detail}</span>
      <span className={tone ? `uf-why ${tone}` : 'uf-end'}>{end}</span>
    </div>
  );
}

function Split({ clients: c }: UnifiData) {
  return (
    <div className="uf-bar" aria-hidden="true">
      {(['wireless', 'wired', 'vpn'] as const).map((k) => c[k] > 0 && <div key={k} className={k} style={{ flexGrow: c[k] }} />)}
    </div>
  );
}

/** A number for every state, whatever it is. */
function Counts({ data }: { data: UnifiData }) {
  return (
    <div className="uf-counts">
      {(['online', 'offline', 'trouble', 'updating'] as const).map((group) => {
        const n = those(data, group).length;
        return (
          <span key={group} className={n ? group : undefined}>
            <b>{count(n)}</b> {group}
          </span>
        );
      })}
    </div>
  );
}

const latency = (d: UnifiData) => (d.internet?.ms ? `${count(Math.round(d.internet.ms))} ms` : '');

function Internet({ data }: { data: UnifiData }) {
  const { internet } = data;
  if (internet) return <Row name="Internet" detail={latency(data)} end={internet.upSeconds ? `up ${lengthOf(internet.upSeconds)}` : 'up'} />;
  const most = busiest(data);
  return most ? <Row name="Busiest" detail={most.name} end={some(most.clients, 'client')} /> : null;
}

function Body({ data, expand }: LiveViewProps<UnifiData>) {
  const wrong = problems(data);
  return (
    <div className="uf-tile">
      <div className={`uf-rows${wrong.length ? ' problem' : ''}`}>
        {wrong.slice(0, ROWS).map((p, i) => (
          <Row key={i} name={p.name} detail={p.detail} end={p.state} tone={p.tone} />
        ))}
        {wrong.length < ROWS && (
          <div className="uf-clients">
            <Row name={some(data.clients.total, 'client')} end={clientWords(data)} />
            <Split {...data} />
          </div>
        )}
        {!wrong.length && (
          <div className="uf-net">
            <Internet data={data} />
          </div>
        )}
        <Counts data={data} />
      </div>
      <div className="uf-foot">
        {expand && (
          <ExpandButton onClick={expand}>
            <span className="uf-high">{buttonLabel(data, ROWS)}</span>
            <span className="uf-low">{buttonLabel(data, LOW_ROWS)}</span>
          </ExpandButton>
        )}
        <span className="uf-foot-end">
          <span className="uf-high">{footWords(data, false)}</span>
          <span className="uf-low">{footWords(data, true)}</span>
        </span>
      </div>
    </div>
  );
}

function Expanded({ data }: LiveViewProps<UnifiData>) {
  const { clients: c, internet } = data;
  return (
    <div className="uf-panel">
      <section aria-label="Devices">
        <h3>Devices · {count(data.devices.length)}</h3>
        <Counts data={data} />
        {data.devices.map((x, i) => (
          <Row
            key={i}
            name={x.name}
            detail={[x.model !== x.name && x.model, x.clients > 0 && some(x.clients, 'client'), x.update && 'update available'].filter(Boolean).join(' · ')}
            end={x.state}
            tone={x.group === 'online' ? undefined : TONES[x.group]}
          />
        ))}
      </section>
      <section aria-label="Clients">
        <h3>Clients · {count(c.total)}</h3>
        <Split {...data} />
        <div className="uf-grid">
          {([['Wireless', c.wireless], ['Wired', c.wired], ['VPN', c.vpn]] as const).map(([word, n]) => (
            <div key={word}>
              <span>{word}</span>
              <span>{count(n)}</span>
            </div>
          ))}
        </div>
      </section>
      <section aria-label="Internet">
        <h3>Internet</h3>
        {!internet && <span className="uf-sum">UniFi doesn't say</span>}
        {internet && (internet.up ? <Row name={internet.upSeconds ? `Up ${lengthOf(internet.upSeconds)}` : 'Up'} detail={latency(data)} end="" /> : <Row name="No connection" end="down" tone="bad" />)}
      </section>
      {data.version && <span className="uf-sum">UniFi Network {data.version}</span>}
    </div>
  );
}

export const unifiView = defineView<UnifiData>({
  summary: unifiSummary,
  warn: (d) => problems(d).length > 0,
  Body,
  Expanded,
});
