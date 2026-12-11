// Starter-library seam. The only module that imports the GPL-2.0 library
// (@openmeteo/weather-map-layer). Since M3 it only reads Open-Meteo's .om map
// files (values at a point, or a box resampled to latitude/longitude); the
// drawing is the app's own (render/grid-gl). The library's file decoder
// (@openmeteo/file-reader) is GPL-2.0 too.
import {
  GridFactory,
  defaultDerivationRules,
  defaultOmProtocolSettings,
  domainOptions,
  getDomainBoundary,
  getProtocolInstance,
  type OmProtocolSettings,
} from '@openmeteo/weather-map-layer';
import { stopwatch } from '../../core/perf/stopwatch';
import { pool } from './om-reader';

// Reader settings. Since M3 the app draws with its own renderer
// (render/grid-gl); the starter library only reads the model files.
const settings: OmProtocolSettings = {
  ...defaultOmProtocolSettings,
  colorScales: { ...defaultOmProtocolSettings.colorScales },
  fileReaderConfig: {
    ...defaultOmProtocolSettings.fileReaderConfig,
    derivationRules: [...defaultDerivationRules],
  },
  maxStatesWithData: 4,
};

/** Whether the page can share decoded data with workers (the fast path). */
export function fastPathAvailable(): boolean {
  return typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated === true;
}

/** A box of the model's own grid cells, as read from one step's file. */
export interface NativeBox {
  model: string;
  ranges: { start: number; end: number }[];
  /** Values per variable, in the file's own cell order. */
  values: Record<string, Float32Array>;
}

function domainFor(model: string) {
  const domain = domainOptions.find((d) => d.value === model);
  if (!domain) throw new Error(`Unknown model ${model}`);
  return domain;
}

/**
 * The library's file reader, sharing the app's one reader per file
 * (om-reader.ts, `pool`). Each file's size is then asked once, whichever
 * reader opens it first: before Dec 11 the precipitation fill (this reader)
 * and the pin's series and saving (om-reader.ts) each asked it, so a step
 * both read was asked twice (e2e/requests.spec.ts). The library keeps its
 * pool in a private field with the same two calls (withReader, clear); if a
 * later version changes that, it keeps its own and nothing else changes.
 */
let shared = false;
function libraryReader() {
  const reader = getProtocolInstance(settings).omFileReader;
  if (!shared) {
    shared = true;
    const r = reader as unknown as { backendPool?: { withReader?: unknown; clear?: unknown } };
    if (r.backendPool && typeof r.backendPool.withReader === 'function' && typeof r.backendPool.clear === 'function') r.backendPool = pool;
  }
  return reader;
}

/** Read the model cells covering a box (plus a margin) from one step's file. */
export async function readNativeBox(model: string, fileUrl: string, variables: string[], bbox: [number, number, number, number], stepHours = 1): Promise<NativeBox> {
  const domain = domainFor(model);
  const [w, s, e, n] = bbox;
  const pad = 0.05;
  const ranges = GridFactory.create(domain.grid).getCoveringRanges(s - pad, w - pad, n + pad, e + pad);
  const reader = libraryReader();
  const values: Record<string, Float32Array> = {};
  for (const v of variables) {
    const data = await stopwatch.wait('Weather file: download and unpack', reader.readVariable(fileUrl, v, ranges, undefined, { deltaTimeHours: stepHours, domain }));
    values[v] = stopwatch.time('Weather file: copy out', () => Float32Array.from(data.values ?? []));
  }
  return { model, ranges, values };
}

/**
 * Resample model cells onto a regular latitude/longitude grid (rows south to
 * north). `mean`: for the coarse grids of the globe zoomed out (task 8), each
 * cell is the mean of the model cells inside it, so the picture does not
 * speckle from picking one model cell in ten; otherwise the model cells are
 * blended linearly, as before.
 */
function regridNativeUntimed(box: NativeBox, variable: string, bbox: [number, number, number, number], nx: number, ny: number, mean = false, missing = 0): Float32Array {
  const grid = GridFactory.create(domainFor(box.model).grid, box.ranges);
  const src = box.values[variable];
  const [w, s, e, n] = bbox;
  const dst = new Float32Array(nx * ny);
  if (!src || !src.length) return dst;
  if (mean) return meanRegrid(grid, src, bbox, nx, ny, dst, missing);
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

/** Each cell the mean of the model cells inside it; a cell holding none is blended linearly. */
function meanRegrid(grid: ReturnType<typeof GridFactory.create>, src: Float32Array, bbox: [number, number, number, number], nx: number, ny: number, dst: Float32Array, missing: number): Float32Array {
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

/** The nearest model cell's value at a point (as Open-Meteo's point forecast reads it). */
export function sampleNative(box: NativeBox, variable: string, lat: number, lon: number): number {
  const src = box.values[variable];
  if (!src || !src.length) return NaN;
  return GridFactory.create(domainFor(box.model).grid, box.ranges).getInterpolatedValue(src, lat, lon, 'nearest');
}

/**
 * Read variables from one step's file for a box, and resample them onto a
 * regular latitude/longitude grid (rows south to north). The model grid
 * (rotated for HRDPS) never leaves this seam.
 */
export async function readRegularGrid(
  model: string,
  fileUrl: string,
  variables: string[],
  bbox: [number, number, number, number],
  nx: number,
  ny: number,
  stepHours = 1,
  mean = false,
): Promise<Record<string, Float32Array>> {
  const box = await readNativeBox(model, fileUrl, variables, bbox, stepHours);
  return Object.fromEntries(variables.map((v) => [v, regridNative(box, v, bbox, nx, ny, mean)]));
}
export { coveringRanges } from './om-reader';

/**
 * A model's area outline as a closed ring of [longitude, latitude] corners,
 * as the starter library computes it from the model's grid (the source
 * catalogue reads it, adapters/openmeteo-maps/catalogue.ts). A ring going
 * once round a pole ends 360° east of where it starts.
 */
export function domainOutline(model: string): [number, number][] {
  return getDomainBoundary(domainFor(model)).map(([lon, lat]) => [lon, lat]);
}

// Timed for the ?perf speed test (core/perf/stopwatch.ts); untimed for everyone else.
export const regridNative = stopwatch.timed('Weather file: fit to the map grid', regridNativeUntimed);
