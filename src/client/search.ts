// Searching the board: which services a query leaves on it, in either view.

import { hostRows, placeName, placeOf, withAgents } from '../shared/hosts';
import { AGENT } from './agents';
import { NO_PAGE } from './components/Tile';
import type { BoardView, ServiceView } from '../shared/types';

/** An address as it is searched: without its scheme, which nearly every service shares, or a closing slash. */
const bare = (address: string) => address.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/+$/, '');

/** The query's words, lower case. An address pasted whole is searched as `bare` leaves it. */
export function wordsOf(query: string): string[] {
  return query.toLowerCase().split(/\s+/).map(bare).filter(Boolean);
}

/**
 * The ids of the services that match, or null when there is nothing to search for. Every
 * word has to be somewhere in what the board knows of a service: its name, its section, its
 * addresses, or the host it runs on (name, address, detail) and whatever that host is inside.
 * A host it also runs on counts too. The agent's tile there is in the set by its own id, when
 * what is known of that tile matches; its service then always is as well.
 */
export function searchBoard(board: BoardView, query: string): Set<string> | null {
  const words = wordsOf(query);
  if (!words.length) return null;

  const hosts = board.hosts ?? [];
  const textOfHost = new Map(
    hostRows(hosts).map((r) => [
      r.host.name,
      r.path.flatMap((name) => {
        const h = hosts.find((x) => x.name === name)!;
        return [h.name, h.address && bare(h.address), h.detail];
      }),
    ]),
  );

  const found = new Set<string>();
  for (const section of board.sections)
    for (const svc of section.services) {
      const agents = withAgents([svc], hosts).slice(1);
      const textOf = (v: ServiceView) => {
        const place = placeOf(v, hosts);
        // With no hosts there is no Hosts view to say Unplaced in.
        const on = place.at === 'host' ? textOfHost.get(place.name)! : hosts.length ? [placeName(place)] : [];
        return [...on, v.agent && (v.agent.as ?? AGENT)];
      };
      const matches = (...on: (string | undefined)[]) => {
        // A line break between parts, so that no word matches across two of them.
        const text = [svc.name, section.name, bare(svc.url), svc.direct && bare(svc.direct), svc.page === false && NO_PAGE, ...on].filter(Boolean).join('\n').toLowerCase();
        return words.every((w) => text.includes(w));
      };
      if (matches(...textOf(svc), ...agents.flatMap(textOf))) found.add(svc.id);
      for (const a of agents) if (matches(...textOf(a))) found.add(a.id);
    }
  return found;
}

/** `text` cut where the query's words start and end, for marking them. The pieces join back into `text`. */
export function markWords(text: string, query: string): { text: string; hit: boolean }[] {
  const lower = text.toLowerCase();
  // Lower case can change a string's length (İ); the places found would then be wrong.
  if (lower.length !== text.length) return [{ text, hit: false }];
  const hit = Array.from(text, () => false);
  for (const w of wordsOf(query)) for (let at = lower.indexOf(w); at >= 0; at = lower.indexOf(w, at + 1)) hit.fill(true, at, at + w.length);
  const pieces: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = pieces[pieces.length - 1];
    if (last && last.hit === hit[i]) last.text += text[i];
    else pieces.push({ text: text[i], hit: hit[i] });
  }
  return pieces;
}
