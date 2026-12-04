// Contract tests against a real answer saved from geocoding-api.open-meteo.com
// on Dec 4, 2026 (name=Matterhorn, count=20).
import { describe, expect, it } from 'vitest';
import { rankPlaces } from '../../core/search/search';
import { fetchPlaces, kindOf, parsePlaces, searchUrl, source } from './geocoding';
import matterhorn from './fixtures/matterhorn-2026-12-04.json';

describe('Open-Meteo place search adapter', () => {
  it('asks in English, for 20 names, spelling out abbreviations', () => {
    const u = new URL(searchUrl('mt matter'));
    expect(u.origin + u.pathname).toBe('https://geocoding-api.open-meteo.com/v1/search');
    expect(u.searchParams.get('name')).toBe('Mount matter');
    expect(u.searchParams.get('count')).toBe('20');
    expect(u.searchParams.get('language')).toBe('en');
  });

  it('reads the Swiss peak with its height and where it is', () => {
    const places = parsePlaces(matterhorn);
    expect(places.length).toBeGreaterThan(5);
    const peak = places.find((p) => p.area === 'Valais, Switzerland')!;
    expect(peak).toMatchObject({ name: 'Matterhorn', kind: 'mountain', type: 'Mountain', elevation: 4478, official: true, rescinded: false });
    expect(peak.lat).toBeCloseTo(45.98, 1);
    expect(peak.id.startsWith('geonames/')).toBe(true);
  });

  it('keeps places with no country or region, and leaves out malformed ones', () => {
    const places = parsePlaces({ results: [{ id: 1, name: 'A', latitude: 1, longitude: 2, feature_code: 'MT' }, { name: 'B' }, null, { name: 'C', latitude: 'x', longitude: 1 }] });
    expect(places).toHaveLength(1);
    expect(places[0]!.area).toBeNull();
    expect(places[0]!.elevation).toBeNull();
  });

  it('says nothing found when the answer has no results', () => {
    expect(parsePlaces({ generationtime_ms: 0.2 })).toEqual([]);
    expect(parsePlaces(null)).toEqual([]);
  });

  it('maps feature codes onto kinds, countries and regions zoomed wide', () => {
    expect(kindOf('PPLA2')).toMatchObject({ kind: 'locality' });
    expect(kindOf('PRK')).toMatchObject({ kind: 'park' });
    expect(kindOf('LK')).toMatchObject({ kind: 'water', type: 'Lake' });
    expect(kindOf('PCLI')).toMatchObject({ kind: 'other', type: 'Country', zoom: 4 });
    expect(kindOf('ADM1').zoom).toBe(6);
    expect(kindOf('???')).toEqual({ kind: 'other', type: 'Place' });
  });

  it('puts a Matterhorn in BC first, then the Swiss one nearest the map', () => {
    const list = rankPlaces('Matterhorn', parsePlaces(matterhorn), 20, { lat: 46, lon: 7.7 });
    expect(list[0]!.area).toBe('British Columbia, Canada');
    expect(list[1]!.area).toBe('Valais, Switzerland');
  });

  it('throws on an error answer', async () => {
    await expect(fetchPlaces('x1', undefined, (async () => new Response('', { status: 429 })) as typeof fetch)).rejects.toThrow('429');
  });

  it('declares its licence and attribution for the credits screen', () => {
    expect(source.licence).toContain('CC BY 4.0');
    expect(source.attribution).toContain('GeoNames');
    expect(source.area.world).toBe(true);
  });
});
