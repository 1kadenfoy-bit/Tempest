// Area: interface
import { describe, expect, it } from 'vitest';
import tokens from '../../design/tokens.json';
import { inkOn, luminance } from './ink';

describe('the ink on a data colour', () => {
  it('is dark on pale colours and white on deep ones', () => {
    expect(inkOn('#FFFFFF')).toBe('dark');
    expect(inkOn('#F4E04D')).toBe('dark');
    expect(inkOn('#0E1B24')).toBe('light');
    expect(inkOn('rgb(30,60,160)')).toBe('light');
    expect(inkOn('rgba(200, 220, 240, 0.5)')).toBe('dark');
  });

  it('keeps at least 4 to 1 on every colour of the weather scales', () => {
    const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const of = (hex: string) => { const n = parseInt(hex.slice(1), 16); return luminance([(n >> 16) & 255, (n >> 8) & 255, n & 255]); };
    const inks = { dark: of(tokens.color['on-data'].light), light: of(tokens.color['on-fill'].light) };
    const p = tokens.data.precipitation;
    for (const hex of [...tokens.data.temperature.dark, ...tokens.data.wind.dark, ...p.rain.dark, ...p.mixed.dark, ...p.snow.dark]) {
      expect(contrast(of(hex), inks[inkOn(hex)]), hex).toBeGreaterThan(4);
    }
  });

  it('takes dark for a colour it cannot read', () => {
    expect(inkOn('var(--fill-control)')).toBe('dark');
  });
});
