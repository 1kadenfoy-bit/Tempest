// Area: interface
// Contract tests against real answers saved from api.weather.gov on Dec 30, 2026.
import { describe, expect, it } from 'vitest';
import { alertsUrl, fetchAlerts, joinLines, parseAlerts } from './alerts';
import three from './fixtures/three-2026-12-30.json';

describe('US National Weather Service alerts adapter', () => {
  const all = parseAlerts(three, 45.1, -111.8);
  it('asks for the point', () => expect(alertsUrl(47.6, -122.3)).toBe('https://api.weather.gov/alerts/active?point=47.6000,-122.3000'));
  it('reads each alert as issued', () => {
    expect(all.map((a) => [a.type, a.title, a.status])).toEqual([
      ['statement', 'Special Weather Statement', 'issued'], ['advisory', 'Winter Weather Advisory', 'updated'], ['warning', 'Winter Storm Warning', 'updated'],
    ]);
    expect(all[2]).toMatchObject({ colour: null, issued: new Date('2026-12-31T02:11:00Z'), expires: new Date('2026-12-31T18:00:00Z'), link: 'https://forecast.weather.gov/MapClick.php?lat=45.1000&lon=-111.8000' });
    expect(all[2]!.area).toContain('Gallatin');
  });
  it('gives the end of the event where the message runs out before it', () => expect(all[1]!.expires).toEqual(new Date('2026-12-31T20:00:00Z')));
  it('keeps every word of the message, in whole paragraphs', () => {
    const p = three.features[2]!.properties, words = (s: string) => s.split(/\s+/);
    expect(words(all[2]!.text)).toEqual(words(`${p.description} ${p.instruction}`));
    expect(joinLines('* WHAT...Heavy\nsnow.\n\n* WHERE...Here.\n* ALSO')).toBe('* WHAT...Heavy snow.\n\n* WHERE...Here.\n* ALSO');
  });
  it('tells "not in the US" from "none" and from a failure', async () => {
    const answer = (status: number, body: string) => (async () => new Response(body, { status })) as unknown as typeof fetch;
    expect(await fetchAlerts(50, -123, answer(400, '{"detail":"Parameter \\"point\\" is invalid: out of bounds"}'))).toBeNull();
    expect(await fetchAlerts(47, -122, answer(200, '{"features":[]}'))).toEqual([]);
    await expect(fetchAlerts(47, -122, answer(503, 'busy'))).rejects.toThrow(/503/);
  });
  it('leaves out tests, and junk', () => {
    expect(parseAlerts({ features: [{ properties: { ...three.features[0]!.properties, status: 'Test' } }, {}] }, 0, 0)).toEqual([]);
    expect(parseAlerts(null, 0, 0)).toEqual([]);
  });
});
