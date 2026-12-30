// The tile for a service's agent on another host ("Also runs on"): what it is called, and
// whether it is up, which the server finds out by connecting to its port.

import { agentAddress } from '../shared/hosts';
import type { AlsoOn, CheckResult, Host, Status } from '../shared/types';

/** What a tile says runs there when nobody has said. */
export const AGENT = 'agent';

/** Never a guess: with no port to check, or no address to find it at, it is not checked. */
export function agentStatus(also: AlsoOn, hosts: Host[], results: Record<string, CheckResult>): Status {
  const address = agentAddress(also, hosts);
  if (!address) return 'unchecked';
  const result = results[address];
  return !result ? 'checking' : result === 'down' ? 'down' : 'up';
}
