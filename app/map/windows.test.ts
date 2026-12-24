// Area: maps
import { describe, expect, it } from 'vitest';
import { wallPattern, wallPixels } from './windows';

const colours = (px: Uint8ClampedArray) => new Set(Array.from({ length: px.length / 4 }, (_, k) => px.slice(k * 4, k * 4 + 3).join()));

describe('windows on buildings', () => {
  it('has wall and glass by day, and some lit windows at night', () => {
    for (const kind of ['house', 'block', 'tower'] as const) {
      expect(colours(wallPixels(kind, 'light')).size).toBe(2);
      expect(colours(wallPixels(kind, 'dark')).size).toBe(3);
    }
  });
  it('picks the picture by the building’s height', () => {
    expect(wallPattern(['get', 'height'], 'light')).toEqual(['step', ['get', 'height'], 'windows-house-light', 10, 'windows-block-light', 30, 'windows-tower-light']);
  });
});
