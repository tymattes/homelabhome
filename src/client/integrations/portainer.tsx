import type { PortainerContainer, PortainerData, PortainerEnvironment } from '../../shared/integrations/portainer';
import { ExpandButton } from '../components/ExpandButton';
import { lengthOf, lengthAgo } from './format';
import { defineView, type LiveViewProps } from './types';

/** Rows on the tile, and on one too low for them all (styles.css hides the last there). */
export const ROWS = 3;
export const LOW_ROWS = 2;
const PANEL_CHANGES = 5;

export interface Problem {
  name: string;
  /** Where it is, and since when if it is over. */
  detail: string;
  reason: string;
  tone: 'warn' | 'bad';
}

export interface Change {
  name: string;
  detail: string;
  /** "created 2 h ago" */
  when: string;
}

const placed = (d: PortainerData) => d.environments.flatMap((e) => e.containers.map((c) => ({ c, env: d.environments.length > 1 ? e.name : '' })));
/** Its environment, when there are several, and its stack, unless that is only its own name again. */
const where = (c: PortainerContainer, env: string) => [env, c.stack === c.name ? '' : c.stack].filter(Boolean);
const byAge = (a: { c: PortainerContainer }, b: { c: PortainerContainer }) => (a.c.age ?? Infinity) - (b.c.age ?? Infinity);
const over = (c: PortainerContainer) => c.state === 'exited' || c.state === 'dead';

/** What wants a look: environments that don't answer, then containers, the latest first. */
export function problems(d: PortainerData): Problem[] {
  const gone = d.environments.filter((e) => !e.reachable).map((e): Problem => ({ name: e.name, detail: 'environment', reason: 'unreachable', tone: 'warn' }));
  const found = placed(d)
    .filter((x) => x.c.problem)
    .sort(byAge)
    // still going wrong before what has already stopped
    .sort((a, b) => Number(over(a.c)) - Number(over(b.c)));
  return [
    ...gone,
    ...found.map(({ c, env }) => ({ name: c.name, detail: [...where(c, env), ...(over(c) && c.age !== null ? [lengthAgo(c.age)] : [])].join(' · '), ...c.problem! })),
  ];
}

/** What started or stopped last, whatever its age. Containers of one stack that did so together are one. */
export function changes(d: PortainerData): Change[] {
  const together = new Map<string, { c: PortainerContainer; env: string; n: number; when: string }>();
  for (const { c, env } of placed(d).sort(byAge)) {
    if (c.problem || c.age === null) continue;
    const word = c.state === 'stopped' ? 'stopped' : c.made ? 'created' : 'started';
    const when = `${word} ${lengthAgo(c.age)}`;
    const key = JSON.stringify(c.stack ? [env, c.stack, when] : [env, c.stack, when, c.name]);
    const seen = together.get(key);
    if (seen) seen.n++;
    else together.set(key, { c, env, n: 1, when });
  }
  return [...together.values()].map(({ c, env, n, when }) =>
    n > 1 ? { name: c.stack, detail: [env, `${n} containers`].filter(Boolean).join(' · '), when } : { name: c.name, detail: where(c, env).join(' · '), when },
  );
}

export function tally(containers: PortainerContainer[]) {
  const problem = containers.filter((c) => c.problem).length;
  const running = containers.filter((c) => c.state === 'running').length;
  return { running, stopped: containers.length - running - problem, problem };
}

/** Containers there are, but that Portainer leaves out for this token's user. */
const unseen = (d: PortainerData) => d.environments.reduce((n, e) => n + e.hidden, 0);
/** It sees none of them: the token's user has the environment, but no container in it. */
const blind = (d: PortainerData) => unseen(d) > 0 && d.environments.every((e) => !e.containers.length);

export function portainerSummary(d: PortainerData): string {
  const gone = d.environments.filter((e) => !e.reachable);
  if (gone.length) return gone.length === 1 ? `${gone[0].name} unreachable` : `${gone.length} unreachable`;
  const n = problems(d).length;
  if (n) return `${n} want${n === 1 ? 's' : ''} a look`;
  // "all well" would vouch for what it can't see
  return unseen(d) ? `${unseen(d)} hidden` : 'all well';
}

export interface Group {
  name: string;
  containers: PortainerContainer[];
}

/** An environment's containers by stack, those in trouble first. Stacks of one are gathered at the end. */
export function stacksOf(e: PortainerEnvironment): Group[] {
  const byName = new Map<string, PortainerContainer[]>();
  for (const c of e.containers) byName.set(c.stack, [...(byName.get(c.stack) ?? []), c]);
  const sorted = (list: PortainerContainer[]) => [...list].sort((a, b) => Number(!!b.problem) - Number(!!a.problem) || a.name.localeCompare(b.name));
  const groups = [...byName].filter(([stack, list]) => stack && list.length > 1).map(([name, list]): Group => ({ name, containers: sorted(list) }));
  groups.sort((a, b) => Number(!!b.containers[0].problem) - Number(!!a.containers[0].problem) || a.name.localeCompare(b.name));
  const single = [...byName].filter(([stack, list]) => !stack || list.length === 1).flatMap(([, list]) => list);
  return single.length ? [...groups, { name: groups.length ? 'Single containers' : 'Containers', containers: sorted(single) }] : groups;
}

function ProblemRow({ p }: { p: Problem }) {
  return (
    <div className="pt-row">
      <span className="pt-name">{p.name}</span>
      <span className="pt-detail">{p.detail}</span>
      <span className={`pt-why ${p.tone}`}>{p.reason}</span>
    </div>
  );
}

function ChangeRow({ c }: { c: Change }) {
  return (
    <div className="pt-row">
      <span className="pt-name">{c.name}</span>
      <span className="pt-detail">{c.detail}</span>
      <span className="pt-when">{c.when}</span>
    </div>
  );
}

function Body({ data, expand }: LiveViewProps<PortainerData>) {
  const wrong = problems(data);
  if (blind(data) && !wrong.length)
    return (
      <div className="pt-none">
        <span>This token can't see any containers</span>
        <span>In Portainer, give its user access to them, or use an administrator's token.</span>
      </div>
    );
  const all = data.environments.flatMap((e) => e.containers);
  const { running, stopped } = tally(all);
  const label = (rows: number) => (wrong.length > rows ? `+${wrong.length - rows} more` : `All ${all.length}`);
  return (
    <div className="pt-tile">
      <div className="pt-rows">
        {wrong.slice(0, ROWS).map((p, i) => (
          <ProblemRow key={i} p={p} />
        ))}
        {changes(data)
          .slice(0, Math.max(0, ROWS - wrong.length))
          .map((c, i) => (
            <ChangeRow key={`c${i}`} c={c} />
          ))}
      </div>
      <div className="pt-foot">
        {expand && (
          <ExpandButton onClick={expand}>
            <span className="pt-high">{label(ROWS)}</span>
            <span className="pt-low">{label(LOW_ROWS)}</span>
          </ExpandButton>
        )}
        <span className="pt-counts">
          {running} running{stopped > 0 && <span className="pt-stopped"> · {stopped} stopped</span>}
        </span>
      </div>
    </div>
  );
}

function countWords(containers: PortainerContainer[]): string {
  const { running, stopped } = tally(containers);
  return [running && `${running} running`, stopped && `${stopped} stopped`].filter(Boolean).join(', ');
}

function Stacks({ groups }: { groups: Group[] }) {
  return groups.map((g) => (
    <section key={g.name} className="pt-stack" aria-label={g.name}>
      <div className="pt-title">
        <h3>{g.name}</h3>
        <span>{countWords(g.containers)}</span>
      </div>
      <div className="pt-grid">
        {g.containers.map((c, i) => (
          <div key={i} className="pt-item">
            <span>{c.name}</span>
            <span className={c.problem?.tone}>{c.state === 'running' ? c.age !== null && lengthOf(c.age) : c.state === 'created' ? 'not started' : c.state}</span>
          </div>
        ))}
      </div>
    </section>
  ));
}

function Expanded({ data }: LiveViewProps<PortainerData>) {
  const wrong = problems(data);
  const latest = changes(data).slice(0, PANEL_CHANGES);
  const several = data.environments.length > 1;
  const total = data.environments.reduce((n, e) => n + e.containers.length, 0);
  const hidden = unseen(data);
  return (
    <div className="pt-panel">
      {wrong.length > 0 && (
        <section className="pt-stack" aria-label="Want a look">
          <h3>Want a look</h3>
          {wrong.map((p, i) => (
            <ProblemRow key={i} p={p} />
          ))}
        </section>
      )}
      {latest.length > 0 && (
        <section className="pt-stack" aria-label="Latest changes">
          <h3>Latest changes</h3>
          {latest.map((c, i) => (
            <ChangeRow key={i} c={c} />
          ))}
        </section>
      )}
      {[...data.environments].sort((a, b) => Number(a.reachable) - Number(b.reachable)).map((e, i) =>
        several ? (
          <section key={i} className="pt-env" aria-label={e.name}>
            <div className="pt-title">
              <h2>{e.name}</h2>
              {e.reachable ? <span>{countWords(e.containers)}</span> : <span className="pt-why warn">unreachable</span>}
            </div>
            <Stacks groups={stacksOf(e)} />
          </section>
        ) : (
          <Stacks key={i} groups={stacksOf(e)} />
        ),
      )}
      <span className="pt-sum">
        {total} container{total === 1 ? '' : 's'}
        {!several && ` on ${data.environments[0].name}`}
        {data.version && ` · Portainer ${data.version}`}
        {hidden > 0 && <span className="warn"> · {hidden} more this token can't see</span>}
      </span>
    </div>
  );
}

export const portainerView = defineView<PortainerData>({
  summary: portainerSummary,
  warn: (d) => problems(d).length > 0 || blind(d),
  Body,
  Expanded,
  machines: (d) => d.environments.map((e) => ({ name: e.name, up: e.reachable })),
});
