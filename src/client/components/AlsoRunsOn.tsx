import { hostRows, type Place } from '../../shared/hosts';
import type { AlsoOn, Host } from '../../shared/types';
import { AGENT, machineFor } from '../agents';
import type { Machine } from '../integrations';
import { CloseIcon, PlusIcon } from './icons';

interface Props {
  also: AlsoOn[];
  onChange: (also: AlsoOn[]) => void;
  hosts: Host[];
  /** Where the service itself is, which isn't offered. */
  own: Place;
  machines: Machine[];
  /** Whether the service has a page, which is what those tiles open. */
  opens: boolean;
}

/** The service form's other hosts: a line each, with what runs there and, where the app knows its machines, which one it is. */
export function AlsoRunsOn({ also, onChange, hosts, own, machines, opens }: Props) {
  const change = (i: number, to: Partial<AlsoOn>) => onChange(also.map((a, at) => (at === i ? { ...a, ...to } : a)));
  const rows = hostRows(hosts);
  const free = rows.filter((r) => !(own.at === 'host' && own.name === r.host.name) && !also.some((a) => a.host === r.host.name));
  return (
    <fieldset className="also">
      <legend>Also runs on (optional)</legend>
      {also.map((a, i) => {
        const matched = machineFor({ host: a.host }, machines, hosts);
        const offered = rows.filter((r) => r.host.name === a.host || free.includes(r));
        return (
          <div className="also-row" key={i}>
            {/* On another host its place among the tiles, and the app's name for the machine, mean nothing. */}
            <select className="input" aria-label="Other host" value={a.host} onChange={(e) => onChange(also.map((x, at) => (at === i ? { host: e.target.value, ...(x.as ? { as: x.as } : {}) } : x)))}>
              {!a.host && <option value="">Pick a host…</option>}
              {offered.map((r) => (
                <option key={r.host.name} value={r.host.name}>
                  {r.path.join(' › ')}
                </option>
              ))}
              {a.host && !hosts.some((h) => h.name === a.host) && <option value={a.host}>{a.host} (no such host)</option>}
            </select>
            <input className="input" type="text" aria-label={`What runs on ${a.host || 'it'}`} value={a.as ?? ''} placeholder={AGENT} maxLength={Math.max(24, a.as?.length ?? 0)} autoComplete="off" onChange={(e) => change(i, { as: e.target.value })} />
            <button type="button" className="also-remove" aria-label={`Remove ${a.host || 'this host'}`} title="Remove" onClick={() => onChange(also.filter((_, at) => at !== i))}>
              <CloseIcon />
            </button>
            {a.host && machines.length > 0 && (
              <label className="also-machine">
                <span>Known to the app as</span>
                <select className="input" value={a.machine ?? ''} onChange={(e) => change(i, { machine: e.target.value || undefined })}>
                  <option value="">{matched ? `Automatic: ${matched.name}` : 'Not matched: pick its name'}</option>
                  {machines.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                  {a.machine && !machines.some((m) => m.name === a.machine) && <option value={a.machine}>{a.machine} (not there now)</option>}
                </select>
              </label>
            )}
          </div>
        );
      })}
      {free.length > 0 && (
        <button type="button" className="btn-quiet also-add" onClick={() => onChange([...also, { host: '' }])}>
          <PlusIcon />
          Add another host
        </button>
      )}
      <span className="help">
        <b>Extra tiles in Hosts only.</b> For an agent or helper on another machine: it gets a small tile there{opens ? ' that opens this service' : ''}. Categories keeps the one tile.
      </span>
    </fieldset>
  );
}
