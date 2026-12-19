// The tinted monogram a tile falls back to when no logo is found (V1Board's `tint`).
const TINTS = [
  { bg: '#1E3B44', fg: '#8BE9FD' }, // cyan
  { bg: '#352C4D', fg: '#BD93F9' }, // purple
  { bg: '#24402C', fg: '#50FA7B' }, // green
  { bg: '#3B2E1E', fg: '#FFB86C' }, // orange
  { bg: '#3A3A22', fg: '#F1FA8C' }, // yellow
  { bg: '#3D2129', fg: '#FF6E6E' }, // red
  { bg: '#3E2438', fg: '#FF79C6' }, // pink
  { bg: '#343746', fg: '#C6CBE3' }, // grey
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
