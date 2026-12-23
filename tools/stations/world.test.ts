// Area: weather
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fileMinute } from './lib.mjs';
import * as world from './world.mjs';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
/** A few stations of each network, as they answered on Dec 22, 2026. */
const seen = JSON.parse(fixture('world-2026-12-22.json'));
const at = (iso: string) => Date.parse(iso);
const min = (iso: string) => at(iso) / 60_000;

// Kaden, Dec 22, 2026: "I want all of Canada's cameras and weather stations. Also ideally I get Kyrgyzstan, Japan, and alps stations".
describe('the station helper, beyond the first networks', () => {
  it('reads Japan’s stations: places in degrees and minutes, wind as one of 16 points, values marked doubtful left out', () => {
    const [wakkanai, funato] = world.parseJma(seen.jmaTable, seen.jmaMap, at('2026-12-22T21:30Z'), 'japan');
    expect(wakkanai!.station).toEqual({ id: '11016', src: 'japan', name: 'Wakkanai', by: 'JMA', lat: 45.415, lon: 141.6783, elev: 3 });
    expect(wakkanai!.rows).toEqual([[min('2026-12-22T21:30Z'), 0.7, 14.8, 270, null, 0, 12, 51, 20]]);
    expect(funato!.rows[0]!.slice(1)).toEqual([null, null, null, null, 0, null, null, null]); // rain only
    const doubtful = { 11016: { temp: [0.7, 5], wind: [4, 0], windDirection: [0, 0] } };
    expect(world.parseJma(seen.jmaTable, doubtful, at('2026-12-22T21:30Z'), 'japan')[0]!.rows[0]!.slice(1, 4)).toEqual([null, 14.4, null]);
    expect(world.jmaStamp(at('2026-12-22T22:00Z'))).toBe('20261223070000');
  });

  it('reads Switzerland’s hours', () => {
    const [altdorf] = world.parseSwissStations([
      'station_abbr;station_name;station_height_masl;station_coordinates_wgs84_lat;station_coordinates_wgs84_lon', 'ALT;Altdorf;438.0;46.887069;8.621894', '',
    ].join('\n'));
    expect(altdorf).toEqual({ id: 'ALT', name: 'Altdorf', lat: 46.887069, lon: 8.621894, elev: 438 });
    const [s] = world.parseSwissHours(fixture('meteoswiss-alt-2026-12-22.csv'), altdorf!, 'meteoswiss');
    expect(s!.rows).toHaveLength(3);
    expect(s!.rows[0]).toEqual([min('2026-12-22T00:00Z'), 1.5, 3.2, 158, 5, 0, 0, 97, null]);
  });

  it('reads the Land Tirol’s own stations only, each apart', () => {
    const got = world.parseTyrol(seen.tyrol, 'tyrol');
    expect(got.map((e) => e.station.name)).toEqual(['Schaufeljoch', 'Prägraten am Großvenediger']); // Inzing Brechten is a company's
    expect(got[0]!.station).toMatchObject({ by: 'Avalanche Warning Service Tyrol', elev: 3160 });
    expect(got[0]!.rows).toEqual([[min('2026-12-22T21:30Z'), -13.3, 4.6, 130, 12.6, null, null, 97, null]]);
  });

  it('joins a German station’s two reports of an hour: the air at 2 m, the past hour’s gust', () => {
    const got = world.parseDwd(seen.dwd, 'dwd');
    expect(got.map((e) => e.station.name)).toEqual(['Helgoland', 'Zugspitze']);
    expect(got[0]!.rows).toEqual([[min('2026-12-22T21:00Z'), 7.4, 12.2, 180, 18.7, 0, 0, 91, 16.5]]);
    expect(got[1]!.station.elev).toBe(2956);
    expect(got[1]!.rows).toEqual([[min('2026-12-22T21:00Z'), -9.8, 18.7, 340, 34.6, null, null, 91, 0.1]]);
  });

  it('reads Slovenia’s stations', () => {
    const [breginj] = world.parseSlovenia(seen.arso, 'arso');
    expect(breginj).toEqual({
      station: { id: 'BREGINJ_', src: 'arso', name: 'Breginj', by: 'ARSO', lat: 46.2625, lon: 13.4275, elev: 546 },
      rows: [[min('2026-12-22T21:30Z'), 2.6, null, null, null, null, 0, 96, null]],
    });
  });

  it('reads Italy’s regional stations and its home stations apart, and adds up an hour’s rain only when all of it is there', () => {
    const hour = at('2026-12-22T22:00Z'), careser = 'open-trentino:46.42259_10.69911';
    const got = world.parseItaly(seen.italyNow, seen.italyRain, hour, 'italy', 'italy-home', new Map([[careser, 2600]]));
    expect(got.map((e) => [e.station.src, e.station.name, e.station.by])).toEqual([
      ['italy', 'Careser Diga', 'Meteotrentino'], ['italy', 'Alagna-Bocchetta P.', 'Arpa Piemonte'], ['italy-home', 'Home station', 'Home station'],
    ]);
    expect(got[0]!.station).toMatchObject({ id: careser, elev: 2600, asked: true });
    expect(got[0]!.rows).toEqual([[min('2026-12-22T22:00Z'), -7.6, 6.8, 88, null, 0, null, null, null]]);
    expect(got[1]!.rows[0]![6]).toBe(79);
    const rain = (refs: string[]) => world.parseItaly({ data: [] }, { data: [{ stat: { lat: 46, lon: 11, net: 'open-trentino' }, prod: [{ var: 'B13011', trange: '1,0,900', val: refs.map((t) => ({ val: 0.4, ref: `2026-12-22T${t}:00` })) }] }] }, hour, 'italy', 'h')[0]?.rows[0]?.[5];
    expect(rain(['21:00', '21:15', '21:30', '21:45', '22:00'])).toBe(1.6); // 21:00's is the hour before
    expect(rain(['21:15', '21:45', '22:00'])).toBeUndefined();
    expect(world.italyHeight({ data: [{ stat: { details: [{ var: 'B07030', val: 801 }] } }] })).toBe(801);
    expect(world.italyHeight({ data: [{ stat: { details: [{ var: 'B07030', val: 0 }] } }] })).toBeNull();
  });

  it('reads Hydro-Québec: the middle of the hour’s low and high, and nothing from one of them', () => {
    const got = world.parseHydroQuebec(seen.hydroQuebec, 'hydro-quebec', at('2026-12-22T21:45Z'), 50);
    const fontanges = got.find((e) => e.station.name === 'Fontanges')!;
    expect(fontanges.station).toMatchObject({ by: 'Hydro-Québec', lat: 54.5548, elev: 469 });
    expect(fontanges.rows).toContainEqual([min('2026-12-22T18:00Z'), -12.9, 0.2, 235, null, null, 43, 65, null]);
    const one = { Station: [{ identifiant: 'a', nom: 'A', xcoord: '-70', ycoord: '50', Composition: [{ type_point_donnee: 'Température Maximum', Donnees: { '2026/12/22 18:00:00Z': '-3' } }] }] };
    expect(world.parseHydroQuebec(one, 'hydro-quebec', at('2026-12-22T21:45Z'), 50)).toEqual([]);
  });

  it('reads the world’s hourly reports, Kyrgyzstan’s among them (Dec 22, 2026)', () => {
    const now = at('2026-12-22T21:45Z');
    const places = world.parsePlaces([
      'USAF,WBAN,STATION NAME,CTRY,STATE,ICAO,LAT,LON,ELEV(M),BEGIN,END',
      '"369820","99999","TIAN-SHAN\'","KG","","","+41.883","+078.233","+3639.0","19590101","20250824"',
      '"225220","99999","KEM\'","RS","","","+64.950","+034.650","+0008.0","19320101","19971231"',
      '"107330","99999","LAHR","GM","","","+48.367","+007.833","+0155.0","19320101","20250824"', '',
    ].join('\n'), '36;927;----;Rybacje;;Russia;2;42-28N;076-11E;;;1660;;\n36;982;----;Tian-Shan;;Kyrgyzstan;2;41-53N;078-14E;41-54N;078-08E;3635;3639;P\n', now);
    // The newer list's place wins; a station closed long ago, and Germany (read at its source), are left out.
    expect(places).toEqual({ 36982: ["TIAN-SHAN'", 41.883, 78.233, 3639], 36927: ['Rybacje', 42.4667, 76.1833, 1660] });
    const file = '####018000125####\nSMKG20 UAFM 222100\n\nAAXX 22211\n\n36982 429// 22301 11266 21320 36515 47194 52008 82030=\n\n36927 42998 /0000 11124 21150 38331 333\n 47012=\n\n36974 NIL=\n';
    const got = world.parseSynop(file, places, 'synop', now);
    expect(got.map((e) => [e.station.name, e.station.elev, e.station.by])).toEqual([['Tien-Shan', 3639, 'WMO 36982'], ['Balykchy', 1660, 'WMO 36927']]);
    expect(got[0]!.rows).toEqual([[min('2026-12-22T21:00Z'), -26.6, 3.6, 230, null, null, null, 60, null]]);
    // A garbled report without a temperature is left out.
    expect(world.parseSynop('AAXX 22211 36982 429// 21497 39714=', places, 'synop', now)).toEqual([]);
  });

  it('reads a report’s codes: knots, a wind over 99, the hour’s rain, snow depth, visibility', () => {
    const v = (report: string, unit = '1') => world.synopValues(report.split(' '), unit);
    expect(v('11465 80520 10011 20003 60015', '4')).toMatchObject({ air: 1.1, wind: 20 * 1.852, dir: 50, visibility: 15, precip: 1 });
    expect(v('41499 82799 00104 11050').wind).toBeCloseTo(374.4);
    expect(v('41499 82705 10050 60012').precip).toBeNull(); // over 12 hours
    expect(v('41499 82705 10050 69935')).toMatchObject({ precip: 0.3, visibility: 50 });
    expect(v('41492 00000 11050 333 21100 46085 55300 48123')).toMatchObject({ snow: 85, dir: null, wind: 0, visibility: 0.2 });
    expect(v('41492 00000 11050 333 47997 91015')).toMatchObject({ snow: 0, gust: 54 });
    expect(v('41492 09900 11050').dir).toBeNull(); // variable
  });

  it('knows the lighthouses’ file names', () => {
    expect(fileMinute('20261222T2030Z_DND-CCG_SWOB_1060080.xml')).toBe(min('2026-12-22T20:30Z'));
  });
});
