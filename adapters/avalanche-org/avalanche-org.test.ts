// Area: weather
// Contract tests against real answers saved from api.avalanche.org on Dec 18, 2026.
import { describe, expect, it } from 'vitest';
import {
  centerUrl, currentDate, levelRating, listWindow, mapLayerUrl, parseBandName, parseCenter, parseMapLayer, parseProduct, parseProducts,
  productUrl, productsUrl, regionId, slopeOf, source,
} from './forecasts';
import { regionAt } from '../../core/avalanche/danger';
import mapLayer from './fixtures/map-layer-2026-12-18.json';
import center from './fixtures/center-NWAC-2026-12-18.json';
import list from './fixtures/products-NWAC-2026-12-14_2026-12-19.json';
import stevens from './fixtures/product-NWAC-3024-2026-12-18.json';
import utah from './fixtures/product-UAC-1741-2026-12-18.json';

describe('avalanche.org forecasts adapter', () => {
  const { regions, zones } = parseMapLayer(mapLayer);
  const bands = parseCenter(center);

  it('asks the public API, with no key', () => {
    expect(mapLayerUrl()).toBe('https://api.avalanche.org/v2/public/products/map-layer');
    expect(productsUrl('NWAC', '2026-12-14', '2026-12-19')).toBe('https://api.avalanche.org/v2/public/products?avalanche_center_id=NWAC&date_start=2026-12-14&date_end=2026-12-19');
    expect(productUrl('NWAC', 3024)).toBe('https://api.avalanche.org/v2/public/product?type=forecast&center_id=NWAC&zone_id=3024');
    expect(centerUrl('NWAC')).toBe('https://api.avalanche.org/v2/public/avalanche-center/NWAC');
    expect(source.offline).toBe(false);
  });

  it('reads every zone outline with its centre, time zone and the map layer’s rating', () => {
    expect(regions).toHaveLength(24);
    const z = zones.get(regionId(3024))!;
    expect(z).toMatchObject({ name: 'Stevens Pass', centerId: 'NWAC', center: 'Northwest Avalanche Center', timeZone: 'America/Los_Angeles', link: 'https://nwac.us/forecasts/avalanche/stevens-pass' });
    expect(z.danger.value).toBe('considerable');
    // A point on Stevens Pass falls in its zone.
    expect(regionAt(regions, -121.09, 47.745)?.id).toBe('us-3024');
  });

  it('reads levels 1 to 5, and anything else as No Rating', () => {
    expect(levelRating(1).value).toBe('low');
    expect(levelRating(5).value).toBe('extreme');
    for (const n of [0, -1, null, undefined, 6]) expect(levelRating(n).value).toBe('norating');
  });

  it('reads each zone’s band names and heights as the centre publishes them', () => {
    expect(parseBandName('Upper Elevations <br> 7500-5500ft')).toEqual({ name: 'Upper Elevations', range: [1676, 2286] });
    const s = bands.get('us-3024')!;
    expect(s.names).toEqual({ alp: 'Upper Elevations', tln: 'Middle Elevations', btl: 'Lower Elevations' });
    expect(s.heights).toEqual({ alp: [1829, 2134], tln: [1524, 1829], btl: [914, 1524] });
    // Disabled zones are left out.
    expect(bands.has('us-3025')).toBe(false);
  });

  it('dates "current" by the local day 12 hours after publishing', () => {
    // NWAC publishes at 6 PM for the next day; Utah at 7 AM for that day.
    expect(currentDate(new Date('2026-12-18T02:00:00Z'), 'America/Los_Angeles')).toBe('2026-12-18');
    expect(currentDate(new Date('2026-12-17T14:12:00Z'), 'America/Denver')).toBe('2026-12-17');
  });

  it('turns a centre’s list into the newest bulletin per zone, and older forecasts into past days', () => {
    const { bulletins, past } = parseProducts(list, zones, bands);
    const b = bulletins.get('us-3024')!;
    expect(b.title).toBe('Stevens Pass');
    expect(b.owner).toBe('Northwest Avalanche Center');
    expect(b.issued.toISOString()).toBe('2026-12-18T02:00:00.000Z');
    expect(b.days.map((d) => d.date)).toEqual(['2026-12-18', '2026-12-19']);
    expect(b.days[0]!.label).toBe('Friday');
    expect(b.days[0]!.ratings).toMatchObject({ alp: { value: 'considerable' }, tln: { value: 'considerable' }, btl: { value: 'considerable' } });
    expect(b.days[1]!.ratings).toMatchObject({ alp: { value: 'considerable' }, tln: { value: 'considerable' }, btl: { value: 'moderate' } });
    expect(b.problems).toEqual([]);
    expect(b.detailed).toBe(false);
    const days = past.get('us-3024')!.map((x) => x.days[0]!.date);
    // Each past day keeps its own bottom line, as issued then.
    expect(past.get('us-3024')![0]!.highlights).not.toBe(b.highlights);
    expect(days.length).toBeGreaterThanOrEqual(3);
    expect(days.every((d) => d < '2026-12-18')).toBe(true);
    expect([...days].sort()).toEqual(days);
  });

  it('reads the full forecast: problems by aspect and band, sizes, likelihood, discussions, as issued', () => {
    const b = parseProduct(stevens, zones.get('us-3024')!, bands.get('us-3024'))!;
    expect(b.detailed).toBe(true);
    expect(b.problems.map((p) => p.name)).toEqual(['Storm Slab', 'Wet Loose']);
    const [storm, wet] = b.problems;
    expect(storm!.slopes).toHaveLength(24);
    expect(storm!.likelihood).toEqual(['likely']);
    expect(storm!.size).toEqual({ min: '1', max: '2' });
    expect(wet!.slopes).toEqual(['N_btl', 'NE_btl', 'E_btl', 'SE_btl', 'S_btl', 'SW_btl', 'W_btl', 'NW_btl']);
    expect(wet!.elevations).toEqual(['Lower Elevations']);
    expect(wet!.size).toEqual({ min: '1', max: '1.5' });
    expect(b.summaries.map((s) => s.title)).toEqual(['Hazard discussion']);
    expect(b.highlights).toContain('intense storm');
    expect(b.travelAdvice[0]).toBeTruthy();
    expect(b.reportsUrl).toBe('https://nwac.us/observations');
    expect(storm!.likelihoodScale!.map((x) => x.word)).toContain('Almost Certain');
  });

  it('shows a centre that rates on its own site with no days, never a made-up rating', () => {
    const z = { ...zones.values().next().value!, regionId: 'us-1741', zoneId: '1741', timeZone: 'America/Denver' };
    const b = parseProduct(utah, z, undefined);
    expect(b?.days ?? []).toEqual([]);
  });

  it('reads aspects and bands from the location words', () => {
    expect(slopeOf('northwest middle')).toEqual({ aspect: 'NW', band: 'tln' });
    expect(slopeOf('up high')).toBeNull();
  });

  it('asks four days back to tomorrow', () => {
    expect(listWindow(new Date('2026-12-18T05:00:00Z'))).toEqual({ from: '2026-12-14', to: '2026-12-19' });
  });
});
