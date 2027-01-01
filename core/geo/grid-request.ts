// Which grid to ask for, for a map view: the view's box snapped outward to a
// lattice (so small pans reuse the same grid), clipped to a limit, at a
// resolution that suits the zoom. Pure logic.
//
// Weather everywhere (Dec 4, docs/tasks/globe.md, task 8): the limit is the
// world (the map's own edge at about 85° north and south), the spacing grows
// to 1° on the globe zoomed out, and a view across the 180° line is asked for
// as two pieces, each drawn where the screen shows it.

export type BBox = [west: number, south: number, east: number, north: number];

/** `shift`: degrees of longitude to add when drawing, so the piece lands where the screen shows it (a view past the 180° line). */
export interface GridRequest { bbox: BBox; nx: number; ny: number; key: string; shift: number; spacing: number }

/** From this spacing on (the grids below zoom 4, the globe zoomed out), a grid cell is the mean of the model cells inside it rather than a blend of the nearest. */
export const MEAN_FROM = 0.125;

/** The map's own edge: Web Mercator stops at about 85.05° north and south, and so does the globe's picture. */
export const MAP_LAT = 85.05;
/** The whole map. */
export const WORLD_LIMIT: BBox = [-180, -MAP_LAT, 180, MAP_LAT];

/** About 2.5 km, HRDPS's own spacing. */
const NATIVE = 0.0225;
/** From this zoom a model's squares of 2.5 km can be told apart. */
const FINEST_FROM = 9;

/**
 * Grid spacing in degrees of latitude for a zoom: model-native close in,
 * coarser far out. From zoom 4 in, as before Dec 4. Below zoom 4 (the globe
 * zoomed out, task 8) a cell stays about 2.5 screen points or less across at
 * the view's middle latitude `lat` (the map is drawn larger towards the poles
 * at the same zoom): one of 0.125°, 0.25°, 0.5° or 1°.
 * A model finer than HRDPS (`finest`, degrees) is read at its own spacing from FINEST_FROM in.
 */
export function spacingForZoom(zoom: number, lat = 0, finest = NATIVE): number {
  if (zoom >= FINEST_FROM) return Math.min(NATIVE, finest);
  if (zoom >= 8) return NATIVE;
  if (zoom >= 6.5) return 0.045;
  if (zoom >= 4) return 0.09;
  const degPerPoint = (360 / (512 * 2 ** zoom)) * Math.cos((Math.min(80, Math.abs(lat)) * Math.PI) / 180);
  const want = 2.5 * degPerPoint;
  return [1, 0.5, 0.25].find((d) => d <= want) ?? 0.125;
}

/** At most this many cells in one grid (a 1° whole Earth is about 61,000). */
export const MAX_CELLS = 250_000;

/** A longitude brought into -180..180. */
export const wrapLon = (lon: number): number => ((((lon + 180) % 360) + 360) % 360) - 180;

/** A place the forecast services can be asked for: longitude in -180..180, latitude in -90..90. */
export const askable = (lat: number, lon: number): { lat: number; lon: number } => ({ lat: Math.max(-90, Math.min(90, lat)), lon: Math.round(wrapLon(lon) * 1e6) / 1e6 });

/**
 * The snap lattice for a spacing: 1° close in (as before Dec 4), coarser with
 * the coarse grids so a pan of the globe reuses the same grid.
 */
export const snapFor = (spacing: number): number => Math.max(1, spacing * 10);

export function gridRequest(view: BBox, zoom: number, limit: BBox, snap?: number, lat = 0, finest?: number): GridRequest | null {
  snap ??= snapFor(spacingForZoom(zoom, lat));
  const w = Math.max(limit[0], Math.floor(view[0] / snap) * snap);
  const s = Math.max(limit[1], Math.floor(view[1] / snap) * snap);
  const e = Math.min(limit[2], Math.ceil(view[2] / snap) * snap);
  const n = Math.min(limit[3], Math.ceil(view[3] / snap) * snap);
  if (w >= e || s >= n) return null;
  let dLat = spacingForZoom(zoom, lat, finest);
  // Square-ish cells on the ground: longitude steps widen with latitude.
  const widen = 1 / Math.max(0.05, Math.cos((((s + n) / 2) * Math.PI) / 180));
  const size = (d: number) => ({ nx: Math.max(2, Math.round((e - w) / (d * widen))), ny: Math.max(2, Math.round((n - s) / d)) });
  let { nx, ny } = size(dLat);
  while (nx * ny > MAX_CELLS) { dLat *= 2; ({ nx, ny } = size(dLat)); }
  return { bbox: [w, s, e, n], nx, ny, key: `${w},${s},${e},${n}@${dLat}`, shift: 0, spacing: dLat };
}

/**
 * The grids for a view on the map, whose west and east may run past ±180°
 * (MapLibre's own bounds): one piece, or two where the view crosses the 180°
 * line, each read in -180..180 and drawn shifted back to where the screen
 * shows it. A view that goes all the way round (the globe zoomed out) is the
 * whole Earth once.
 */
export function gridRequests(view: BBox, zoom: number, limit: BBox = WORLD_LIMIT, finest?: number): GridRequest[] {
  const [vw, vs, ve, vn] = view;
  const pieces: { box: BBox; shift: number }[] = [];
  if (ve - vw >= 360) {
    pieces.push({ box: [-180, vs, 180, vn], shift: 0 });
  } else {
    const k = Math.floor((vw + 180) / 360) * 360;
    const w = vw - k, e = ve - k;
    if (e <= 180) pieces.push({ box: [w, vs, e, vn], shift: k });
    else pieces.push({ box: [w, vs, 180, vn], shift: k }, { box: [-180, vs, e - 360, vn], shift: k + 360 });
  }
  // The view's middle latitude sets the spacing below zoom 4 (the same for both pieces).
  const lat = (Math.max(-MAP_LAT, vs) + Math.min(MAP_LAT, vn)) / 2;
  const out: GridRequest[] = [];
  for (const p of pieces) {
    const r = gridRequest(p.box, zoom, limit, undefined, lat, finest);
    if (r) out.push({ ...r, shift: p.shift });
  }
  return out;
}
