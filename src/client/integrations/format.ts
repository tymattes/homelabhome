// Small formatters any integration's view can use. Kept free of React so tests can read them.

/** 1320 → "22m", 3900 → "1h 5m", 20 → "<1m". */
export function timeLeft(seconds: number | null): string {
  if (seconds == null) return '';
  const m = Math.round(seconds / 60);
  if (m < 1) return '<1m';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
}

/** An ISO date as "today", "yesterday", "3 days ago", "2 weeks ago", "4 months ago", "1 year ago". */
export function ago(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const days = Math.floor((now - t) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  if (days < 730) return '1 year ago';
  return `${Math.floor(days / 365)} years ago`;
}

/** A length of time in its largest unit: 30 → "<1 min", 7300 → "2 h", 432000 → "5 days". */
export function lengthOf(seconds: number): string {
  if (seconds < 60) return '<1 min';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h`;
  const days = Math.floor(seconds / 86_400);
  const [n, unit] = days < 14 ? [days, 'day'] : days < 60 ? [Math.floor(days / 7), 'week'] : days < 730 ? [Math.floor(days / 30), 'month'] : [Math.floor(days / 365), 'year'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** The same, looking back: "just now", "2 h ago", "yesterday", "5 days ago". */
export function lengthAgo(seconds: number): string {
  if (seconds < 60) return 'just now';
  if (seconds >= 86_400 && seconds < 2 * 86_400) return 'yesterday';
  return `${lengthOf(seconds)} ago`;
}

/** 1284 → "1,284", or as the browser's language groups it. */
export function count(n: number): string {
  return n.toLocaleString();
}

/** "+3 more" when a list was cut to fit, else null. */
export function moreLabel(total: number, shown: number): string | null {
  return total > shown ? `+${total - shown} more` : null;
}

/** 20229475534438 → "18.4 TiB", in the units TrueNAS and most tools count in. */
export function bytes(n: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${i && n < 100 ? Number(n.toFixed(1)) : Math.round(n)} ${units[i]}`;
}
