// Snow on the ground (Maps section): the ground drawn white where snow lies on
// the day being looked at, and in its own colours, forest green and rock, below.
//
// The line between them is the app's own estimate. The models give one snow
// depth for each of their cells (HRDPS 2.5 km for its two days; GFS 13 km after
// that and elsewhere), which smooths peaks and valleys together, while snow here
// mostly follows height. So for places a quarter of a degree apart the height
// that best splits white from bare is worked out, from the models' cells and
// the weather stations nearby that measure snow (core/snow/snow-line.ts), and
// blended between them: the line differs from valley to valley, and does not
// move when the map does. It is a picture of the ground, not a reading: the
// Sun layer counts with a line of its own (core/sun/correction.ts).
//
// The map gets each terrain tile again as heights above that line, and colours
// those: white above it, clear below.
//
// Drawn in 3D only: it covers the whole screen once more, which a machine
// without a graphics chip has no time for.
import type { ExpressionSpecification, Map as MapLibreMap, RasterDEMTileSource } from 'maplibre-gl';
import { S } from '../state';
import { cellKeys, fetchCell, fetchIndex, type RelayStation } from '../../adapters/station-relay/relay';
import { CELLS_KM, STATIONS_REACH_KM, lineOn, readingFor, snowLineAt, type LineGrid, type SnowReading } from '../../core/snow/snow-line';
import { dayKey } from '../../core/sun/state';
import type { GridRequest } from '../../core/geo/grid-request';
import type { Season } from '../../core/landscape/regions';
import type { Theme } from '../theme/tokens';
import { savedOnlyActive } from '../data/connection';
import { heightsOn, snowDepths } from '../weather/snow-depth';
import { elevationMosaic, tileHeights } from './elevation';
import { latOf } from '../../core/geo/mercator';
import { L } from './layer-ids';
import { maplibregl } from './maplibre';
import { threeDHere } from './three-d';
import { onSeason, pickedSeason } from './season';

/** Snow in daylight, and as it looks on the dark map. */
export const SNOW: Record<Theme, string> = { light: '244, 248, 251', dark: '206, 219, 230' };
/** How white full snow is: a little ground still shows through. */
const FULL = 0.92;
/** The line's soft edge, in metres either side: patches below it, bare ground above it. */
export const SNOW_EDGE_M = 150;
/** Fades in over a zoom: further out the country is too wide to work out. */
const FROM_ZOOM = 7;
const FULL_ZOOM = 8;
const SETTLE_MS = 300;

/** The lines are worked out in squares this wide (degrees), at places this far apart. */
const BLOCK = 2, STEP = 0.25;
/** The models' cells as read, in degrees: about 2.8 km each way in BC. */
const CELL_LAT = 0.025, CELL_LON = 0.04;
const CELL_KM = 2.5;
/** The ground's average over a cell is read from terrain at this zoom, about 400 m a pixel here: a few pieces for all of a square. */
const GROUND_ZOOM = 7;
/** Squares of lines kept: a week of days over one mountain. */
const KEPT = 24;
/** A square no forecast answered for is not asked again before this. */
const AGAIN_MS = 60_000;
/** A leaning view reaches to the horizon: squares further than this from its middle (degrees) wait until they are nearer. */
const REACH = 2;
/** Station files are read again after this. */
const STATIONS_MS = 30 * 60_000;

const PROTOCOL = 'tempest-snow';
const SOURCE = 'snow-heights';
/** The sharpest tiles made, and their side in pixels: finer than the line is known. */
const MAX_ZOOM = 12, TILE_PX = 256;

// ---- the stations

let stationIndex: { at: number; cells: Promise<ReadonlySet<string>> } | null = null;
const stationCells = new Map<string, { at: number; rows: Promise<RelayStation[]> }>();

/** What the stations in a box measure for a day; none when they cannot be read. */
async function stationsIn(box: [number, number, number, number], day: Date): Promise<SnowReading[]> {
  const now = Date.now();
  if (!stationIndex || now - stationIndex.at > STATIONS_MS) stationIndex = { at: now, cells: fetchIndex().then((i) => i.cells) };
  const there = await stationIndex.cells.catch(() => { stationIndex = null; return new Set<string>(); });
  const lists = await Promise.all(cellKeys(box).filter((k) => there.has(k)).map((k) => {
    let had = stationCells.get(k);
    if (!had || now - had.at > STATIONS_MS) stationCells.set(k, had = { at: now, rows: fetchCell(k) });
    return had.rows.catch(() => { stationCells.delete(k); return []; });
  }));
  return lists.flat().flatMap(({ station: s, observations }) => {
    if (s.elevation === null || s.lon < box[0] || s.lon > box[2] || s.lat < box[1] || s.lat > box[3]) return [];
    const r = readingFor(observations, day.getTime(), now);
    return r ? [{ lat: s.lat, lon: s.lon, elevation: s.elevation, ...r }] : [];
  });
}

// ---- the lines

interface Square { made: Promise<LineGrid | null>; grid: LineGrid | null }
const kept = new Map<string, Square>();
/** Squares worked out so far, and who hears of each new one. */
let worked = 0;
let onWorked = () => {};

/** The lines over the square of country whose south-west corner is given, for a day; null when no forecast answers. */
function linesOver(west: number, south: number, day: Date): Square {
  const key = `${dayKey(day)}|${west}|${south}`;
  let q = kept.get(key);
  kept.delete(key);
  if (!q) {
    const fresh: Square = q = { grid: null, made: work(west, south, day).catch((err) => { console.warn('no snow line', err); return null; }) };
    void fresh.made.then((got) => {
      fresh.grid = got;
      if (got) { worked++; onWorked(); }
      else setTimeout(() => { if (kept.get(key) === fresh) kept.delete(key); }, AGAIN_MS);
    });
  }
  kept.set(key, q);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return q;
}

/** The squares a box touches. */
function squaresIn(west: number, south: number, east: number, north: number, day: Date): Square[] {
  const out: Square[] = [];
  for (let b = corner(south); b < north; b += BLOCK) for (let a = corner(west); a < east; a += BLOCK) out.push(linesOver(a, b, day));
  return out;
}

async function work(west: number, south: number, day: Date): Promise<LineGrid | null> {
  // The cells reach past the square, so its neighbour finds the same line along the edge they share.
  const cos = Math.max(0.2, Math.cos((Math.min(89, Math.abs(south) + BLOCK) * Math.PI) / 180));
  const mx = Math.ceil(CELLS_KM / 111.32 / cos / CELL_LON) * CELL_LON, my = Math.ceil(CELLS_KM / 111.32 / CELL_LAT) * CELL_LAT;
  const bbox: [number, number, number, number] = [west - mx, south - my, west + BLOCK + mx, south + BLOCK + my];
  const nx = Math.round((BLOCK + 2 * mx) / CELL_LON), ny = Math.round((BLOCK + 2 * my) / CELL_LAT);
  const req: GridRequest = { bbox, nx, ny, key: `snow|${west},${south}`, shift: 0, spacing: CELL_LAT };
  const far = STATIONS_REACH_KM / 111.32;
  const [snow, ground, stations] = await Promise.all([
    snowDepths(day, req), elevationMosaic(bbox, GROUND_ZOOM),
    stationsIn([west - far / cos, south - far, west + BLOCK + far / cos, south + BLOCK + far], new Date(dayKey(day))),
  ]);
  if (!snow) return null;
  const lat = new Float32Array(nx * ny), lon = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { lat[j * nx + i] = bbox[1] + (j + 0.5) * CELL_LAT; lon[j * nx + i] = bbox[0] + (i + 0.5) * CELL_LON; }
  const cells = { lat, lon, heights: heightsOn(ground, req, CELL_KM), depths: snow.depths };
  const n = BLOCK / STEP + 1, lines = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) lines[j * n + i] = snowLineAt(south + j * STEP, west + i * STEP, cells, stations) ?? NaN;
  return { west, south, step: STEP, nx: n, ny: n, lines };
}

const corner = (v: number) => Math.floor(v / BLOCK) * BLOCK;
const lonOf = (x: number) => x * 360 - 180;

// ---- the tiles

/** A terrain tile as heights above the snow line, as a picture the map reads like terrain. */
async function tile(z: number, x: number, y: number, day: Date): Promise<ImageBitmap> {
  const n = 2 ** z, west = lonOf(x / n), east = lonOf((x + 1) / n), north = latOf(y / n), south = latOf((y + 1) / n);
  // Never waited for: the map counts as loading until its tiles are there, and a slow forecast would hold it up.
  const grids = squaresIn(west, south, east, north, day).map((q) => q.grid);
  if (grids.some((g) => !g)) throw new Error('No snow line here yet');
  const ground = await tileHeights(z, x, y);
  if (!ground) throw new Error('No ground here');
  const lineAt = (lon: number, lat: number) => {
    const g = grids.find((k) => k!.west === corner(lon) && k!.south === corner(lat)) ?? grids[0]!;
    return lineOn(g!, lon, lat);
  };
  // The line bends so slowly that a few places across a tile hold it.
  const parts = 8, side = parts + 1, lines = new Float32Array(side * side);
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) lines[j * side + i] = lineAt(west + ((east - west) * i) / parts, latOf((y + j / parts) / n));
  const skip = ground.width / TILE_PX, out = new Uint8ClampedArray(TILE_PX * TILE_PX * 4);
  for (let py = 0; py < TILE_PX; py++) {
    const v = ((py + 0.5) / TILE_PX) * parts, j = Math.min(parts - 1, Math.floor(v)), fv = v - j;
    for (let px = 0; px < TILE_PX; px++) {
      const u = ((px + 0.5) / TILE_PX) * parts, i = Math.min(parts - 1, Math.floor(u)), fu = u - i, k = j * side + i;
      const line = (lines[k]! * (1 - fu) + lines[k + 1]! * fu) * (1 - fv) + (lines[k + side]! * (1 - fu) + lines[k + side + 1]! * fu) * fv;
      const h = ground.data[Math.floor((py + 0.5) * skip) * ground.width + Math.floor((px + 0.5) * skip)]!;
      // Where no line is known, no snow is claimed.
      const over = Number.isFinite(line) ? h - line : -9999, at = (py * TILE_PX + px) * 4, code = (over + 32768) * 256;
      out[at] = code >> 16; out[at + 1] = (code >> 8) & 255; out[at + 2] = code & 255; out[at + 3] = 255;
    }
  }
  return createImageBitmap(new ImageData(out, TILE_PX, TILE_PX), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

/** White above the line, clear below it: a colour for each height over it. A season picked by hand is white all over in winter, and bare in summer and fall. */
export function snowRamp(theme: Theme, picked: Season | null = null): ExpressionSpecification {
  const white = (a: number) => `rgba(${SNOW[theme]}, ${a})`;
  if (picked) { const all = white(picked === 'winter' ? FULL : 0); return ['interpolate', ['linear'], ['elevation'], -10000, all, 10000, all] as ExpressionSpecification; }
  return ['interpolate', ['linear'], ['elevation'], -SNOW_EDGE_M, white(0), SNOW_EDGE_M, white(FULL)] as ExpressionSpecification;
}

class GroundSnow {
  private map: MapLibreMap | null = null;
  /** Wanted on the map: the Map options switch is on, and the ground is not the satellite picture. */
  private wanted = true;
  /** The line in the middle of the map (m), or null while none is known. */
  private line: number | null = null;
  private day = '';
  /** A piece could not be made, its lines not being there yet: asked for again once more of them are. */
  private missed = false;
  /** Squares worked out when the map was last told to ask. */
  private drawnOf = 0;
  private asked = 0;
  private seq = 0;
  private timer = 0;

  /** The line the map shows now in its middle (m), or null for no snow. */
  now(): number | null {
    const picked = pickedSeason();
    return !this.wanted || (picked && picked !== 'winter') ? null : picked ? -1000 : this.line;
  }

  /** Adds the layer over the ground's colours and under its cliffs, water, shading and weather. */
  attach(map: MapLibreMap): void {
    if (!threeDHere()) return;
    this.map = map;
    maplibregl.addProtocol(PROTOCOL, async (req) => {
      const m = /\/\/(\d+)\/(\d+)\/(\d+)\/(\d+)/.exec(req.url);
      if (!m) throw new Error(`not a snow tile: ${req.url}`);
      try {
        return { data: await tile(Number(m[2]), Number(m[3]), Number(m[4]), new Date(Number(m[1]))) };
      } catch (err) {
        this.missed = true;
        // Told as an absent tile: the map draws no snow there and says nothing.
        throw Object.assign(err instanceof Error ? err : new Error(String(err)), { status: 404 });
      }
    });
    const later = () => { clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.update(), SETTLE_MS); };
    onWorked = () => { if (this.missed) later(); };
    map.on('moveend', later);
    onSeason(() => this.draw());
    S.cursor.subscribe(() => { if (this.dayNow() !== this.day) later(); });
    later();
  }

  private dayNow(): string { return dayKey(S.cursor.time ?? new Date()); }

  /** Shows or hides the snow (the map's settings, app/map/map-settings.ts). */
  setShown(on: boolean): void {
    const back = on && !this.wanted;
    this.wanted = on;
    this.draw();
    // The view may have moved while it was hidden.
    if (back) void this.update();
  }

  /** The day's lines over the view, then the ground drawn from them, and the line in the middle of the view. */
  private async update(): Promise<void> {
    const map = this.map;
    if (!map || !this.wanted || map.getZoom() < FROM_ZOOM || !navigator.onLine || savedOnlyActive()) return;
    const mine = ++this.seq, day = this.dayNow(), at = new Date(day), c = map.getCenter().wrap(), b = map.getBounds();
    const reach = (edge: number, middle: number) => Math.min(REACH, Math.max(0, Math.abs(edge - middle)));
    const squares = squaresIn(c.lng - reach(b.getWest(), map.getCenter().lng), c.lat - reach(b.getSouth(), c.lat), c.lng + reach(b.getEast(), map.getCenter().lng), c.lat + reach(b.getNorth(), c.lat), at);
    // The first to come is drawn at once; the others follow as they arrive (onWorked).
    await Promise.race(squares.map((q) => q.made));
    if (mine !== this.seq) return;
    if (squares.some((q) => q.grid) && (day !== this.day || (this.missed && worked > this.drawnOf))) this.point(map, day);
    const g = await linesOver(corner(c.lng), corner(c.lat), at).made;
    if (mine !== this.seq) return;
    const line = g ? lineOn(g, c.lng, c.lat) : NaN;
    this.line = Number.isFinite(line) ? Math.round(line) : null;
    this.draw();
  }

  /** Has the map ask for a day's pieces, those it could not get before included. */
  private point(map: MapLibreMap, day: string): void {
    this.day = day;
    this.missed = false;
    this.drawnOf = worked;
    const tiles = [`${PROTOCOL}://${new Date(day).getTime()}/{z}/{x}/{y}?${++this.asked}`];
    const source = map.getSource(SOURCE) as RasterDEMTileSource | undefined;
    if (source) { source.setTiles(tiles); return; }
    map.addSource(SOURCE, { type: 'raster-dem', tiles, encoding: 'terrarium', tileSize: 512, minzoom: FROM_ZOOM, maxzoom: MAX_ZOOM });
    map.addLayer({
      id: L.snow, type: 'color-relief', source: SOURCE, minzoom: FROM_ZOOM, layout: { visibility: 'none' },
      paint: { 'color-relief-color': snowRamp(S.settings.theme(), pickedSeason()), 'color-relief-opacity': ['interpolate', ['linear'], ['zoom'], FROM_ZOOM, 0, FULL_ZOOM, 1] },
    }, L.cliffs);
  }

  /** Draws the snow as it stands: after a change of the line, of the theme, or of the switch. */
  draw(): void {
    const map = this.map;
    if (!map?.getLayer(L.snow)) return;
    map.setPaintProperty(L.snow, 'color-relief-color', snowRamp(S.settings.theme(), pickedSeason()));
    map.setLayoutProperty(L.snow, 'visibility', this.wanted ? 'visible' : 'none');
    document.body.dataset.snowLine = this.now() === null ? '' : String(this.now());
  }
}

export const groundSnow = new GroundSnow();
