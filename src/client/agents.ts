// The tile for a service's agent on another host ("Also runs on"): what it is called, and
// whether it is up. HomeLabHome never asks an agent itself, as most speak nothing it could
// ask; the app it reports to knows, and says so in its live data.

import { hostnameOf } from '../shared/hosts';
import { slugify } from '../shared/integration';
import type { AlsoOn, Host, LiveData, ServiceView, Status } from '../shared/types';
import { liveViews, type Machine } from './integrations';

/** What a tile says runs there when nobody has said. */
export const AGENT = 'agent';

/** The machines a service's app says it knows, by its own names. None when it doesn't say, or can't be read now. */
export function machinesOf(svc: Pick<ServiceView, 'integration'> | undefined, live: LiveData | undefined): Machine[] {
  const view = svc?.integration && liveViews[svc.integration.type];
  return (live?.ok && view?.machines?.(live.data)) || [];
}

/** The app's machine for a host: the one named for it, else the one that shares the host's name or address. */
export function machineFor(also: Pick<AlsoOn, 'host' | 'machine'>, machines: Machine[], hosts: Host[]): Machine | undefined {
  if (also.machine) return machines.find((m) => m.name === also.machine);
  const address = hostnameOf(hosts.find((h) => h.name === also.host)?.address);
  return machines.find((m) => slugify(m.name) === slugify(also.host)) ?? machines.find((m) => !!address && hostnameOf(m.name) === address);
}

/** Up or not as the app says, and never a guess: with nothing to go by it is not checked. */
export function agentStatus(also: AlsoOn, machines: Machine[], hosts: Host[]): Status {
  const machine = machineFor(also, machines, hosts);
  return !machine ? 'unchecked' : machine.up ? 'up' : 'down';
}
