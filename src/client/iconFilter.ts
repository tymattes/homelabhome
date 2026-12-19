export const MAX_SHOWN = 60;

/** Names starting with the query first, then names containing it. */
export function filterIcons(all: string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return all.slice(0, MAX_SHOWN);
  const starts: string[] = [];
  const contains: string[] = [];
  for (const n of all) {
    if (n.startsWith(q)) starts.push(n);
    else if (n.includes(q)) contains.push(n);
    if (starts.length >= MAX_SHOWN) break;
  }
  return [...starts, ...contains].slice(0, MAX_SHOWN);
}
