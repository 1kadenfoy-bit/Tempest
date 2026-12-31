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
import { CELLS_KM, STATIONS_REACH_KM, lineOn, readingFor, snowLineAt, wideLines, type LineGrid, type SnowCells, type SnowReading } from '../../core/snow/snow-line';
import { mapTheme } from './map-theme';
import { dayKey } from '../../core/sun/state';
import type { GridRequest } from '../../core/geo/grid-request';
import type { Season } from '../../core/landscape/regions';
import type { Theme } from '../theme/tokens';
import { savedOnlyActive } from '../data/connection';
import { heightsOn, snowDepths, wideSnowDepths } from '../weather/snow-depth';
import { elevationMosaic, tileHeights } from './elevation';
import { stationRows } from './snow-stations';
import { latOf } from '../../core/geo/mercator';
import { L } from './layer-ids';
import { maplibregl } from './maplibre';
import { threeDHere } from './three-d';
import { onSeason, pickedSeason } from './season';
import { springSnowLine } from '../../core/landscape/regions';

/** Snow in daylight, and as it looks on the dark map. */
export const SNOW: Record<Theme, string> = { light: '244, 248, 251', dark: '206, 219, 230' };
/** How white full snow is: a little ground still shows through. */
const FULL = 0.92;
/** The line's soft edge, in metres either side: patches below it, bare ground above it. */
export const SNOW_EDGE_M = 150;
/**
 * From this zoom the lines are worked out valley by valley. Further out, and until those are there, one coarser grid of
 * them over North America draws the same snow (Kaden, Dec 24 2026: "If it's white from snow it should stay that").
 */
const NEAR_ZOOM = 8;
/** That grid: its box (degrees), its squares, about GFS's own, and the terrain its heights are averaged over. */
const WIDE: [number, number, number, number] = [-170, 24, -51, 84], WIDE_STEP = 0.2, WIDE_KM = 13;
const SETTLE_MS = 300;
/** Pieces that failed are asked for again after this, then twice as long each time, and past the second not until the map moves. */
const RETRY_MS = 4000, RETRY_MOST_MS = 60_000;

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

const PROTOCOL = 'tempest-snow';
const SOURCE = 'snow-heights';
/** In place of a day: the snow of a spring picked by hand. */
const SPRING = 'spring';
/** The sharpest tiles made, and their side in pixels: finer than the line is known. */
const MAX_ZOOM = 12, TILE_PX = 256;

// ---- the stations

/** What the stations in a box measure for a day; none when they cannot be read. */
async function stationsIn(box: [number, number, number, number], day: Date): Promise<SnowReading[]> {
  const now = Date.now();
  return (await stationRows(box)).flatMap(({ station: s, observations }) => {
    const r = s.elevation === null ? null : readingFor(observations, day.getTime(), now);
    return r ? [{ lat: s.lat, lon: s.lon, elevation: s.elevation!, ...r }] : [];
  });
}

// ---- the lines

/** `grid` is the best known so far; `final` once the forecast is in it. */
interface Square { made: Promise<LineGrid | null>; grid: LineGrid | null; final: boolean }
const kept = new Map<string, Square>();
/** Squares worked out so far, first guesses included, and who hears of each new one. */
let worked = 0;
/** Times the wide lines were worked out: they change only the pieces far out, and those that had no other. */
let wideWorked = 0;
let onWorked = () => {};

/** Lines worked out stay on the phone, so the snow is there at once when the app is opened again that day. */
const STORED = 'tempest.snow-lines.v1', MOST_STORED = 12;
type StoredLines = [key: string, west: number, south: number, lines: (number | null)[]][];
const stored = (): StoredLines => { try { return JSON.parse(localStorage.getItem(STORED) ?? '[]') as StoredLines; } catch { return []; } };
function readLines(key: string): LineGrid | null {
  const n = BLOCK / STEP + 1, had = stored().find((s) => s[0] === key);
  return had && had[3].length === n * n ? { west: had[1], south: had[2], step: STEP, nx: n, ny: n, lines: Float32Array.from(had[3], (v) => v ?? NaN) } : null;
}
function keepLines(key: string, g: LineGrid): void {
  const all: StoredLines = [...stored().filter((s) => s[0] !== key), [key, g.west, g.south, Array.from(g.lines, (v) => (Number.isFinite(v) ? Math.round(v) : null))]];
  try { localStorage.setItem(STORED, JSON.stringify(all.slice(-MOST_STORED))); } catch { /* full, or not allowed: worked out again next time */ }
}

/** Closer than this (m) two lines draw the same snow: a small part of its soft edge. */
const SAME_M = 10;
export const sameLines = (a: Pick<LineGrid, 'lines'>, b: Pick<LineGrid, 'lines'>): boolean =>
  a.lines.length === b.lines.length && a.lines.every((v, i) => (Number.isFinite(v) ? Math.abs(v - b.lines[i]!) < SAME_M : !Number.isFinite(b.lines[i]!)));

/** The lines over the square of country whose south-west corner is given, for a day; null when no forecast answers. */
function linesOver(west: number, south: number, day: Date): Square {
  const key = `${dayKey(day)}|${west}|${south}`;
  let q = kept.get(key);
  kept.delete(key);
  if (!q) {
    // Lines kept from earlier in the day have the forecast in them: better than the stations' own.
    const guess = (g: LineGrid | null) => { if (g && !fresh.grid) { fresh.grid = g; worked++; onWorked(); } };
    const fresh: Square = q = { grid: readLines(key), final: false, made: Promise.resolve(null) };
    fresh.made = work(west, south, day, guess).catch((err) => { console.warn('no snow line', err); return null; });
    void fresh.made.then((got) => {
      if (got) {
        fresh.final = true;
        // The forecast often only confirms the first guess, or yesterday's lines: the map keeps the snow it has.
        if (!fresh.grid || !sameLines(fresh.grid, got)) { fresh.grid = got; worked++; }
        keepLines(key, got);
        onWorked();
      }
      else setTimeout(() => { if (kept.get(key) === fresh) kept.delete(key); onWorked(); }, AGAIN_MS);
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

/** Those of them already worked out, asking for none: from far off there are hundreds. */
function squaresKept(west: number, south: number, east: number, north: number, day: Date): Square[] {
  const key = dayKey(day);
  return [...kept].filter(([k, q]) => k.startsWith(`${key}|`) && q.grid && q.grid.west < east && q.grid.west + BLOCK > west && q.grid.south < north && q.grid.south + BLOCK > south).map(([, q]) => q);
}
const squareCount = (west: number, south: number, east: number, north: number) =>
  Math.ceil((north - corner(south)) / BLOCK) * Math.ceil((east - corner(west)) / BLOCK);

/** The forecast is read for one square at a time, in the order asked: the middle of the view first. */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(read: () => Promise<T>): Promise<T> {
  const mine = turn.then(read);
  turn = mine.catch(() => undefined);
  return mine;
}

/** `guess` hears the stations' own lines first: they are a small file, while the forecast waits its turn behind the weather's. */
async function work(west: number, south: number, day: Date, guess: (g: LineGrid | null) => void): Promise<LineGrid | null> {
  // The cells reach past the square, so its neighbour finds the same line along the edge they share.
  const cos = Math.max(0.2, Math.cos((Math.min(89, Math.abs(south) + BLOCK) * Math.PI) / 180));
  const mx = Math.ceil(CELLS_KM / 111.32 / cos / CELL_LON) * CELL_LON, my = Math.ceil(CELLS_KM / 111.32 / CELL_LAT) * CELL_LAT;
  const bbox: [number, number, number, number] = [west - mx, south - my, west + BLOCK + mx, south + BLOCK + my];
  const nx = Math.round((BLOCK + 2 * mx) / CELL_LON), ny = Math.round((BLOCK + 2 * my) / CELL_LAT);
  const req: GridRequest = { bbox, nx, ny, key: `snow|${west},${south}`, shift: 0, spacing: CELL_LAT };
  const far = STATIONS_REACH_KM / 111.32;
  const n = BLOCK / STEP + 1;
  const grid = (cells: SnowCells | null, stations: readonly SnowReading[]): LineGrid => {
    const lines = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) lines[j * n + i] = snowLineAt(south + j * STEP, west + i * STEP, cells, stations) ?? NaN;
    return { west, south, step: STEP, nx: n, ny: n, lines };
  };
  const measured = stationsIn([west - far / cos, south - far, west + BLOCK + far / cos, south + BLOCK + far], new Date(dayKey(day)));
  void measured.then((s) => { const g = grid(null, s); if (g.lines.some(Number.isFinite)) guess(g); }).catch(() => undefined);
  const [snow, ground, stations] = await Promise.all([inTurn(() => snowDepths(day, req)), elevationMosaic(bbox, GROUND_ZOOM), measured]);
  if (!snow) return null;
  const lat = new Float32Array(nx * ny), lon = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { lat[j * nx + i] = bbox[1] + (j + 0.5) * CELL_LAT; lon[j * nx + i] = bbox[0] + (i + 0.5) * CELL_LON; }
  return grid({ lat, lon, heights: heightsOn(ground, req, CELL_KM), depths: snow.depths }, stations);
}

/** The lines over all of that, by day: the newest day's alone is kept. */
let wide: { day: string; made: Promise<void>; grid: LineGrid | null } | null = null;
function wideOver(day: Date): LineGrid | null {
  const key = dayKey(day);
  if (wide?.day !== key) {
    const fresh = wide = { day: key, grid: null as LineGrid | null, made: Promise.resolve() };
    fresh.made = (async () => {
      const [w, s, e, n] = WIDE, nx = Math.round((e - w) / WIDE_STEP), ny = Math.round((n - s) / WIDE_STEP);
      const req: GridRequest = { bbox: WIDE, nx, ny, key: 'snow|wide', shift: 0, spacing: WIDE_STEP };
      const [depths, ground] = await Promise.all([wideSnowDepths(day, req), elevationMosaic(WIDE, 4)]);
      if (!depths?.length) throw new Error('no snow depths for the country');
      fresh.grid = wideLines({ west: w, south: s, step: WIDE_STEP, nx, ny, heights: heightsOn(ground, req, WIDE_KM), depths });
      wideWorked++;
      onWorked();
    })().catch((err) => { console.warn('no snow line from far off', err); setTimeout(() => { if (wide === fresh) wide = null; onWorked(); }, AGAIN_MS); });
  }
  return wide.grid;
}
/** The same if it is there already, without asking for it. */
const wideKnown = (day: Date): LineGrid | null => (wide?.day === dayKey(day) ? wide.grid : null);
const inWide = (lon: number, lat: number) => lon >= WIDE[0] && lon <= WIDE[2] && lat >= WIDE[1] && lat <= WIDE[3];

const corner = (v: number) => Math.floor(v / BLOCK) * BLOCK;
const lonOf = (x: number) => x * 360 - 180;

// ---- the tiles

/** A terrain tile as heights above the snow line, as a picture the map reads like terrain; without a day, above a picked spring's. */
async function tile(z: number, x: number, y: number, day: Date | null): Promise<ImageBitmap> {
  const n = 2 ** z, west = lonOf(x / n), east = lonOf((x + 1) / n), north = latOf(y / n), south = latOf((y + 1) / n);
  // Never waited for: the map counts as loading until its tiles are there, and a slow forecast would hold it up.
  const far = !day ? null : z < NEAR_ZOOM ? wideOver(day) : wideKnown(day);
  const grids = !day ? [] : (z < NEAR_ZOOM ? squaresKept(west, south, east, north, day) : squaresIn(west, south, east, north, day)).flatMap((q) => q?.grid ?? []);
  if (day && !far && (z < NEAR_ZOOM || grids.length < squareCount(west, south, east, north))) throw new Error('No snow line here yet');
  const ground = await tileHeights(z, x, y);
  if (!ground) throw new Error('No ground here');
  const lineAt = (lon: number, lat: number) => {
    if (!day) return springSnowLine(lat, lon) ?? NaN;
    // On a piece's own edge the next square may not be among them.
    const g = grids.find((k) => k.west === corner(lon) && k.south === corner(lat)) ?? (far ? null : grids[0]);
    return g ? lineOn(g, lon, lat) : far && inWide(lon, lat) ? lineOn(far, lon, lat) : NaN;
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

/** White above the line, clear below it: a colour for each height over it. A season picked by hand is white all over in winter, and bare in summer and fall; in spring it lies above spring's own line. */
export function snowRamp(theme: Theme, picked: Season | null = null): ExpressionSpecification {
  const white = (a: number) => `rgba(${SNOW[theme]}, ${a})`;
  if (picked && picked !== 'spring') { const all = white(picked === 'winter' ? FULL : 0); return ['interpolate', ['linear'], ['elevation'], -10000, all, 10000, all] as ExpressionSpecification; }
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
  private wideDrawnOf = 0;
  /** Asks again for pieces that failed, a little later each time until the map moves. */
  private again = 0;
  private patience = RETRY_MS;
  private due = false;
  private asked = 0;
  private timer = 0;
  /** Hears each time the snow is worked out or drawn again: the roofs (app/map/three-d.ts). */
  onDrawn: () => void = () => {};

  /** The line the map shows now in its middle (m), or null for no snow. */
  now(): number | null {
    const picked = pickedSeason(), c = picked === 'spring' && this.map?.getCenter().wrap();
    if (this.wanted && c) return springSnowLine(c.lat, c.lng);
    return !this.wanted || (picked && picked !== 'winter') ? null : picked ? -1000 : this.line;
  }

  /** Adds the layer over the ground's colours and under its cliffs, water, shading and weather. */
  attach(map: MapLibreMap): void {
    if (!threeDHere()) return;
    this.map = map;
    maplibregl.addProtocol(PROTOCOL, async (req) => {
      const m = /\/\/(\d+|spring)\/(\d+)\/(\d+)\/(\d+)/.exec(req.url);
      if (!m) throw new Error(`not a snow tile: ${req.url}`);
      try {
        return { data: await tile(Number(m[2]), Number(m[3]), Number(m[4]), m[1] === SPRING ? null : new Date(Number(m[1]))) };
      } catch (err) {
        this.missed = true;
        if (this.patience < RETRY_MOST_MS) this.again ||= window.setTimeout(() => { this.again = 0; this.due = true; this.update(); }, this.patience);
        // Told as an absent tile: the map draws no snow there and says nothing.
        throw Object.assign(err instanceof Error ? err : new Error(String(err)), { status: 404 });
      }
    });
    const later = () => { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.update(), SETTLE_MS); };
    onWorked = later;
    map.on('moveend', () => { this.patience = RETRY_MS; later(); });
    onSeason(() => { this.draw(); if ((pickedSeason() === SPRING) !== (this.day === SPRING)) this.update(); });
    S.cursor.subscribe(() => { if (this.dayNow() !== this.day) later(); });
    later();
  }

  /** The day whose snow the map shows, or a picked spring. */
  private dayNow(): string { return pickedSeason() === SPRING ? SPRING : dayKey(S.cursor.time ?? new Date()); }

  /** Shows or hides the snow (the map's settings, app/map/map-settings.ts). */
  setShown(on: boolean): void {
    const back = on && !this.wanted;
    this.wanted = on;
    this.draw();
    // The view may have moved while it was hidden.
    if (back) this.update();
  }

  /** The day's lines over the view, then the ground drawn from them, and the line in the middle of the view. */
  private update(): void {
    const map = this.map;
    if (!map || !this.wanted || !navigator.onLine || savedOnlyActive()) return;
    const day = this.dayNow();
    if (day === SPRING) { if (day !== this.day || (this.missed && this.due)) this.point(map, day); this.draw(); return; }
    const at = new Date(day), c = map.getCenter().wrap(), b = map.getBounds();
    const reach = (edge: number, middle: number) => Math.min(REACH, Math.max(0, Math.abs(edge - middle)));
    const near = map.getZoom() >= NEAR_ZOOM;
    // The middle of the view first, then the squares around it. The wide lines wait for it, ready for zooming out.
    const middle = near ? linesOver(corner(c.lng), corner(c.lat), at) : null;
    const far = !middle || middle.final ? wideOver(at) : wideKnown(at), g = middle?.grid ?? far;
    const squares = !near ? [] : squaresIn(c.lng - reach(b.getWest(), map.getCenter().lng), c.lat - reach(b.getSouth(), c.lat), c.lng + reach(b.getEast(), map.getCenter().lng), c.lat + reach(b.getNorth(), c.lat), at);
    if ((far || squares.some((q) => q.grid)) && (day !== this.day || worked > this.drawnOf || (wideWorked > this.wideDrawnOf && (!near || this.missed)) || (this.missed && this.due))) this.point(map, day);
    const line = g && (g !== far || inWide(c.lng, c.lat)) ? lineOn(g, c.lng, c.lat) : NaN;
    this.line = Number.isFinite(line) ? Math.round(line) : null;
    this.draw();
  }

  /** Has the map ask for a day's pieces, those it could not get before included. */
  private point(map: MapLibreMap, day: string): void {
    this.day = day;
    if (this.due) this.patience = Math.min(RETRY_MOST_MS, this.patience * 2);
    this.missed = this.due = false;
    this.drawnOf = worked;
    this.wideDrawnOf = wideWorked;
    const tiles = [`${PROTOCOL}://${day === SPRING ? SPRING : new Date(day).getTime()}/{z}/{x}/{y}?${++this.asked}`];
    const source = map.getSource(SOURCE) as RasterDEMTileSource | undefined;
    if (source) { source.setTiles(tiles); return; }
    map.addSource(SOURCE, { type: 'raster-dem', tiles, encoding: 'terrarium', tileSize: 512, maxzoom: MAX_ZOOM });
    map.addLayer({
      id: L.snow, type: 'color-relief', source: SOURCE, layout: { visibility: 'none' },
      paint: { 'color-relief-color': snowRamp(mapTheme(), pickedSeason()) },
    }, map.getLayer(L.woods) ? L.woods : L.cliffs);
  }

  /** Draws the snow as it stands: after a change of the line, of the theme, or of the switch. */
  draw(): void {
    const map = this.map;
    this.onDrawn();
    if (!map?.getLayer(L.snow)) return;
    // Until the day's own pieces are asked for, a picked spring's are not shown as today's snow.
    const stale = this.day === SPRING && !pickedSeason();
    map.setPaintProperty(L.snow, 'color-relief-color', snowRamp(mapTheme(), pickedSeason()));
    map.setLayoutProperty(L.snow, 'visibility', this.wanted && !stale ? 'visible' : 'none');
    document.body.dataset.snowLine = this.now() === null ? '' : String(this.now());
  }
}

export const groundSnow = new GroundSnow();
