// Area: weather
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePerimeters, parsePoints, perimetersUrl, pointsUrl } from './fires';

// Real answers of Dec 31, 2026, central Oregon and two in California; the outlines are thinned to 40 points.
const fx = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as unknown;

describe('US wildfires (the interagency list)', () => {
  it('asks for wildfires of an acre or more, and any found in the last week', () => {
    expect(new URL(pointsUrl(new Date('2026-12-31T04:00:00Z'))).searchParams.get('where')).toBe("IncidentTypeCategory='WF' AND (IncidentSize>=1 OR FireDiscoveryDateTime>=DATE '2026-12-24')");
    expect(new URL(perimetersUrl(['2026-ORWSA-000100', "x'); DROP"])).searchParams.get('where')).toBe("attr_UniqueFireIdentifier IN ('2026-ORWSA-000100','xDROP')");
  });

  it('reads each fire as issued, in hectares', () => {
    const fires = parsePoints(fx('points-2026-12-31.json')), at = (id: string) => fires.find((f) => f.id === id)!;
    expect(fires.length).toBe(8);
    expect(at('2026-ORWSA-000100')).toMatchObject({ name: 'Bench', year: 2026, place: '4 Miles S from Warm Springs, OR', status: '100% contained', cause: 'Undetermined', out: null });
    expect(at('2026-ORWSA-000100').ignition).toMatch(/^2026-07-2[34]$/);
    expect(at('2026-ORWSA-000100').sizeHa).toBeCloseTo(67071 * 0.40468564, 1);
    // No containment, no size, no words of where: said so, never made up.
    expect(at('2026-CABDU-011385')).toMatchObject({ status: 'Containment not given', place: 'Inyo County, CA' });
    expect(at('2026-CALAC-472140').sizeHa).toBeNull();
  });

  it('reads the mapped outlines', () => {
    const p = parsePerimeters(fx('perimeters-2026-12-31.json'));
    expect(p.map((x) => x.properties.fire).sort()).toEqual(['2026-ORWSA-000100', '2026-ORWSA-000101']);
    expect(p[0]!.properties.how).toBe('IR Image Interpretation');
  });

  it('refuses an answer that is an error in disguise', () => {
    expect(() => parsePoints({ error: { code: 400 } })).toThrow();
  });
});
