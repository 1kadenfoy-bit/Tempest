// Performance fix 2 (Dec 11): rain or snow at real height, worked out in a
// worker, gives the same numbers as before (decision "Rain or snow", Nov 16).
// `levelLineBefore` below is levelLine exactly as it was on main before the
// fix (app/map/freezing-line.ts at c8ecb94), kept here as the reference.
import { describe, expect, it } from 'vitest';
import { cellOf, freezingLevel, interpolateProfile, isothermSegments, joinSegments, newProfile, sampleProfile, smoothLine, type NodeGrid, type Profile } from '../../core/temperature/toposcale';
import { SNOW_WET_BULB, snowLine, wetBulb } from '../../core/temperature/wet-bulb';
import { formatElevation, formatTemp } from '../../core/units/format';
import { shareFromWetBulb } from '../../core/precip/type';
import { PROFILE_LEVELS } from '../../core/vocabulary';
import { fillLevels } from '../../core/temperature/profile';
import type { Mosaic } from '../map/elevation';
import { levelLine, packLineGrid, type LineFeatures, type LineKind, type LineResult } from '../map/freezing-line';
import { answerAsk, transfers, unpackResult, type LinesAnswer, type LinesAsk, type WorkerHeights } from './lines-pack';
import { linesFor } from './lines';

const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

function levelLineBefore(grid: NodeGrid & { values?: Record<string, number>[] }, m: Mosaic, kinds: readonly LineKind[], maxSize = 400): LineResult {
  const step = Math.max(1, Math.ceil(Math.max(m.width, m.height) / maxSize));
  const w = Math.floor(m.width / step);
  const h = Math.floor(m.height / step);
  const [x0, y0, x1, y1] = m.merc;
  const colLons = Array.from({ length: w }, (_, c) => (x0 + ((c + 0.5) / w) * (x1 - x0)) * 360 - 180);
  const rowLats = Array.from({ length: h }, (_, r) => latOf(y0 + ((r + 0.5) / h) * (y1 - y0)));
  const nl = grid.profiles[0]!.gh.length;
  // Levels a model does not carry (HRRR's lowest three) filled in from its others, as its temperatures are (core/temperature/profile.ts).
  const rhOf = (n: number) => { const a = Float32Array.from(PROFILE_LEVELS, (l) => grid.values?.[n]?.[`relative_humidity_${l}hPa`] ?? NaN); fillLevels([a]); return a; };
  const hasRh = grid.profiles.every((_, n) => rhOf(n).every(Number.isFinite));
  const rh = hasRh ? grid.profiles.map((_, n) => rhOf(n)) : [];
  const nx = grid.lons.length;
  const prof = newProfile(nl);
  const rhP = new Float32Array(nl);
  // Values whose 0 marks each line: temperature (0 °C), or wet-bulb minus SNOW_WET_BULB (1.0 °C).
  const snowField = kinds.includes('wetbulb') && hasRh ? new Float32Array(w * h) : null;
  const temps = new Float32Array(w * h);
  const share = hasRh ? new Float32Array(w * h) : null;
  for (let r = 0; r < h; r++) {
    const [iLat, wLat] = cellOf(grid.lats, rowLats[r]!);
    for (let c = 0; c < w; c++) {
      const [iLon, wLon] = cellOf(grid.lons, colLons[c]!);
      let z = 0;
      for (let dy = 0; dy < step; dy++) for (let dx = 0; dx < step; dx++) z += Math.max(0, m.data[(r * step + dy) * m.width + c * step + dx]!);
      z /= step * step;
      interpolateProfile(grid, iLat, wLat, iLon, wLon, prof);
      const t = sampleProfile(prof.gh, prof.temp, z);
      temps[r * w + c] = t;
      let tw = NaN;
      if (hasRh) {
        const n00 = iLat * nx + iLon;
        const ws = [(1 - wLat) * (1 - wLon), (1 - wLat) * wLon, wLat * (1 - wLon), wLat * wLon];
        const ns = [n00, n00 + 1, n00 + nx, n00 + nx + 1];
        for (let k = 0; k < nl; k++) rhP[k] = ns.reduce((a, n, j) => a + ws[j]! * rh[n]![k]!, 0);
        tw = wetBulb(t, sampleProfile(prof.gh, rhP, z));
        share![r * w + c] = shareFromWetBulb(tw);
      }
      if (snowField) snowField[r * w + c] = tw - SNOW_WET_BULB;
    }
  }
  const inside = (lon: number, lat: number) => lon >= grid.lons[0]! && lon <= grid.lons[nx - 1]! && lat >= grid.lats[0]! && lat <= grid.lats[grid.lats.length - 1]!;
  const toLonLat = (px: number, py: number): [number, number] => [(x0 + (px / w) * (x1 - x0)) * 360 - 180, latOf(y0 + (py / h) * (y1 - y0))];
  const contour = (kind: LineKind, field: Float32Array): LineFeatures => {
  const features: LineFeatures['features'] = [];
  for (const raw of joinSegments(isothermSegments(field, w, h, 0))) {
    if (raw.length < 8) continue; // specks
    const line = smoothLine(raw, 1.2);
    const coords: [number, number][] = [];
    for (let i = 0; i < line.length; i += 2) coords.push(toLonLat(line[i]!, line[i + 1]!));
    const mid = coords[Math.floor(coords.length / 2)]!;
    if (!inside(mid[0], mid[1])) continue;
    // The level's height where the label sits.
    const [iLat, wLat] = cellOf(grid.lats, mid[1]);
    const [iLon, wLon] = cellOf(grid.lons, mid[0]);
    interpolateProfile(grid, iLat, wLat, iLon, wLon, prof);
    let height: number | null;
    if (kind === 'wetbulb') {
      const n00 = iLat * nx + iLon;
      const ws = [(1 - wLat) * (1 - wLon), (1 - wLat) * wLon, wLat * (1 - wLon), wLat * wLon];
      const ns = [n00, n00 + 1, n00 + nx, n00 + nx + 1];
      const rr = Float32Array.from({ length: nl }, (_, k) => ns.reduce((a, n, j) => a + ws[j]! * rh[n]![k]!, 0));
      height = snowLine({ ...prof, rh: rr });
    } else height = freezingLevel(prof);
    const name = kind === 'wetbulb' ? 'Snow line' : formatTemp(0);
    features.push({ type: 'Feature', properties: { label: height === null ? name : `${name} · ${formatElevation(Math.round(height / 10) * 10)}` }, geometry: { type: 'LineString', coordinates: coords } });
  }
  return { type: 'FeatureCollection', features };
  };
  const none: LineFeatures = { type: 'FeatureCollection', features: [] };
  const lines: Record<LineKind, LineFeatures> = {
    '0c': kinds.includes('0c') ? contour('0c', temps) : none,
    wetbulb: snowField ? contour('wetbulb', snowField) : none,
  };
  const cells: LineResult['cells'] = [];
  for (let r = 0; r < h; r += 2) for (let c = 0; c < w; c += 2) cells.push({ lon: colLons[c]!, lat: rowLats[r]!, value: temps[r * w + c]! });
  return { lines, cells, share: share ? { merc: m.merc, width: w, height: h, data: share } : null };
}

/** A small steady random sequence, so every run tests the same numbers. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

/**
 * Node profiles over the Whistler area: heights rising with each level, a
 * temperature falling with height whose 0 °C level moves across the grid,
 * humidity varying by node. `lowMissing`: like HRRR, the lowest three
 * levels' humidity is missing at some nodes (filled in from the others).
 */
function grid(opts: { rh?: boolean; lowMissing?: boolean; seed?: number } = {}): NodeGrid & { values: Record<string, number>[] } {
  const rnd = random(opts.seed ?? 1);
  const lons = [-123.4, -123.2, -123.0, -122.8, -122.6, -122.4];
  const lats = [49.8, 49.95, 50.1, 50.25, 50.4];
  const profiles: Profile[] = [];
  const values: Record<string, number>[] = [];
  lats.forEach((_, j) => lons.forEach((_, i) => {
    const p = newProfile(PROFILE_LEVELS.length);
    const surfaceT = 6 - 3 * j + 1.5 * i + rnd() * 2;
    PROFILE_LEVELS.forEach((l, k) => {
      p.gh[k] = 44330 * (1 - (l / 1013.25) ** 0.1903) + rnd() * 20;
      p.temp[k] = surfaceT - 0.0062 * p.gh[k]! + (rnd() - 0.5);
    });
    profiles.push(p);
    const v: Record<string, number> = {};
    if (opts.rh) PROFILE_LEVELS.forEach((l, k) => {
      if (opts.lowMissing && (i + j) % 3 === 0 && k < 3) return;
      v[`relative_humidity_${l}hPa`] = 40 + 55 * rnd();
    });
    values.push(v);
  }));
  return { lons, lats, profiles, values };
}

/** Terrain over the grid's box: mountains, valleys and a little sea (below 0 m). */
function mosaic(width: number, height: number, seed = 7): Mosaic {
  const rnd = random(seed);
  const peaks = Array.from({ length: 12 }, () => ({ x: rnd() * width, y: rnd() * height, h: 800 + rnd() * 2200, r: 40 + rnd() * 200 }));
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let z = -50 + 30 * rnd();
    for (const p of peaks) z += p.h * Math.exp(-((x - p.x) ** 2 + (y - p.y) ** 2) / (2 * p.r * p.r));
    data[y * width + x] = z;
  }
  const mx = (lon: number) => (lon + 180) / 360;
  const my = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
  return { merc: [mx(-123.45), my(50.45), mx(-122.35), my(49.75)], width, height, data, key: `test/${width}x${height}/${seed}` };
}

/** levelLine through the worker's side, its answer crossing to the page as the browser would copy it. */
function throughWorker(g: ReturnType<typeof grid>, m: Mosaic, kinds: LineKind[]): LineResult {
  const kept: WorkerHeights = { current: null };
  const ask: LinesAsk = structuredClone({ seq: 1, mosaicId: 1, mosaic: { merc: m.merc, width: m.width, height: m.height, data: m.data }, maxSize: 400, kinds, packs: [packLineGrid(g)] });
  const answer: LinesAnswer = answerAsk(ask, kept);
  const crossed = structuredClone(answer, { transfer: transfers(answer) });
  return unpackResult(crossed.results[0]!);
}

/** Every number the same, to the bit (NaN included). */
function expectSame(a: LineResult, b: LineResult) {
  expect(b.lines).toEqual(a.lines);
  expect(b.cells.length).toBe(a.cells.length);
  a.cells.forEach((c, i) => { expect(Object.is(b.cells[i]!.lon, c.lon) && Object.is(b.cells[i]!.lat, c.lat) && Object.is(b.cells[i]!.value, c.value)).toBe(true); });
  if (!a.share) { expect(b.share).toBeNull(); return; }
  expect(b.share!.merc).toEqual(a.share.merc);
  expect([b.share!.width, b.share!.height]).toEqual([a.share.width, a.share.height]);
  expect(Buffer.from(b.share!.data.buffer).equals(Buffer.from(a.share.data.buffer))).toBe(true);
}

describe('rain or snow at real height in a worker (Performance fix 2)', () => {
  const cases: [string, ReturnType<typeof grid>, Mosaic, LineKind[]][] = [
    ['both lines, humidity at every node', grid({ rh: true }), mosaic(1100, 900), ['0c', 'wetbulb']],
    ['both lines, the lowest humidity levels missing at some nodes', grid({ rh: true, lowMissing: true, seed: 3 }), mosaic(1536, 1024, 11), ['0c', 'wetbulb']],
    ['no lines asked for (the colours still need the share)', grid({ rh: true, seed: 5 }), mosaic(800, 800, 2), []],
    ['no humidity: no snow line, no share', grid({ seed: 9 }), mosaic(700, 500, 4), ['0c', 'wetbulb']],
    ['a mosaic smaller than the coarse grid (no averaging)', grid({ rh: true, seed: 13 }), mosaic(300, 250, 6), ['0c', 'wetbulb']],
  ];
  for (const [name, g, m, kinds] of cases) {
    it(`gives the same numbers as before: ${name}`, () => {
      const before = levelLineBefore(g, m, kinds);
      // The test means something: lines and a share where they should be.
      if (kinds.includes('0c') && m.width > 500) expect(before.lines['0c'].features.length).toBeGreaterThan(0);
      if (kinds.includes('wetbulb') && m.width > 500 && g.values[0]!['relative_humidity_600hPa'] !== undefined) expect(before.lines.wetbulb.features.length).toBeGreaterThan(0);
      expect(before.share === null).toBe(g.values[0]!['relative_humidity_600hPa'] === undefined);
      expectSame(before, levelLine(g, m, kinds));
      expectSame(before, throughWorker(g, m, kinds));
    });
  }

  it('the page gets the same answer, and the same inputs again cost no work', async () => {
    const g = grid({ rh: true, seed: 21 });
    const m = mosaic(900, 700, 8);
    const before = levelLineBefore(g, m, ['0c', 'wetbulb']);
    const got = await linesFor([g, grid({ rh: true, seed: 22 })], m, ['0c', 'wetbulb']);
    expectSame(before, got![0]!);
    // A new grid object with the same numbers: the answer kept is used again.
    const again = await linesFor([grid({ rh: true, seed: 21 })], m, ['0c', 'wetbulb']);
    expect(again![0]).toBe(got![0]);
    // Anything it reads changed: worked out again.
    const other = await linesFor([g], m, ['0c']);
    expect(other![0]).not.toBe(got![0]);
    const moved = await linesFor([g], mosaic(900, 700, 9), ['0c', 'wetbulb']);
    expect(moved![0]).not.toBe(got![0]);
  });

  it('asks for the terrain again when the worker does not hold it', () => {
    const kept: WorkerHeights = { current: null };
    expect(answerAsk({ seq: 4, mosaicId: 2, maxSize: 400, kinds: ['0c'], packs: [] }, kept)).toEqual({ seq: 4, missing: true, results: [] });
  });
});
