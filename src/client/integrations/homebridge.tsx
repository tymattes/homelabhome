import type { BridgeState, HomebridgeBridge, HomebridgeData, HomebridgeUpdate } from '../../shared/integrations/homebridge';
import { moreLabel } from './format';
import { defineView, type LiveViewProps } from './types';

/** Bridges the tile has room for, side by side. */
export const BOXES = 3;

const WORDS: Record<BridgeState, string> = { up: 'Up', starting: 'Starting', down: 'Down', stopped: 'Stopped' };
const RANK: Record<BridgeState, number> = { down: 0, starting: 1, stopped: 2, up: 3 };

const main = (d: HomebridgeData) => d.bridges.find((b) => b.plugin === null);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Problems first, then the main bridge, then the rest as Homebridge lists them. */
export function inOrder(bridges: HomebridgeBridge[]): HomebridgeBridge[] {
  return bridges
    .map((b, i) => ({ b, i }))
    .sort((x, y) => RANK[x.b.state] - RANK[y.b.state] || x.i - y.i)
    .map(({ b }) => b);
}

const childrenDown = (d: HomebridgeData) => d.bridges.filter((b) => b.plugin !== null && b.state === 'down').length;

/** Homebridge not running, or a child bridge down. Starting passes by itself, and stopped was meant. */
export function worthALook(d: HomebridgeData): boolean {
  return main(d)?.state === 'down' || childrenDown(d) > 0;
}

export function homebridgeSummary(d: HomebridgeData): string {
  const m = main(d)?.state;
  if (m === 'down') return 'not running';
  const down = childrenDown(d);
  // Short beside the "+3 more" button, which shares the header.
  if (down) return d.bridges.length > BOXES ? `${down} down` : `${plural(down, 'bridge')} down`;
  if (m === 'starting') return 'starting';
  // A phone's tile has no foot, so the header says what it would.
  if (d.updates.length) return plural(d.updates.length, 'update');
  return 'running';
}

/** "homebridge-hue" → "hue", "@scope/homebridge-ring" → "ring". */
export function shortPlugin(name: string): string {
  return name.replace(/^@[^/]+\//, '').replace(/^homebridge-/, '') || name;
}

/** The line under a box's name: the main bridge's version, or a child's plugin unless that only repeats its name. */
export function boxDetail(b: HomebridgeBridge, version: string): string {
  if (b.plugin === null) return ['main', version].filter(Boolean).join(' · ');
  const plugin = shortPlugin(b.plugin);
  const bare = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  return bare(plugin) === bare(b.name) ? '' : plugin;
}

const OWN = new Set(['Homebridge', 'Homebridge UI', 'Node.js']);

/** "Homebridge, Node.js, 2 plugins": the ones of its own by name, plugins counted. */
export function updateWords(updates: HomebridgeUpdate[]): string {
  const own = updates.filter((u) => OWN.has(u.name)).map((u) => u.name);
  const plugins = updates.length - own.length;
  return [...own, plugins && plural(plugins, 'plugin')].filter(Boolean).join(', ');
}

function Box({ b, version }: { b: HomebridgeBridge; version: string }) {
  const detail = boxDetail(b, version);
  return (
    <div className={`hb-box ${b.state}`}>
      <span>{WORDS[b.state]}</span>
      <span>{b.name}</span>
      <span>{detail}</span>
    </div>
  );
}

function Foot({ data }: { data: HomebridgeData }) {
  const plugins = data.plugins !== null && plural(data.plugins, 'plugin');
  if (main(data)?.state === 'down') return <span className="hb-foot">the UI answers, Homebridge doesn't</span>;
  return (
    <span className="hb-foot">
      {data.updates.length ? <span className="hb-update">{`${plural(data.updates.length, 'update')}: ${updateWords(data.updates)}`}</span> : 'up to date'}
      {plugins && ` · ${plugins}`}
    </span>
  );
}

function Body({ data }: LiveViewProps<HomebridgeData>) {
  return (
    <div className="hb-tile">
      <div className="hb-boxes">
        {inOrder(data.bridges)
          .slice(0, BOXES)
          .map((b, i) => (
            <Box key={`${i}-${b.name}`} b={b} version={data.version} />
          ))}
      </div>
      <Foot data={data} />
    </div>
  );
}

function Expanded({ data }: LiveViewProps<HomebridgeData>) {
  return (
    <div className="hb-panel">
      <span className="hb-head">Bridges</span>
      {inOrder(data.bridges).map((b, i) => (
        <div key={`${i}-${b.name}`} className={`hb-row ${b.state}`}>
          <span>{b.name}</span>
          <span>{b.plugin ?? 'main bridge'}</span>
          <span>{WORDS[b.state].toLowerCase()}</span>
        </div>
      ))}
      {data.updates.length > 0 && <span className="hb-head">Updates</span>}
      {data.updates.map((u) => (
        <div key={u.name} className="hb-row update">
          <span>{u.name}</span>
          <span>{u.installed ? `${u.installed} → ${u.latest}` : u.latest}</span>
        </div>
      ))}
      <span className="hb-sum">
        {[
          data.version && `Homebridge ${data.version}`,
          data.ui && `UI ${data.ui}`,
          data.node && `Node.js ${data.node}`,
          data.plugins !== null && plural(data.plugins, 'plugin'),
          !data.updates.length && 'up to date',
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </div>
  );
}

export const homebridgeView = defineView<HomebridgeData>({
  summary: homebridgeSummary,
  warn: worthALook,
  more: (d) => moreLabel(d.bridges.length, BOXES),
  Body,
  Expanded,
});
