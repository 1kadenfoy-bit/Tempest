// Performance fix 14 (Dec 11): fitting a weather file to the map grid, several
// variables at once and in a worker, gives the same numbers as before.
// `regridBefore` and `meanBefore` below are regridNative exactly as it was on
// main before the fix (render/openmeteo-starter/index.ts at c8ecb94).
import { describe, expect, it } from 'vitest';
import { GridFactory, domainOptions } from '@openmeteo/weather-map-layer';
import { coveringRanges, regridMany, type NativeBox } from './index';
import { answerRegrid } from './regrid-ask';
import { regridAsync } from './regrid';
import { gridRequests } from '../../core/geo/grid-request';

function domainFor(model: string) {
  const domain = domainOptions.find((d) => d.value === model);
  if (!domain) throw new Error(`Unknown model ${model}`);
  return domain;
}

function regridBefore(box: NativeBox, variable: string, bbox: [number, number, number, number], nx: number, ny: number, mean = false, missing = 0): Float32Array {
  const grid = GridFactory.create(domainFor(box.model).grid, box.ranges);
  const src = box.values[variable];
  const [w, s, e, n] = bbox;
  const dst = new Float32Array(nx * ny);
  if (!src || !src.length) return dst;
  if (mean) return meanBefore(grid, src, bbox, nx, ny, dst, missing);
  for (let j = 0; j < ny; j++) {
    const lat = s + ((j + 0.5) / ny) * (n - s);
    for (let i = 0; i < nx; i++) {
      const lon = w + ((i + 0.5) / nx) * (e - w);
      const val = grid.getLinearInterpolatedValue(src, lat, lon);
      dst[j * nx + i] = Number.isFinite(val) ? val : missing;
    }
  }
  return dst;
}

function meanBefore(grid: ReturnType<typeof GridFactory.create>, src: Float32Array, bbox: [number, number, number, number], nx: number, ny: number, dst: Float32Array, missing: number): Float32Array {
  const [w, s, e, n] = bbox;
  const sum = new Float64Array(nx * ny);
  const count = new Uint32Array(nx * ny);
  const kx = nx / (e - w), ky = ny / (n - s);
  grid.forEachPoint((p) => {
    const v = src[p.index]!;
    if (!Number.isFinite(v)) return;
    let lon = p.lon;
    if (lon < w) lon += 360;
    else if (lon >= e) lon -= 360;
    const i = Math.floor((lon - w) * kx), j = Math.floor((p.lat - s) * ky);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return;
    const k = j * nx + i;
    sum[k] = sum[k]! + v;
    count[k] = count[k]! + 1;
  });
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (count[k]) { dst[k] = sum[k]! / count[k]!; continue; }
      const val = grid.getLinearInterpolatedValue(src, s + ((j + 0.5) / ny) * (n - s), w + ((i + 0.5) / nx) * (e - w));
      dst[k] = Number.isFinite(val) ? val : missing;
    }
  }
  return dst;
}

/** A steady random sequence. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

/** A box of a model's cells over `bbox`, three variables of smooth values with gaps (NaN). */
function box(model: string, bbox: [number, number, number, number], seed: number): NativeBox {
  const ranges = coveringRanges(model, bbox);
  const n = ranges.reduce((a, r) => a * (r.end - r.start), 1);
  const rnd = random(seed);
  const make = (scale: number, gaps: number) => Float32Array.from({ length: n }, (_, i) => (rnd() < gaps ? NaN : Math.sin(i / 97) * scale + rnd() * 3));
  return { model, ranges, values: { a: make(20, 0), b: make(80, 0.02), c: make(5, 0.3) } };
}

const same = (a: Float32Array, b: Float32Array) => a.length === b.length && Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

describe('fitting weather files to the map grid (Performance fix 14)', () => {
  const views: [string, [number, number, number, number], number][] = [
    ['North America zoomed out', [-150, 15, -50, 70], 2],
    ['BC at zoom 3', [-135, 45, -110, 60], 3],
    ['BC close in', [-124, 49, -122, 50.5], 9],
  ];
  for (const model of ['cmc_gem_hrdps', 'cmc_gem_rdps_10km', 'ncep_hrrr_conus', 'cmc_gem_gdps_15km', 'ncep_gfs025']) {
    for (const [name, screen, zoom] of views) {
      it(`${model}, ${name}: the same numbers as before, to the bit`, () => {
        for (const req of gridRequests(screen, zoom)) {
          const b = box(model, req.bbox, zoom * 7);
          for (const mean of [true, false]) {
            for (const missing of [0, NaN]) {
              const now = regridMany(b, ['a', 'b', 'c', 'absent'], req.bbox, req.nx, req.ny, mean, missing);
              for (const v of ['a', 'b', 'c', 'absent']) expect(same(regridBefore(b, v, req.bbox, req.nx, req.ny, mean, missing), now[v]!), `${v}, mean ${mean}`).toBe(true);
            }
          }
          // Through the worker's side, crossing as the browser copies it.
          const ask = structuredClone({ id: 1, box: b, variables: ['a', 'b', 'c'], bbox: req.bbox, nx: req.nx, ny: req.ny, mean: true, missing: NaN });
          const answer = structuredClone(answerRegrid(ask));
          for (const v of ['a', 'b', 'c']) expect(same(regridBefore(b, v, req.bbox, req.nx, req.ny, true, NaN), answer.values[v]!)).toBe(true);
        }
        // HRDPS zoomed out is 3.3 million model cells, compared both ways in twelve ways: seconds on GitHub's machines.
      }, 60_000);
    }
  }

  it('the page gets the same answer when no worker can start (here)', async () => {
    const req = gridRequests([-135, 45, -110, 60], 3)[0]!;
    const b = box('cmc_gem_hrdps', req.bbox, 3);
    const got = await regridAsync(b, ['a', 'c'], req.bbox, req.nx, req.ny, true, NaN);
    expect(same(regridBefore(b, 'a', req.bbox, req.nx, req.ny, true, NaN), got.a!)).toBe(true);
    expect(same(regridBefore(b, 'c', req.bbox, req.nx, req.ny, true, NaN), got.c!)).toBe(true);
  });
});
