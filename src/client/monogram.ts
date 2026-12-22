// The tinted monogram a tile falls back to when no logo is found (V1Board's `tint`).
// Theme variables (styles.css), so it follows light and dark.
const TINTS = [
  { bg: 'var(--info-tint)', fg: 'var(--info)' }, // cyan
  { bg: 'var(--mono-purple-tint)', fg: 'var(--primary)' }, // purple
  { bg: 'var(--good-tint)', fg: 'var(--good)' }, // green
  { bg: 'var(--warn-tint)', fg: 'var(--warn)' }, // orange
  { bg: 'var(--yellow-tint)', fg: 'var(--yellow)' }, // yellow
  { bg: 'var(--bad-tint)', fg: 'var(--bad-text)' }, // red
  { bg: 'var(--pink-tint)', fg: 'var(--pink)' }, // pink
  { bg: 'var(--float)', fg: 'var(--text-2)' }, // grey
];

/** "Home Assistant" → HA, "TrueNAS" → TN, "ratgdo" → RA. The tint follows the name, so it is stable. */
export function monogramOf(name: string): { mark: string; bg: string; fg: string } {
  const words = name.split(/[\s\-_./]+/).filter((w) => /[a-z]/i.test(w));
  let mark: string;
  if (words.length >= 2) mark = words[0][0] + words[1][0];
  else {
    const w = words[0] ?? (name.trim() || '?');
    const caps = w.match(/[A-Z]/g);
    mark = caps && caps.length >= 2 ? caps[0] + caps[1] : w.slice(0, 2);
  }
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { mark: mark.toUpperCase(), ...TINTS[h % TINTS.length] };
}
