// Area: weather
import { describe, expect, it } from 'vitest';
import { incidentPage, incidentsUrl, parseIncident, parseIncidents, source } from './incidents';
import list from './fixtures/incidents-2026-12-18.json';

describe('fatal avalanche incidents (as published Dec 18, 2026)', () => {
  it('reads the incident with Avalanche Canada’s own fields and link', () => {
    expect(incidentsUrl()).toBe('https://incidents-api.avalanche.ca/v1/public/en/incidents/current-season');
    expect(source.attribution).toContain('Avalanche Canada');
    const r = parseIncident(list[0])!;
    expect(r).toMatchObject({
      id: 'incident-600', kind: 'incident', title: 'Mt. Alberta, AB', date: '2026-12-06', time: '12:30',
      lat: 52.296521, lon: -117.469168, activities: ['Mountaineering'], fatalities: 1,
      link: 'https://incidents.avalanche.ca/incident/600',
    });
    expect(r.region).toContain('North face of Mt. Alberta');
    expect(r.html).toContain('<p>Two alpinists were climbing');
    expect(r.facts).toEqual([
      { label: 'Problem type', value: 'Wind Slab' },
      { label: 'Avalanche size', value: '2' },
      { label: 'Start zone aspect', value: 'NW' },
      { label: 'People involved', value: '1' },
      { label: 'Mountain range', value: 'Rockies' },
    ]);
    expect(r.images).toHaveLength(1);
    expect(r.images[0]!.url).toMatch(/^https:\/\/res\.cloudinary\.com\/avcan-incidents\//);
  });

  it('skips incidents without a place or a date, and sorts newest first', () => {
    expect(parseIncident({ id: 1, latitude: 50, longitude: -120 })).toBeNull();
    expect(parseIncident({ id: 1, date: '2026-12-01' })).toBeNull();
    const two = parseIncidents([
      { id: 1, latitude: 50, longitude: -120, date: '2026-11-30', location: 'A' },
      { id: 2, latitude: 51, longitude: -118, date: '2026-12-02', location: { en: 'B' } },
    ]);
    expect(two.map((r) => r.title)).toEqual(['B', 'A']);
    expect(two[0]!.facts).toEqual([]);
    expect(parseIncidents(null)).toEqual([]);
    expect(incidentPage('7')).toBe('https://incidents.avalanche.ca/incident/7');
  });
});
