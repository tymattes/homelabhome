import { agentAddress, hostRows, type Place } from '../../shared/hosts';
import type { AlsoOn, Host } from '../../shared/types';
import { AGENT } from '../agents';
import { CloseIcon, PlusIcon } from './icons';

interface Props {
  also: AlsoOn[];
  onChange: (also: AlsoOn[]) => void;
  hosts: Host[];
  /** Where the service itself is, which isn't offered. */
  own: Place;
  /** Whether the service has a page, which is what those tiles open. */
  opens: boolean;
}

/** The service form's other hosts: a line each, with what runs there and the port that says whether it is up. */
export function AlsoRunsOn({ also, onChange, hosts, own, opens }: Props) {
  const change = (i: number, to: Partial<AlsoOn>) => onChange(also.map((a, at) => (at === i ? { ...a, ...to } : a)));
  const rows = hostRows(hosts);
  const free = rows.filter((r) => !(own.at === 'host' && own.name === r.host.name) && !also.some((a) => a.host === r.host.name));
  return (
    <fieldset className="also">
      <legend>Also runs on (optional)</legend>
      {also.map((a, i) => {
        const offered = rows.filter((r) => r.host.name === a.host || free.includes(r));
        return (
          <div className="also-row" key={i}>
            {/* On another host its place among the tiles means nothing. */}
            <select className="input" aria-label="Other host" value={a.host} onChange={(e) => onChange(also.map((x, at) => (at === i ? { host: e.target.value, as: x.as, port: x.port } : x)))}>
              {!a.host && <option value="">Pick a host…</option>}
              {offered.map((r) => (
                <option key={r.host.name} value={r.host.name}>
                  {r.path.join(' › ')}
                </option>
              ))}
              {a.host && !hosts.some((h) => h.name === a.host) && <option value={a.host}>{a.host} (no such host)</option>}
            </select>
            <input className="input" type="text" aria-label={`What runs on ${a.host || 'it'}`} value={a.as ?? ''} placeholder={AGENT} maxLength={Math.max(24, a.as?.length ?? 0)} autoComplete="off" onChange={(e) => change(i, { as: e.target.value })} />
            <input className="input also-port" type="text" inputMode="numeric" aria-label={`Port to check on ${a.host || 'it'}`} value={a.port ?? ''} placeholder="port" maxLength={5} autoComplete="off" onChange={(e) => change(i, { port: Number(e.target.value.replace(/\D/g, '')) || undefined })} />
            <button type="button" className="also-remove" aria-label={`Remove ${a.host || 'this host'}`} title="Remove" onClick={() => onChange(also.filter((_, at) => at !== i))}>
              <CloseIcon />
            </button>
            {a.port && hosts.some((h) => h.name === a.host) && !agentAddress(a, hosts) && <span className="help also-note">{a.host} has no address, so its port can't be checked until you give it one.</span>}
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
        <b>Extra tiles in Hosts only.</b> For an agent or helper on another machine: it gets a small tile there{opens ? ' that opens this service' : ''}.{opens ? ' Apps keeps the one tile.' : ''} Its dot is green while the port accepts a connection; with no port, it says “not checked”.
      </span>
    </fieldset>
  );
}
