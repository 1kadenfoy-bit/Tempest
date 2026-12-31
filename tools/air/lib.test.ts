// Area: weather
// Lines from AirNow's own file of Dec 30, 2026, through the station helper's cut and the app's reading.
import { describe, expect, it } from 'vitest';
import { aqiDayAt } from '../../core/air/state';
import { parseAreas } from './lib.mjs';
import { nearestArea } from '../../adapters/airnow-aqi/aqi';

const AGENCY = 'Colorado Department of Public Health and Environment';
const FILE = [
  `12/30/26|12/29/26||MST|-1|Y|Y|Denver-Boulder|CO|39.9003|-105.0420|PM10|65|Moderate|No||${AGENCY}`,
  `12/30/26|12/30/26|20:00|MST|0|O|Y|Denver-Boulder|CO|39.9003|-105.0420|PM10|72|Moderate|No||${AGENCY}`,
  `12/30/26|12/30/26|20:00|MST|0|O|N|Denver-Boulder|CO|39.9003|-105.0420|PM2.5|55|Moderate|No||${AGENCY}`,
  `12/30/26|12/31/26||MST|1|F|Y|Denver-Boulder|CO|39.9003|-105.0420|PM2.5||Moderate|Yes||${AGENCY}`,
  `12/30/26|12/30/26||MST|0|F|Y|Denver-Boulder|CO|39.9003|-105.0420|PM2.5|60|Moderate|No||${AGENCY}`,
  `12/30/26|12/30/26|20:00|CST|0|O|Y|Somewhere|MX|25.0|-100.0|PM10|72|Moderate|No||Not the US`,
  'cut short|',
].join('\r\n');

describe('the US Air Quality Index', () => {
  const areas = parseAreas(FILE);
  it('keeps each US area’s main pollutant: the hour measured, and the days forecast', () => {
    expect(areas).toEqual([{
      name: 'Denver-Boulder', state: 'CO', lat: 39.9003, lon: -105.042, zone: -7, agency: AGENCY,
      now: [Date.UTC(2026, 11, 31, 3), 72, 'Moderate', 'PM10'],
      days: [['2026-12-30', 60, 'Moderate', 'PM2.5', false], ['2026-12-31', null, 'Moderate', 'PM2.5', true]],
    }]);
  });
  it('gives the area nearest the pin, within 100 km', () => {
    const near = nearestArea({ areas }, 39.74, -104.99)!;
    expect(near).toMatchObject({ area: 'Denver-Boulder, CO', observed: { value: 72, category: 'Moderate', pollutant: 'PM10' } });
    expect(near.km).toBeCloseTo(18.4, 0);
    expect(nearestArea({ areas }, 38, -108)).toBeNull();
    expect(() => nearestArea('no', 39, -105)).toThrow();
  });
  it('finds the forecast for a time by the area’s own day', () => {
    const near = nearestArea({ areas }, 39.74, -104.99)!;
    // 5 AM UTC on the 31st is still the 30th in Denver.
    expect(aqiDayAt(near, new Date('2026-12-31T05:00:00Z'))?.value).toBe(60);
    expect(aqiDayAt(near, new Date('2026-12-31T20:00:00Z'))).toMatchObject({ value: null, category: 'Moderate', actionDay: true });
    expect(aqiDayAt(near, new Date('2027-01-03T20:00:00Z'))).toBeNull();
  });
});
