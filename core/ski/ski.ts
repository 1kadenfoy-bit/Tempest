// Ski resorts: how the app's resort files are laid out, and the sums on them.
// The files (public/ski/, made by tools/build-ski.mjs from OpenSkiMap's daily
// files) hold every downhill resort in the world, cut into squares of
// CELL degrees so the app reads only the ones on screen. Lines are packed as
// encoded polylines (5 decimals, about a metre).

export type Lngs = [lng: number, lat: number];

/** Side of a square, degrees. */
export const CELL = 1;
/** A resort is filed under one square; one that starts just outside the view can still reach into it. */
export const CELL_MARGIN = 0.15;

/** How hard a run is, in the order the files number them. */
export const GRADES = ['easy', 'intermediate', 'advanced', 'expert', 'unknown'] as const;
export type Grade = (typeof GRADES)[number];

export type AreaRow = [name: string, lng: number, lat: number, bottom: number | null, top: number | null, lifts: number, outline: string[]];
export type LiftRow = [name: string, type: string, area: string, length: number, bottom: number | null, top: number | null, line: string];
/** `area` 1: the run is mapped as a surface (its rings), 0: as a line. */
export type RunRow = [name: string, grade: number, area: 0 | 1, ...lines: string[]];
export interface SkiCell { areas: AreaRow[]; lifts: LiftRow[]; runs: RunRow[] }
export interface SkiIndex { built: string; cells: string[] }

/** Packs points as an encoded polyline. */
export function packLine(points: readonly (readonly number[])[]): string {
  let out = '', lat = 0, lng = 0;
  const put = (delta: number) => {
    let d = delta < 0 ? ~(delta << 1) : delta << 1;
    while (d >= 32) { out += String.fromCharCode((32 | (d & 31)) + 63); d >>= 5; }
    out += String.fromCharCode(d + 63);
  };
  for (const p of points) {
    const y = Math.round(p[1]! * 1e5), x = Math.round(p[0]! * 1e5);
    put(y - lat); put(x - lng);
    lat = y; lng = x;
  }
  return out;
}

/** The points of an encoded polyline. */
export function unpackLine(text: string): Lngs[] {
  const out: Lngs[] = [];
  let i = 0, lat = 0, lng = 0;
  const take = () => {
    let shift = 0, v = 0, b: number;
    do { b = text.charCodeAt(i++) - 63; v |= (b & 31) << shift; shift += 5; } while (b >= 32);
    return v & 1 ? ~(v >> 1) : v >> 1;
  };
  while (i < text.length) {
    lat += take(); lng += take();
    out.push([lng / 1e5, lat / 1e5]);
  }
  return out;
}

/** The square a point is filed under. */
export const cellOf = (lng: number, lat: number): string => `${Math.floor(lng / CELL)}_${Math.floor(lat / CELL)}`;

/** The squares a view needs, west to east; a view across the date line wraps round. */
export function cellsFor(box: readonly [west: number, south: number, east: number, north: number]): string[] {
  const out = new Set<string>();
  const [w, s, e, n] = [box[0] - CELL_MARGIN, box[1] - CELL_MARGIN, box[2] + CELL_MARGIN, box[3] + CELL_MARGIN];
  for (let x = Math.floor(w / CELL); x <= Math.floor(e / CELL); x++) {
    for (let y = Math.floor(s / CELL); y <= Math.floor(n / CELL); y++) {
      const lng = ((((x * CELL + 180) % 360) + 360) % 360) - 180;
      out.add(cellOf(lng, y * CELL));
    }
  }
  return [...out];
}

/** OpenSkiMap's words for a run's difficulty, as the app's five. */
export function gradeOf(difficulty: string | null | undefined): Grade {
  switch (difficulty) {
    case 'novice': case 'easy': return 'easy';
    case 'intermediate': return 'intermediate';
    case 'advanced': return 'advanced';
    case 'expert': case 'freeride': case 'extreme': return 'expert';
    default: return 'unknown';
  }
}

const LIFT_NAMES: Record<string, string> = {
  chair_lift: 'Chairlift', gondola: 'Gondola', cable_car: 'Cable car', 't-bar': 'T-bar', 'j-bar': 'J-bar', platter: 'Platter lift', drag_lift: 'Drag lift',
  rope_tow: 'Rope tow', magic_carpet: 'Magic carpet', funicular: 'Funicular', railway: 'Railway', mixed_lift: 'Chairs and gondolas',
};
/** The kind of lift, in words. */
export const liftKind = (type: string): string => LIFT_NAMES[type] ?? 'Lift';

const M_LAT = 111_320;
/** Metres between two points close together. */
export const metres = (a: Lngs, b: Lngs): number => Math.hypot((a[0] - b[0]) * M_LAT * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * M_LAT);

/**
 * One name to show (Kaden, Dec 24 2026, on "Big Red Express, Tseqwtsíqwa …":
 * "It's too much text"). OpenSkiMap lists every name a lift, run or resort
 * has, the everyday one first; of those, the first in plain Latin letters, so
 * a lift in Japan shows the name its map gives in Latin letters too. A name
 * with no such form stays as it is.
 */
export function oneName(names: string): string {
  const each = names.split(', ').filter(Boolean);
  return each.find((n) => /^[\x20-\x7EÀ-ſ‘’“”–—´]+$/.test(n)) ?? each[0] ?? '';
}

/** Short bars across a lift's line, one every `every` metres: its towers. Each is `half` metres to either side. */
export function towers(line: readonly Lngs[], every = 120, half = 16): [Lngs, Lngs][] {
  const out: [Lngs, Lngs][] = [];
  let next = every / 2;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, len = metres(a, b);
    if (!len) continue;
    const mx = M_LAT * Math.cos((a[1] * Math.PI) / 180);
    const nx = (-(b[1] - a[1]) * M_LAT) / len, ny = ((b[0] - a[0]) * mx) / len;
    while (next < len) {
      const t = next / len, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      out.push([[x - (nx * half) / mx, y - (ny * half) / M_LAT], [x + (nx * half) / mx, y + (ny * half) / M_LAT]]);
      next += every;
    }
    next -= len;
  }
  return out;
}

/**
 * Colours of a trail map: green, blue and black runs as North American resorts
 * sign them (used worldwide, so a colour means the same everywhere), yellow for
 * experts only, red lifts. Fixed by convention, so not theme tokens.
 */
export const RUN_COLOURS: Record<Grade, string> = { easy: '#2FA35A', intermediate: '#1E6FE0', advanced: '#15191E', expert: '#15191E', unknown: '#7C8894' };
export const EXPERT_STRIPE = '#F2B705';
export const LIFT_COLOUR = '#E5262B';
export const SNOW_COLOUR = '#EAF1F6';
export const SKI_EDGE = '#FFFFFF';
