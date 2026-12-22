import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import * as lib from './lib.mjs';
import { openNetcdf } from './netcdf.mjs';

const xml = (f: string) => readFileSync(new URL(`./fixtures/${f}.xml`, import.meta.url), 'utf8');
const min = (iso: string) => Date.parse(iso) / 60_000;

describe('the station helper', () => {
  it('reads a BC snow station’s report (Dec 21, 2026)', () => {
    const r = lib.parseSwob(xml('bc-snow-1a01p'), 'bc-snow')!;
    expect(r.station).toMatchObject({ id: 'BC-ENV-ASW_1A01P', name: 'Yellowhead Lake', by: 'BC-ENV', lat: 52.90622, lon: -118.5475, elev: 1860 });
    expect(r.station.notice).toBe('Observational data provided by the Government of British Columbia: Ministry of Environment and Climate Change Strategy (BC-ENV). All rights reserved.');
    // Kaden, Dec 21 2026 ("add humidity, visibility"): a row carries both.
    expect(r.row).toEqual([min('2026-12-21T21:00Z'), -12, null, null, null, 0, 69, null, null]);
  });

  it('leaves out what an instrument could not have read: −0.1 mm of rain, −137.5 °C', () => {
    const highway = lib.parseSwob(xml('bc-tran-11091'), 'bc-highways')!;
    expect(highway.row).toEqual([min('2026-12-21T17:00Z'), -4.6, 2.7, 27, 11, null, 5, 90, null]);
    const farm = lib.parseSwob(xml('ab-abee'), 'alberta')!;
    expect(farm.row![1]).toBeNull();
    expect(farm.row![2]).toBe(10.5);
  });

  it('asks only for on-the-hour reports newer than those held, the newest few', () => {
    const names = ['../', '2026-12-21-1900-x-AUTO-swob.xml', '2026-12-21-1915-x-AUTO-swob.xml', '2026-12-21-2000-x-AUTO-swob.xml', '2026-12-21-2100-x-AUTO-swob.xml'];
    expect(lib.wantedFiles(names, min('2026-12-21T19:00Z'), 6)).toEqual([names[3], names[4]]);
    expect(lib.wantedFiles(names, 0, 1)).toEqual([names[4]]);
    expect(lib.listing('<a href="?C=N">N</a><a href="/today/">Parent</a><a href="1a01p/">1</a><a href="a.xml">a</a>')).toEqual(['1a01p', 'a.xml']);
  });

  it('reads an Ontario highway station (Dec 22, 2026): its two-minute wind, and one report an hour, the nearest to it', () => {
    const r = lib.parseSwob(xml('on-mto-roncr10'), 'on-highways')!;
    expect(r.station).toMatchObject({ id: 'ON_MTO_CR-10', name: 'CR-10 Ancaster', by: 'ON-MTO', elev: 240 });
    expect(r.row).toEqual([min('2026-12-22T14:49Z'), 2.8, 6.8, 116, 14, 0, null, 64, 2]);
    const at = (t: string) => `2026-12-22-${t}-on-mto-roncr10-AUTO-swob.xml`;
    const names = ['1309', '1329', '1349', '1409', '1429', '1449'].map(at);
    expect(lib.wantedFiles(names, 0, 6)).toEqual([at('1309'), at('1409'), at('1449')]);
    // 13:09 stands for 13:00: the next asked for is 14:00's.
    expect(lib.wantedFiles(names, min('2026-12-22T13:09Z'), 6)).toEqual([at('1409'), at('1449')]);
  });

  it('reads Swiss stations: on the hour, m/s to km/h', () => {
    const at = (t: string) => ({ station_code: 'DAV2', measure_date: t, HS: 85, TA_30MIN_MEAN: -6.59, RH_30MIN_MEAN: 91.6, VW_30MIN_MEAN: 10, VW_30MIN_MAX: 20, DW_30MIN_MEAN: 83.5 });
    const [s] = lib.parseSlf([{ code: 'DAV2', label: 'Bärentälli', lat: 46.7, lon: 9.8, elevation: 2558 }], [at('2026-12-21T09:30:00Z'), at('2026-12-21T10:00:00Z')], 'slf');
    expect(s!.station).toMatchObject({ id: 'DAV2', name: 'Bärentälli', elev: 2558 });
    expect(s!.rows).toEqual([[min('2026-12-21T10:00Z'), -6.6, 36, 84, 72, null, 85, 92, null]]);
  });

  it('reads airports outside Canada and the US: knots to km/h, a variable wind without direction', () => {
    const csv = [
      'No errors', 'raw_text,station_id,observation_time,latitude,longitude,temp_c,dewpoint_c,wind_dir_degrees,wind_speed_kt,wind_gust_kt,visibility_statute_mi,elevation_m',
      '"METAR LSZS, X",LSZS,2026-12-21T23:20:00.000Z,46.534,9.884,-9,-11,240,10,20,6+,1707',
      '"x",EGLL,2026-12-21T23:20:00.000Z,51.478,-0.461,8,,0,3,,2.49,25',
      '"x",CYVR,2026-12-21T23:00:00.000Z,49.19,-123.18,6,5,90,5,,10+,4', '"x",KSEA,2026-12-21T23:00:00.000Z,47.44,-122.31,6,5,90,5,,10+,137', '',
    ].join('\n');
    const got = lib.parseMetars(csv, new Map([['LSZS', 'Samedan']]), 'airports');
    expect(got.map((e) => e.station.id)).toEqual(['LSZS', 'EGLL']);
    expect(got[0]).toMatchObject({ station: { name: 'Samedan', elev: 1707 }, rows: [[min('2026-12-21T23:20Z'), -9, 18.5, 240, 37, null, null, 85, 10]] });
    expect(got[1]!.rows[0]![3]).toBeNull();
    // No dew point, no humidity; 2.49 miles seen.
    expect(got[1]!.rows[0]!.slice(7)).toEqual([null, 4]);
  });

  it('reads Quebec’s climate stations (Dec 22, 2026), whose clock is Eastern time without saying so', () => {
    const csv = readFileSync(new URL('./fixtures/rscq-2026-12-22.csv', import.meta.url), 'utf8');
    const now = Date.parse('2026-12-22T16:24Z');
    const [forest, windy] = lib.parseRscq(csv, 'quebec', now);
    expect(forest!.station).toMatchObject({ id: '70200F7', name: 'Adstock (forêt)', lat: 46.07934, lon: -71.14315, elev: 522 });
    expect(forest!.rows.at(-1)![0]).toBe(min('2026-12-22T16:00Z'));
    expect(windy!.rows[0]!.slice(2, 5).every((v) => typeof v === 'number')).toBe(true);
    // In summer the same clock would run an hour ahead of standard time.
    expect(lib.parseRscq(csv, 'quebec', now - 3_600_000)[0]!.rows.at(-1)![0]).toBe(min('2026-12-22T15:00Z'));
  });

  // Kaden, Dec 22, 2026: "add home stations", "find stations for all of North America".
  it('reads NOAA’s hourly file: each North American station’s newest reading, without what failed its checks', () => {
    // Nine reports of Dec 22, 2026, 14:00 to 14:59 UTC; the file's own tables are blanked to keep it small.
    const got = lib.parseMadis(openNetcdf(gunzipSync(readFileSync(new URL('./fixtures/madis-2026-12-22.nc.gz', import.meta.url)))));
    // Left out: Maidstone (England), Alexander Lake (SNOTEL, read at its source), Snowmass (CAIC's may not be passed on).
    expect(got.map((e) => [e.station.id, e.station.name, e.station.by])).toEqual([
      ['AV321', 'Innisfil', 'APRSWXNET'], ['AU566', 'Kent', 'APRSWXNET'], ['HDBTA', 'Hoodoo Butte - Primary', 'AVALANCHE'], ['ABNW1', 'ABERNATHY MTN.', 'RAWS'],
    ]);
    expect(got[0]).toEqual({ station: { id: 'AV321', name: 'Innisfil', by: 'APRSWXNET', lat: 44.3985, lon: -79.5337, elev: 229 }, row: [min('2026-12-22T14:30Z'), 0, 1.6, 360, 6.4, 0, null, 86, null] });
    // Kent's temperature was questioned by the checks, its wind was not.
    expect(got[1]!.row.slice(1, 3)).toEqual([null, 3.2]);
    expect(() => openNetcdf(Buffer.from('<html>'))).toThrow('not a classic netCDF file');
  });

  it('names a home station without its owner’s call sign', () => {
    expect(lib.madisName('KC9CW-13 Bicknell                 IN US', true).name).toBe('Bicknell');
    expect(lib.madisName('EW2286 Orleans                       CA', true).name).toBe('Orleans');
    expect(lib.madisName('SCE Bear Mountain                CA US SC-EDISON', false)).toEqual({ name: 'SCE Bear Mountain', network: 'SC-EDISON' });
    expect(lib.madisName('80-IR77 MM 0', false).name).toBe('80-IR77 MM 0');
  });

  it('files newest readings by cell: a newer one wins, a day-old one goes', () => {
    const now = Date.parse('2026-12-22T16:00Z');
    const at = (id: string, iso: string, air: number) => ({ station: { id, name: id, by: 'RAWS', lat: 44.4, lon: -79.5, elev: 200 }, row: lib.row(iso, { air })! });
    const held = [...lib.latestCells([], [at('A', '2026-12-22T14:00Z', 1), at('B', '2026-12-22T15:50Z', 1), at('C', '2026-12-21T17:00Z', 1)], now).values()].flat();
    const cells = lib.latestCells(held, [at('A', '2026-12-22T15:00Z', 2), at('B', '2026-12-22T15:00Z', 2)], now + 3_600_000 * 2);
    expect([...cells.keys()]).toEqual(['-80_40']);
    expect(cells.get('-80_40')!.map((s) => [s[0], s[7]])).toEqual([['A', 2], ['B', 1]]);
  });

  it('leaves neighbours’ stations and river gauges out of the US list, and SNOTEL’s feet become metres', () => {
    const f = (id: string, provider: string) => ({ geometry: { coordinates: [-121.42, 47.44] }, properties: { stationIdentifier: id, name: id, provider, elevation: { value: 1667.3 } } });
    expect(lib.parseNws([f('ALP55', 'MesoWest'), f('AW535', 'APRSWXNET'), f('X', 'HADS'), f('Y', '')])).toEqual([['ALP55', 'ALP55', 47.44, -121.42, 1667, 'MesoWest']]);
    expect(lib.parseSnotel([{ stationTriplet: '908:WA:SNTL', name: 'Alpine Meadows', latitude: 47.77957, longitude: -121.69847, elevation: 3500, dataTimeZone: -8 }]))
      .toEqual([['908:WA:SNTL', 'Alpine Meadows', 47.7796, -121.6985, 1067, -8]]);
  });

  it('adds new readings to the last run’s, drops old ones, and survives a trip through a cell file', () => {
    const now = Date.parse('2026-12-21T12:00Z');
    const station = { id: 'A', src: 'bc-hydro', name: 'A', by: 'BC-Hydro', lat: 50.1, lon: -122.9, elev: 700, notice: 'Notice.' };
    const r = (iso: string, t: number) => lib.row(iso, { air: t })!;
    const held = [{ station, rows: [r('2026-12-19T08:00Z', 1), r('2026-12-21T10:00Z', 2)] }, { station: { ...station, id: 'gone' }, rows: [r('2026-12-18T00:00Z', 1)] }];
    const joined = lib.join(held, [{ station, rows: [r('2026-12-21T11:00Z', 3), r('2026-12-21T10:00Z', 2.5), r('2026-12-21T18:00Z', 9)] }], now);
    expect(joined).toHaveLength(1);
    expect(joined[0]!.rows.map((x) => x[1])).toEqual([2.5, 3]);
    const cells = lib.toCells(joined);
    expect([...cells.keys()]).toEqual(['-125_50']);
    expect(cells.get('-125_50')!.notices).toEqual(['Notice.']);
    expect(lib.fromCell(JSON.parse(JSON.stringify(cells.get('-125_50'))))).toEqual(joined);
  });
});
