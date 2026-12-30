// Apps is what can be opened, so a service with no page is only in Hosts. These take such
// services out of the board for the Apps view, and put them back into what it moved.

import type { Section, SectionView } from './types.js';

type AnySection = Section | SectionView;
const opens = (v: { page?: false }) => v.page !== false;

/**
 * The sections as Apps shows them. One with nothing to open isn't there, unless moves not saved yet
 * emptied it: it had something in `saved`, and stays to drop tiles back into.
 */
export function openable<T extends AnySection>(sections: T[], saved: T[] = []): T[] {
  const had = (name: string) => saved.some((s) => s.name === name && (s.services as { page?: false }[]).some(opens));
  return sections.flatMap((s) => {
    const services = (s.services as { page?: false }[]).filter(opens);
    if (services.length === s.services.length) return [s];
    return services.length || had(s.name) ? [{ ...s, services } as T] : [];
  });
}

/**
 * `moved`, the Apps view's sections after a move, with what it doesn't show from `all` put back.
 * A section whose own services didn't move is as it was, to the order.
 */
export function withUnopened<T extends AnySection>(moved: T[], all: T[]): T[] {
  const ids = (list: { id: string }[]) => list.map((v) => v.id).join('\n');
  const out = moved.map((s) => {
    const was = all.find((a) => a.name === s.name)?.services ?? [];
    const hidden = was.filter((v) => !opens(v));
    if (!hidden.length) return s;
    return { ...s, services: ids(was.filter(opens)) === ids(s.services) ? was : [...s.services, ...hidden] } as T;
  });
  all.forEach((a, i) => {
    if (!moved.some((s) => s.name === a.name)) out.splice(i, 0, a);
  });
  return out;
}
