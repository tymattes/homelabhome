import type { HdhrData, HdhrTuner } from '../../shared/integrations/hdhomerun';
import { count, moreLabel } from './format';
import { defineView, type LiveViewProps } from './types';

/** Tuners the tile has room for, side by side. */
export const BOXES = 4;

const inUse = (d: HdhrData) => d.tuners.filter((t) => t.channel).length;

export function hdhrSummary(d: HdhrData): string {
  const n = inUse(d);
  if (!d.tuners.length) return 'no tuners';
  if (!n) return 'all free';
  return n === d.tuners.length ? 'all in use' : `${n} of ${d.tuners.length} in use`;
}

const channels = (d: HdhrData) => d.channels !== null && `${count(d.channels)} channel${d.channels === 1 ? '' : 's'}`;

function Box({ t }: { t: HdhrTuner }) {
  return (
    <div className={`hh-box${t.channel ? ' on' : ''}`}>
      <span>{t.channel?.number ?? 'Free'}</span>
      <span>{t.channel?.name || `Tuner ${t.n}`}</span>
    </div>
  );
}

function Body({ data }: LiveViewProps<HdhrData>) {
  const total = channels(data);
  return (
    <div className="hh-tile">
      <div className="hh-boxes">
        {data.tuners.slice(0, BOXES).map((t) => (
          <Box key={t.n} t={t} />
        ))}
      </div>
      <span className="hh-foot">
        {total}
        {total && data.update && ' · '}
        {data.update && <span className="hh-update">firmware update</span>}
      </span>
    </div>
  );
}

function Expanded({ data }: LiveViewProps<HdhrData>) {
  return (
    <div className="hh-panel">
      {data.tuners.map((t) => (
        <div key={t.n} className="hh-row">
          <span>{t.channel ? `${t.channel.number} ${t.channel.name}` : 'Free'}</span>
          {t.quality !== null && <span>signal quality {t.quality}%</span>}
          <span>Tuner {t.n}</span>
        </div>
      ))}
      <span className="hh-sum">{[channels(data), data.model, data.firmware && `firmware ${data.firmware}${data.update ? ', update available' : ''}`].filter(Boolean).join(' · ')}</span>
    </div>
  );
}

export const hdhomerunView = defineView<HdhrData>({
  summary: hdhrSummary,
  more: (d) => moreLabel(d.tuners.length, BOXES),
  Body,
  Expanded,
});
