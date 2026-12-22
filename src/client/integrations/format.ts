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

/** 1284 → "1,284". */
export function count(n: number): string {
  return n.toLocaleString('en-US');
}

/** "+3 more" when a list was cut to fit, else null. */
export function moreLabel(total: number, shown: number): string | null {
  return total > shown ? `+${total - shown} more` : null;
}
