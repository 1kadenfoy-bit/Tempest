import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as lib from './lib.mjs';
import * as sea from './sea.mjs';

const text = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const min = (iso: string) => Date.parse(iso) / 60_000;

// Kaden, Dec 26, 2026: "Bouyus and weather stations in the water should be added like weather stations".
describe('stations on the water (NDBC, Dec 26, 2026)', () => {
  const got = sea.parseNewest(text('ndbc-newest-2026-12-26.txt'), sea.parseSeaStations(text('ndbc-stations-2026-12-26.xml')));
  const by = (id: string) => got.find((e) => e.station.id === id)!;

  it('reads a buoy: m/s to km/h, waves and water after the land’s values', () => {
    expect(by('46146').station).toMatchObject({ src: 'buoys', name: 'Halibut Bank buoy', by: 'Environment and Climate Change Canada', lat: 49.34, lon: -123.73, elev: null });
    expect(by('46146').rows).toEqual([[min('2026-12-26T20:00Z'), 8.6, 43.2, 100, 54, null, null, null, null, 1.7, 5, 8.1]]);
    expect(by('46207').rows[0]![9]).toBe(13.1);
  });

  it('keeps what stands on the shore apart, with its height, and rows without the water short', () => {
    expect(by('CWCI').station).toMatchObject({ src: 'coast', name: 'Caribou Island', elev: 163 });
    expect(by('CWCI').rows[0]).toEqual([min('2026-12-26T19:00Z'), 1.8, 59.4, 290, 70.6, null, null, 87, null]);
    expect(by('FRDW1').station.name).toBe('Friday Harbor, WA');
    expect(by('14049').station.name).toBe('Buoy 14049');
  });

  it('fills one row an hour from lines that each carry some of it, never from another hour', () => {
    const past = sea.parsePast(text('ndbc-past-44025-2026-12-26.txt'), Date.parse('2026-12-26T19:00Z'), lib.KEEP_H);
    expect(past.map((r) => r[0])).toEqual([14, 15, 16, 17, 18].map((h) => min(`2026-12-26T${h}:40Z`)));
    const head = '#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE\n';
    const lines = '2026 12 26 18 50 200 10.0 MM MM MM MM MM MM 5.0 MM MM MM MM MM\n2026 12 26 18 40 MM MM MM 1.6 11 4.7 135 MM MM 10.9 MM MM MM MM\n2026 12 26 17 50 200 9.0 MM MM MM MM MM MM 5.0 MM MM MM MM MM\n';
    expect(sea.parsePast(head + lines, Date.parse('2026-12-26T19:00Z'), 50)).toEqual([
      [min('2026-12-26T17:50Z'), 5, 32.4, 200, null, null, null, null, null],
      [min('2026-12-26T18:50Z'), 5, 36, 200, null, null, null, null, null, 1.6, 11, 10.9],
    ]);
  });

  it('asks for the past of stations near Canada first, once each', () => {
    by('CWCI').station.asked = true;
    const order = sea.unasked(got).map((e) => e.station.id);
    expect(order).not.toContain('CWCI');
    expect(order.at(-1)).toBe('14049');
  });
});
