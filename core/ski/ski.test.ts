// Area: maps
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { GRADES, cellOf, cellsFor, gradeOf, liftKind, metres, oneName, packLine, towers, unpackLine, type Lngs, type SkiCell, type SkiIndex } from './ski';

describe('names', () => {
  it('shows one name, in plain letters where there is one', () => {
    expect(oneName('Big Red Express, Tseqwtsíqwa Q̓ilq̓, Kwemkwim K’aýk')).toBe('Big Red Express');
    expect(oneName('東館山ゴンドラリフト, Higashitateyama Gondola')).toBe('Higashitateyama Gondola');
    expect(oneName('Sapinière, Avetosa')).toBe('Sapinière');
    expect(oneName('月亮湾道')).toBe('月亮湾道');
    expect(oneName('')).toBe('');
  });
});

describe('ski resort files', () => {
  it('packs a line and gives it back to a metre', () => {
    const line: Lngs[] = [[-122.94619, 50.06933], [-122.93664, 50.07484], [6.58123, -45.33001], [179.99999, 0]];
    expect(unpackLine(packLine(line))).toEqual(line);
    expect(unpackLine('')).toEqual([]);
  });

  it('files a place under its square, and asks for every square a view reaches', () => {
    expect(cellOf(-122.95, 50.1)).toBe('-123_50');
    expect(cellOf(6.58, 45.33)).toBe('6_45');
    expect(cellsFor([-122.6, 50.3, -122.4, 50.5])).toEqual(['-123_50']);
    // Near a corner: the neighbours too, for a resort that starts just outside.
    expect(cellsFor([-122.95, 50.05, -122.8, 50.2]).sort()).toEqual(['-123_49', '-123_50', '-124_49', '-124_50']);
    // Across the date line.
    expect(cellsFor([179.5, 10.3, 180.5, 10.5]).sort()).toEqual(['-180_10', '179_10']);
  });

  it('names difficulties and lifts', () => {
    expect(['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride', 'extreme', null, 'other'].map((d) => gradeOf(d)))
      .toEqual(['easy', 'easy', 'intermediate', 'advanced', 'expert', 'expert', 'expert', 'unknown', 'unknown']);
    expect(liftKind('chair_lift')).toBe('Chairlift');
    expect(liftKind('something new')).toBe('Lift');
  });

  it('stands towers across the line, evenly, whatever its corners', () => {
    const line: Lngs[] = [[-122.95, 50.07], [-122.95, 50.0745], [-122.943, 50.0745]]; // about 500 m north, then 500 m east
    const t = towers(line);
    expect(t.length).toBe(8);
    for (const [a, b] of t) expect(metres(a, b)).toBeCloseTo(32, 0);
    expect(t[0]![0][1]).toBeCloseTo(t[0]![1][1], 6); // the first leg goes north, so its bar runs east-west
    expect(t[7]![0][0]).toBeCloseTo(t[7]![1][0], 6);
  });
});

describe('the files the app ships', () => {
  const read = <T>(f: string) => JSON.parse(readFileSync(`public/ski/${f}.json`, 'utf8')) as T;
  it('hold Whistler Blackcomb and Mount Seymour, with real lifts and runs', () => {
    const index = read<SkiIndex>('index');
    expect(index.cells.length).toBeGreaterThan(1000);
    for (const c of index.cells) expect(existsSync(`public/ski/${c}.json`), c).toBe(true);
    const cells = ['-123_49', '-123_50', '-124_50'].map((c) => read<SkiCell>(c));
    const areas = cells.flatMap((c) => c.areas), lifts = cells.flatMap((c) => c.lifts), runs = cells.flatMap((c) => c.runs);
    expect(areas.map((a) => a[0])).toEqual(expect.arrayContaining(['Whistler Blackcomb', 'Mt Seymour']));
    const p2p = lifts.find((l) => l[0].startsWith('Peak 2 Peak'))!;
    expect(p2p[1]).toBe('gondola');
    expect(p2p[3] / 1000).toBeCloseTo(4.4, 0); // 4.4 km, as the resort gives it
    expect(runs.length).toBeGreaterThan(200);
    expect(runs.every((r) => r[1] >= 0 && r[1] < GRADES.length && r[3]!.length > 0)).toBe(true);
  });
});
