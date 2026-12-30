// Enter in the search field: which tile it opens. That tile is outlined, so it is never a surprise.

import { useEffect, useState } from 'react';
import { wordsOf } from './search';

/** The best of the names for a query: one that starts with it, then one with it in it, then the first. -1 with none. */
export function bestMatch(names: string[], query: string): number {
  const typed = wordsOf(query).join(' ');
  if (!names.length || !typed) return -1;
  const rank = names.map((n): number => {
    const name = n.toLowerCase();
    return name.startsWith(typed) ? 0 : name.includes(typed) ? 1 : 2;
  });
  return rank.indexOf(Math.min(...rank));
}

/** A tile's own link: a plain one is all link, the others have it laid under what they show. */
const LINKS = '.board [data-opens]';

/**
 * Marks the tile Enter would open while there is a query, and returns its name. It goes by the
 * page, as only that has the tiles in the order they are seen: the columns are worked out from
 * the window. So it looks again whenever tiles come or go.
 */
export function useEnterTarget(query: string | null): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (query === null) return setName(null);
    let marked: HTMLElement | undefined;
    const mark = () => {
      const links = [...document.querySelectorAll<HTMLElement>(LINKS)];
      const target = links[bestMatch(links.map((l) => l.dataset.opens!), query)];
      if (target !== marked) marked?.removeAttribute('data-enter');
      target?.setAttribute('data-enter', '');
      marked = target;
      setName(target?.dataset.opens ?? null);
    };
    mark();
    // Only what is added and removed, so marking one doesn't set it off again.
    const drawn = new MutationObserver(mark);
    drawn.observe(document.body, { childList: true, subtree: true });
    return () => {
      drawn.disconnect();
      marked?.removeAttribute('data-enter');
    };
  }, [query]);
  return name;
}

export const openEnterTarget = () => document.querySelector<HTMLElement>(`${LINKS}[data-enter]`)?.click();
