import type { CSSProperties } from 'react';

/**
 * Hands styles.css the length of a monospace line, so it can be drawn a little smaller
 * where that keeps it whole (.addresses, .host-title). Several lines take the longest's size.
 */
export const fitText = (...lines: string[]) => ({ '--chars': Math.max(1, ...lines.map((l) => l.length)) }) as CSSProperties;
