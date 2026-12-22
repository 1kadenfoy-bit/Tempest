import { describe, expect, it } from 'vitest';
import { freshUrl, looking } from './cameras';

describe('cameras', () => {
  it('says which way a camera looks, and nothing when the source does not', () => {
    expect(looking('NE')).toBe('Looking northeast');
    expect(looking('')).toBe('');
    expect(looking('Front')).toBe('');
  });

  it('asks for a picture afresh each minute, and once within it', () => {
    const at = (s: number) => freshUrl('https://www.drivebc.ca/images/519.jpg', new Date(Date.UTC(2026, 11, 22, 4, 0, s)));
    expect(at(0)).toBe(at(59));
    expect(at(60)).not.toBe(at(59));
    // feratel's addresses carry a "t" that must stay as it is.
    expect(freshUrl('https://a.example/1.jpeg?t=38', new Date(60_000))).toBe('https://a.example/1.jpeg?t=38&at=1');
  });
});
