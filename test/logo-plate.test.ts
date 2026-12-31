import { describe, expect, it } from 'vitest';
import { isDarkOnly, isLightOnly } from '../src/client/logoPlate';

const pixels = (...groups: [count: number, rgba: number[]][]) => groups.flatMap(([n, p]) => Array.from({ length: n }, () => p).flat());

describe('the dark plate under a logo in light mode', () => {
  it('is for a mark too pale to see on a light tile', () => {
    expect(isDarkOnly(pixels([20, [255, 255, 255, 255]], [80, [0, 0, 0, 0]]))).toBe(true);
  });

  it('is not for a dark or coloured mark, nor for white inside a coloured shape', () => {
    expect(isDarkOnly(pixels([20, [10, 10, 10, 255]]))).toBe(false);
    expect(isDarkOnly(pixels([20, [0, 164, 220, 255]]))).toBe(false);
    expect(isDarkOnly(pixels([20, [92, 221, 139, 255]]))).toBe(false);
    expect(isDarkOnly(pixels([30, [255, 255, 255, 255]], [70, [200, 40, 40, 255]]))).toBe(false);
  });

  it('is not for an image with nothing in it', () => {
    expect(isDarkOnly(pixels([10, [255, 255, 255, 0]]))).toBe(false);
  });
});

describe('the pale plate under a logo in dark mode', () => {
  const BLACK = [36, 41, 46, 255];
  const YELLOW = [255, 194, 48, 255];
  const CLEAR = [0, 0, 0, 0];

  it('is for a dark outline round a bright mark, such as Radarr', () => {
    // A 10 by 10 frame with a gap inside it.
    const at = (x: number, y: number) => (x < 2 || x > 7 || y < 2 || y > 7 ? BLACK : x > 3 && x < 6 && y > 3 && y < 6 ? YELLOW : CLEAR);
    expect(isLightOnly(Array.from({ length: 100 }, (_, i) => at(i % 10, Math.floor(i / 10))).flat(), 10)).toBe(true);
  });

  it('is for a mark that is all dark, whatever its shape', () => {
    expect(isLightOnly(pixels([100, BLACK]), 10)).toBe(true);
  });

  it('is not for a bright mark on a dark square, such as Plex, nor for a bright or empty image', () => {
    expect(isLightOnly(pixels([40, BLACK], [20, YELLOW], [40, BLACK]), 10)).toBe(false);
    expect(isLightOnly(pixels([100, [255, 255, 255, 255]]), 10)).toBe(false);
    expect(isLightOnly(pixels([100, CLEAR]), 10)).toBe(false);
  });
});
