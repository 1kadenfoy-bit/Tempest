// Area: weather
import { describe, expect, it } from 'vitest';
import { fetchSeries, parseLevels, parseStations } from './gauges';

// Shapes as answered Dec 26, 2026.
describe('US tide gauges (NOAA)', () => {
  it('keeps the tidal ones, each with its own page', () => {
    const got = parseStations({ stations: [{ id: '9449880', name: 'Friday Harbor', lat: 48.5453, lng: -123.0125, tidal: true }, { id: '9063012', name: 'Niagara Intake', lat: 43, lng: -79, tidal: false }] });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ id: 'noaa-gauges:9449880', name: 'Friday Harbor tide gauge', link: 'https://tidesandcurrents.noaa.gov/stationhome.html?id=9449880' });
  });
  it('reads metres and UTC times, drops empty values, and says what went wrong', () => {
    expect(parseLevels({ data: [{ t: '2026-12-26 20:54', v: '2.699', q: 'p' }, { t: '2026-12-26 21:00', v: '', q: 'p' }] })).toMatchObject([{ time: new Date('2026-12-26T20:54:00Z'), waterLevel: 2.699 }]);
    expect(() => parseLevels({ error: { message: 'not a valid station' } })).toThrow('not a valid station');
  });
  it('asks for a gauge’s past in the chart’s own zero', async () => {
    let asked = '';
    await fetchSeries('noaa-gauges:9449880', new Date('2026-12-24T21:00:00Z'), new Date('2026-12-26T21:05:00Z'), async (u) => { asked = String(u); return new Response('{"data":[]}'); });
    const q = new URL(asked).searchParams;
    expect([q.get('station'), q.get('datum'), q.get('begin_date'), q.get('end_date'), q.get('units')]).toEqual(['9449880', 'MLLW', '20261224 21:00', '20261226 21:05', 'metric']);
  });
});
