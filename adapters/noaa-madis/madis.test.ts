import { describe, expect, it } from 'vitest';
import { parseLatest } from '../station-relay/relay';
import { parseSeries } from '../nws-stations/nws';
import { DISCLAIMER, home, source, station } from './madis';

const minute = Date.parse('2026-12-22T14:30Z') / 60_000;

describe('North America’s stations from NOAA', () => {
  it('tells a home station from an industry one, each credited', () => {
    const rows = parseLatest({ stations: [
      ['AV321', 'Innisfil', 44.3985, -79.5337, 229, 'APRSWXNET', minute, 0, 1.6, 360, 6.4, 0, null, 86, null],
      ['HDBTA', 'Hoodoo Butte - Primary', 44.4019, -121.8823, 1737, 'AVALANCHE', minute, -7.3, 19.1, 261, null, null, null, 100, null],
      ['', 'no id', 1, 1, 0, 'RAWS', minute, 1], null,
    ] });
    expect(rows).toHaveLength(2);
    const [mine, ski] = rows.map((r) => station(r, r.name));
    expect(mine!.station).toMatchObject({ id: 'home-stations:AV321', name: 'Innisfil', provider: 'Home station', sourceId: home.id, elevation: 229 });
    expect(mine!.latest).toMatchObject({ time: new Date('2026-12-22T14:30Z'), airTemp: 0, precip1h: 0, humidity: 86 });
    expect(ski!.station).toMatchObject({ id: 'noaa-madis:HDBTA', provider: 'AVALANCHE', sourceId: source.id });
    expect(DISCLAIMER).toMatch(/^NOAA and its data providers disclaim liability/);
  });

  it('leaves out of a station’s past what failed the checks, and from a home station what they questioned', () => {
    const at = (qualityControl: string) => ({ features: [{ properties: { timestamp: '2026-12-22T14:30:00Z', temperature: { value: 21, unitCode: 'wmoUnit:degC', qualityControl }, windSpeed: { value: 5, unitCode: 'wmoUnit:km_h-1', qualityControl: 'V' } } }] });
    expect(parseSeries(at('Q'))[0]!.airTemp).toBe(21);
    expect(parseSeries(at('Q'), true)[0]).toMatchObject({ airTemp: null, windSpeed: 5 });
    expect(parseSeries(at('X'))[0]!.airTemp).toBeNull();
  });
});
