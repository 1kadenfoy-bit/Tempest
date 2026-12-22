import { describe, expect, it } from 'vitest';
import { BC } from '../sources/areas';
import { areaContains } from '../sources/area';
import { freshUrl, looking } from './cameras';
import { RESORTS } from './resorts';

describe('cameras', () => {
  it('lists BC resorts once each, in BC, with a secure page', () => {
    expect(new Set(RESORTS.map((r) => r.id)).size).toBe(RESORTS.length);
    for (const r of RESORTS) { expect(areaContains(BC, r.lon, r.lat), r.name).toBe(true); expect(r.page).toMatch(/^https:/); }
  });

  it('says which way a camera looks, and nothing when the source does not', () => {
    expect(looking('NE')).toBe('Looking northeast');
    expect(looking('')).toBe('');
    expect(looking('Front')).toBe('');
  });

  it('asks for a picture afresh each minute, and once within it', () => {
    const at = (s: number) => freshUrl('https://www.drivebc.ca/images/519.jpg', new Date(Date.UTC(2026, 11, 22, 4, 0, s)));
    expect(at(0)).toBe(at(59));
    expect(at(60)).not.toBe(at(59));
  });
});
