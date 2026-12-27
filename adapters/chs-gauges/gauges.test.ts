// Area: weather
import { describe, expect, it } from 'vitest';
import { fetchLatest, NOTICE, parseLatest, parseLevels, parseStations, seriesPath, source } from './gauges';

const series = (...codes: string[]) => codes.map((code) => ({ code }));
// Shapes as answered Dec 26, 2026.
const list = [
  { id: 'v1', code: '07735', officialName: 'Vancouver', latitude: 49.2863, longitude: -123.1, timeSeries: series('wlo', 'wlp', 'wlp-hilo') },
  { id: 't1', code: '13320', officialName: 'Toronto', latitude: 43.64, longitude: -79.38, timeSeries: series('wlo') },
  { id: 'p1', code: '07010', officialName: 'Predicted only', latitude: 48, longitude: -123, timeSeries: series('wlp', 'wlp-hilo') },
];
const reading = (eventDate: string, value: number, qcFlagCode = '1') => ({ eventDate, qcFlagCode, reviewed: false, value });

describe('Canada’s tide gauges (CHS)', () => {
  it('keeps gauges that measure tidal water: not the Great Lakes, not places with a prediction only', () => {
    const got = parseStations(list);
    expect(got.map((s) => s.id)).toEqual(['chs-gauges:v1']);
    expect(got[0]).toMatchObject({ name: 'Vancouver tide gauge', elevation: null, link: 'https://www.tides.gc.ca/en/stations/07735' });
  });
  it('takes each gauge’s newest reading, and leaves out what is marked doubtful', async () => {
    const answer = [{ stationId: 'v1', measurementDTOs: [reading('2026-12-26T21:07:00Z', 4.09), reading('2026-12-26T21:08:00Z', 4.08), reading('2026-12-26T21:09:00Z', 9.9, '3')] }, { stationId: 't1', measurementDTOs: [] }];
    expect(parseLatest(answer).get('chs-gauges:v1')).toMatchObject({ time: new Date('2026-12-26T21:08:00Z'), waterLevel: 4.08, airTemp: null });
    const got = await fetchLatest(parseStations(list), async () => new Response(JSON.stringify(answer)));
    expect(got).toHaveLength(1);
    expect(parseLevels([reading('x', 1)])).toEqual([]);
    expect(() => parseLatest({ error: 'x' })).toThrow();
    await expect(fetchLatest([], async () => new Response('', { status: 500 }))).rejects.toThrow('HTTP 500');
  });
  it('asks for one gauge’s past by quarter hours', () => {
    expect(seriesPath('chs-gauges:v1', new Date('2026-12-24T21:00:00Z'), new Date('2026-12-26T21:00:00Z'))).toBe('/stations/v1/data?time-series-code=wlo&from=2026-12-24T21%3A00%3A00Z&to=2026-12-26T21%3A00%3A00Z&resolution=FIFTEEN_MINUTES');
  });
  // Kaden accepted the licence on Dec 26, 2026; it asks for its notice in a prominent place.
  it('carries the notice its licence asks for', () => {
    expect(NOTICE).toMatch(/^This product is not to be used for navigation\./);
    expect(source.attribution).toBe(NOTICE);
  });
});
