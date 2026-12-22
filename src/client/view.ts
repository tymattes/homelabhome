// Which way the board is grouped. Each browser remembers its own choice.

export type View = 'categories' | 'hosts';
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
