// Dark or light. Each browser remembers its own choice; dark until one is made. index.html
// puts the saved one on <html> before the first paint, and styles.css holds the colours.

export type Theme = 'dark' | 'light';
const KEY = 'homelabhome-theme';
/** The browser's own bar, in the colour of the top bar (--bar). */
const BAR: Record<Theme, string> = { dark: '#191A21', light: '#ECE9DF' };

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = BAR[theme];
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* storage blocked: the choice lasts until the page is closed */
  }
}
