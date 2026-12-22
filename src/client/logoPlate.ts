// The server picks logos that read on a dark tile, and an app's own icon or an upload is
// whatever it is. This finds the ones that would vanish on a light tile; styles.css puts a
// dark plate under those in light mode.
import type { SyntheticEvent } from 'react';

/** The light tile, --page. */
const LIGHT_TILE = [0xff, 0xfb, 0xeb];
const SIZE = 48;

function luminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Whether most of an image's visible pixels (RGBA) are too pale to see on a light tile: next to
 * no contrast, and no colour to tell them by. A bright green is as light as the tile and still shows.
 */
export function isDarkOnly(rgba: ArrayLike<number>): boolean {
  const tile = luminance(LIGHT_TILE[0], LIGHT_TILE[1], LIGHT_TILE[2]);
  let visible = 0;
  let lost = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    if (a < 0.25) continue;
    visible++;
    const [r, g, b] = [0, 1, 2].map((k) => rgba[i + k] * a + LIGHT_TILE[k] * (1 - a));
    if (Math.max(r, g, b) - Math.min(r, g, b) > 70) continue;
    const L = luminance(r, g, b);
    if ((Math.max(L, tile) + 0.05) / (Math.min(L, tile) + 0.05) < 1.5) lost++;
  }
  return visible > 0 && lost / visible > 0.5;
}

/** An <img>'s onLoad: marks it `dark-only` when it is. */
export function markDarkOnly(e: SyntheticEvent<HTMLImageElement>) {
  const img = e.currentTarget;
  let darkOnly = false;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, SIZE, SIZE);
    darkOnly = isDarkOnly(ctx.getImageData(0, 0, SIZE, SIZE).data);
  } catch {
    /* an image the canvas can't read is left as it is */
  }
  img.classList.toggle('dark-only', darkOnly);
}
