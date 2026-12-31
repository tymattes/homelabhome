// The server picks the variant of a logo that reads on a dark tile, but some have only one, and an
// app's own icon or an upload is whatever it is. This finds the ones that would vanish on the tile
// they are on; styles.css puts a plate under those: a dark one in light mode, a pale one in dark.
import type { SyntheticEvent } from 'react';

/** The light tile, --page. */
const LIGHT_TILE = [0xff, 0xfb, 0xeb];
/** The dark tile, --page. */
const DARK_TILE = [0x21, 0x22, 0x2c];
const SIZE = 48;

function luminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * The share of an image's visible pixels (RGBA) that can't be seen on a tile: next to no contrast,
 * and no colour to tell them by. A bright green is as light as the light tile and still shows.
 */
function shareLost(rgba: ArrayLike<number>, tileColour: number[]): number {
  const tile = luminance(tileColour[0], tileColour[1], tileColour[2]);
  let visible = 0;
  let lost = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    if (a < 0.25) continue;
    visible++;
    const [r, g, b] = [0, 1, 2].map((k) => rgba[i + k] * a + tileColour[k] * (1 - a));
    if (Math.max(r, g, b) - Math.min(r, g, b) > 70) continue;
    const L = luminance(r, g, b);
    if ((Math.max(L, tile) + 0.05) / (Math.min(L, tile) + 0.05) < 1.5) lost++;
  }
  return visible ? lost / visible : 0;
}

/** How much of the box around an image's visible pixels they fill: a square 1, a disc 0.79, line art far less. */
function filled(rgba: ArrayLike<number>, width: number): number {
  let visible = 0;
  let [left, right, top, bottom] = [Infinity, -1, Infinity, -1];
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 64) continue;
    visible++;
    const x = (i / 4) % width;
    const y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return visible ? visible / ((right - left + 1) * (bottom - top + 1)) : 0;
}

/** Whether most of an image is too pale to see on a light tile, such as Portainer's white P. */
export function isDarkOnly(rgba: ArrayLike<number>): boolean {
  return shareLost(rgba, LIGHT_TILE) > 0.5;
}

/**
 * Whether most of an image is too dark to see on a dark tile, such as Radarr's black frame. A bright
 * mark on a dark disc or square, such as Plex's, reads without its backing and is left as it is.
 */
export function isLightOnly(rgba: ArrayLike<number>, width: number): boolean {
  const lost = shareLost(rgba, DARK_TILE);
  return lost > 0.95 || (lost > 0.5 && filled(rgba, width) < 0.7);
}

/** An <img>'s onLoad: marks it `dark-only` or `light-only` when it is. */
export function markPlate(e: SyntheticEvent<HTMLImageElement>) {
  const img = e.currentTarget;
  let darkOnly = false;
  let lightOnly = false;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, SIZE, SIZE);
    const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
    darkOnly = isDarkOnly(data);
    lightOnly = isLightOnly(data, SIZE);
  } catch {
    /* an image the canvas can't read is left as it is */
  }
  img.classList.toggle('dark-only', darkOnly);
  img.classList.toggle('light-only', lightOnly);
}
