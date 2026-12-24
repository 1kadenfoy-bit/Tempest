// The look is the always-3D mockup's: "I want to make the current app have the same scheme" (Kaden, Dec 23 2026).
// It has a light and a dark side and follows the phone until one is chosen, and its colours are its own.
import { describe, expect, it } from 'vitest';
import { resolveTheme } from './theme';
import { colorToken, solidToken, tokenCss } from './tokens';

describe('theme', () => {
  it('follows the phone until light or dark is chosen', () => {
    expect(resolveTheme(undefined, true)).toBe('light');
    expect(resolveTheme(undefined, false)).toBe('dark');
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
  });

  it('reads the dark values', () => {
    expect(colorToken('map-ground')).toBe('#1A2026');
    expect(colorToken('surface')).toBe('rgba(17, 28, 36, 0.95)');
    expect(colorToken('card')).toBe('#15212A');
  });

  it('reads the light values, with white cards', () => {
    expect(colorToken('map-ground', 'light')).toBe('#E6EAE2');
    expect(colorToken('ink', 'light')).toBe('#0E1B24');
    expect(colorToken('panel', 'light')).toBe('#F1F4F5');
    expect(colorToken('card', 'light')).toBe('#FFFFFF');
    expect(solidToken('surface', 'light')).toBe('#FFFFFF');
    expect(tokenCss('light')).toContain('--ink: #0E1B24;');
  });
});
