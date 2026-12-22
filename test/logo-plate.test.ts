import { describe, expect, it } from 'vitest';
import { isDarkOnly } from '../src/client/logoPlate';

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
