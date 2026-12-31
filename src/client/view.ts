// Which view of the board is open: Apps (`categories`, its older name) or Hosts. Each browser remembers its own choice.

export type View = 'categories' | 'hosts';
/** What each view shows: the switch's tooltips, and the line under it on a phone. */
export const VIEW_NOTE: Record<View, string> = { categories: 'What you can open', hosts: 'Every service, by host' };

const KEY = 'homelabhome-view';

export function savedView(): View {
  try {
    return localStorage.getItem(KEY) === 'hosts' ? 'hosts' : 'categories';
  } catch {
    return 'categories'; // storage blocked: the choice lasts until the page is closed
  }
}

export function saveView(view: View) {
  try {
    localStorage.setItem(KEY, view);
  } catch {
    /* as above */
  }
}
