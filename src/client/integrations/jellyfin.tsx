import type { JellyfinData, JellyfinStream } from '../../shared/integrations/jellyfin';
import { ago, count, moreLabel, timeLeft } from './format';
import { defineView, type LiveViewProps } from './types';

/** How many streams the 2×1 tile has room for. */
export const TILE_STREAMS = 2;

export function jellyfinSummary(d: JellyfinData): string {
  if (d.streams.length) return `${d.streams.length} playing`;
  return 'nothing playing';
}

/** "+3 more" when streams were cut; "Recent" when idle and there is more than one new item. */
export function jellyfinMore(d: JellyfinData): string | null {
  if (d.streams.length) return moreLabel(d.streams.length, TILE_STREAMS);
  return d.latest.length > 1 ? 'Recent' : null;
}

/** "Transcoding: audio codec not supported · hardware". */
export function transcodeLine(s: JellyfinStream): string | null {
  if (!s.transcode) return null;
  const why = s.transcode.reasons.length ? s.transcode.reasons.join(', ') : 'no reason given';
  const how = s.transcode.hardware == null ? '' : s.transcode.hardware ? ' · hardware' : ' · CPU';
  return `Transcoding: ${why}${how}`;
}

function Bar({ s }: { s: JellyfinStream }) {
  return (
    <div className="jf-bar" role="presentation">
      <div className={s.transcode ? 'transcode' : undefined} style={{ width: `${Math.round(s.progress * 100)}%` }} />
    </div>
  );
}

function Left({ s }: { s: JellyfinStream }) {
  return <span className={`jf-left mono${s.transcode ? ' transcode' : ''}`}>{s.paused ? 'paused' : timeLeft(s.remaining)}</span>;
}

/** The tile: two streams on a line each, or a scan, or the library when nothing plays. */
function Body({ data }: LiveViewProps<JellyfinData>) {
  if (data.streams.length) {
    return (
      <div className="jf-rows">
        {data.streams.slice(0, TILE_STREAMS).map((s) => (
          <div key={s.id} className="jf-row">
            <div className="jf-line">
              <span className="jf-title">{s.episode ? `${s.title} ${s.episode.split(' · ')[0]}` : s.title}</span>
              <span className="jf-who">{s.user}</span>
              <span className="grow" />
              <Left s={s} />
            </div>
            <Bar s={s} />
          </div>
        ))}
      </div>
    );
  }
  if (data.scan) {
    return (
      <div className="jf-rows">
        <div className="jf-row">
          <div className="jf-line">
            <span className="jf-title">Scanning libraries</span>
            <span className="grow" />
            <span className="jf-left mono info">{data.scan.percent}%</span>
          </div>
          <div className="jf-bar" role="presentation">
            <div className="info" style={{ width: `${data.scan.percent}%` }} />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="jf-idle">
      {data.counts && (
        <div className="jf-counts">
          <Count n={data.counts.movies} label="movies" />
          <Count n={data.counts.series} label="shows" />
          <Count n={data.counts.episodes} label="episodes" />
        </div>
      )}
      {data.latest[0] && (
        <span className="jf-foot">
          Last added: {data.latest[0].title}, {ago(data.latest[0].added)}
        </span>
      )}
    </div>
  );
}

function Count({ n, label }: { n: number; label: string }) {
  return (
    <div className="jf-count">
      <span>{count(n)}</span>
      <span>{label}</span>
    </div>
  );
}

function Poster({ refId, image, big }: { refId?: string; image: (ref: string) => string; big?: boolean }) {
  return (
    <div className={`jf-poster${big ? ' big' : ''}`}>{refId && <img src={image(refId)} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} />}</div>
  );
}

/** The panel: every stream in full, a scan if one runs, then what was added lately. */
function Expanded({ data, image }: LiveViewProps<JellyfinData>) {
  return (
    <div className="jf-expanded">
      {data.streams.map((s) => {
        const why = transcodeLine(s);
        return (
          <div key={s.id} className="jf-stream">
            <Poster refId={s.poster} image={image} />
            <div className="jf-stream-text">
              <div className="jf-line">
                <span className="jf-title">{s.title}</span>
                <span className="grow" />
                <Left s={s} />
              </div>
              {s.episode && <span className="jf-sub">{s.episode}</span>}
              <span className="jf-sub">
                {s.user} · {s.device}
              </span>
              <Bar s={s} />
              {why && <span className="jf-why">{why}</span>}
            </div>
          </div>
        );
      })}
      {data.scan && (
        <div className="jf-row">
          <div className="jf-line">
            <span className="jf-title">Scanning libraries</span>
            <span className="grow" />
            <span className="jf-left mono info">{data.scan.percent}%</span>
          </div>
          <div className="jf-bar" role="presentation">
            <div className="info" style={{ width: `${data.scan.percent}%` }} />
          </div>
        </div>
      )}
      {data.latest.length > 0 && (
        <section className="jf-latest" aria-label="Recently added">
          <h3>Recently added</h3>
          <div className="jf-latest-row">
            {data.latest.map((it) => (
              <div key={it.id} className="jf-latest-item">
                <Poster refId={it.poster} image={image} big />
                <span className="jf-latest-title">{it.title}</span>
                <span className="jf-sub">{ago(it.added)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {data.counts && (
        <span className="jf-foot">
          {count(data.counts.movies)} movies · {count(data.counts.series)} shows · {count(data.counts.episodes)} episodes
          {data.version && ` · Jellyfin ${data.version}`}
        </span>
      )}
    </div>
  );
}

export const jellyfinView = defineView<JellyfinData>({
  summary: jellyfinSummary,
  more: jellyfinMore,
  Body,
  Expanded,
});
