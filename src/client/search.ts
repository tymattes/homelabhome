// Searching the board: which services a query leaves on it, in either view.

import { hostRows, placeName, placeOf } from '../shared/hosts';
import type { BoardView } from '../shared/types';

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
      const place = placeOf(svc, hosts);
      // With no hosts there is no Hosts view to say Unplaced in.
      const on = place.at === 'host' ? textOfHost.get(place.name)! : hosts.length ? [placeName(place)] : [];
      // A line break between parts, so that no word matches across two of them.
      const text = [svc.name, section.name, bare(svc.url), svc.direct && bare(svc.direct), ...on].filter(Boolean).join('\n').toLowerCase();
      if (words.every((w) => text.includes(w))) found.add(svc.id);
    }
  return found;
}

/** `text` cut where the query's words start and end, for marking them. The pieces join back into `text`. */
export function markWords(text: string, query: string): { text: string; hit: boolean }[] {
  const lower = text.toLowerCase();
  // Lower case can change a string's length (İ); the places found would then be wrong.
  if (lower.length !== text.length) return [{ text, hit: false }];
  const hit = new Array<boolean>(text.length).fill(false);
  for (const w of wordsOf(query)) for (let at = lower.indexOf(w); at >= 0; at = lower.indexOf(w, at + 1)) hit.fill(true, at, at + w.length);
  const pieces: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = pieces[pieces.length - 1];
    if (last && last.hit === hit[i]) last.text += text[i];
    else pieces.push({ text: text[i], hit: hit[i] });
  }
  return pieces;
}
