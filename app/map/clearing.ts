// Where the summer map steps back: inside a ski resort (while the Ski resorts
// switch is on) trails, small roads and their names leave the ground to the
// runs and lifts. The base map joins a piece's trails into a few long features,
// so they cannot be hidden one by one: as a piece is read (basemap-router.ts)
// its trails and small roads are cut at the resorts' outlines, and the parts
// inside are marked `resort`, which the layers that draw them leave out. The
// parts stay in the piece, so routes can still be followed through a resort.
import Point from '@mapbox/point-geometry';
import { VectorTile } from '@mapbox/vector-tile';
import { fromVectorTileJs, type VectorTileFeatureLike } from '@maplibre/vt-pbf';
import { PbfReader } from 'pbf';
import { inRing } from '../../core/geo/ring';
import { mercX, mercY } from '../../core/geo/mercator';

type Ring = readonly (readonly [number, number])[];
interface Area { ring: Ring; box: [number, number, number, number] }
type XY = { x: number; y: number };

/** The mark on a part inside a resort. */
export const IN_RESORT = 'resort';
/** Trails and small roads are not drawn further out than this. */
const FROM_ZOOM = 11;
const KINDS = new Set<unknown>(['path', 'other', 'minor_road']);

let areas: Area[] = [];
/** Clears trails and small roads inside these outlines (longitude, latitude) in the pieces read from now on. */
export function setClearing(rings: readonly Ring[]): void {
  areas = rings.map((ring) => {
    const m = ring.map(([lng, lat]) => [mercX(lng), mercY(lat)] as const);
    const xs = m.map((p) => p[0]), ys = m.map((p) => p[1]);
    return { ring: m, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
}

/** Cuts a line where it crosses the rings: the parts outside, and the parts inside any of them. */
export function cutLine(line: readonly XY[], rings: readonly Ring[]): { outside: XY[][]; inside: XY[][] } {
  const out: { outside: XY[][]; inside: XY[][] } = { outside: [], inside: [] };
  if (line.length < 2) return out;
  const isIn = (x: number, y: number) => rings.some((r) => inRing(r, x, y));
  let state: boolean | null = null;
  let part: XY[] = [];
  const close = () => { if (part.length > 1) (state ? out.inside : out.outside).push(part); };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    const cuts: number[] = [];
    for (const r of rings) for (let k = 1; k < r.length; k++) {
      const p = r[k - 1]!, q = r[k]!;
      if ((p[0] < x0 && q[0] < x0) || (p[0] > x1 && q[0] > x1) || (p[1] < y0 && q[1] < y0) || (p[1] > y1 && q[1] > y1)) continue;
      const ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex;
      if (!den) continue;
      const t = ((p[0] - a.x) * ey - (p[1] - a.y) * ex) / den, u = ((p[0] - a.x) * dy - (p[1] - a.y) * dx) / den;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    }
    cuts.sort((m, n) => m - n);
    let from = 0;
    for (const to of [...cuts, 1]) {
      // Asked only after a crossing, or at the start: in between, nothing changes.
      const now: boolean = state === null || cuts.length ? isIn(a.x + (dx * (from + to)) / 2, a.y + (dy * (from + to)) / 2) : state;
      const start = { x: a.x + dx * from, y: a.y + dy * from };
      if (now !== state) { close(); part = [start]; state = now; }
      part.push(to === 1 ? b : { x: a.x + dx * to, y: a.y + dy * to });
      from = to;
    }
  }
  close();
  return out;
}

/** A base map piece with its trails and small roads cut at the resorts it reaches; the piece itself where it reaches none. */
export function clearPiece(data: ArrayBuffer, z: number, x: number, y: number): ArrayBuffer {
  if (!areas.length || z < FROM_ZOOM || !data.byteLength) return data;
  const n = 2 ** z, pad = 0.1;
  const here = areas.filter(({ box }) => box[0] * n < x + 1 + pad && box[2] * n > x - pad && box[1] * n < y + 1 + pad && box[3] * n > y - pad);
  if (!here.length) return data;
  const bytes = new Uint8Array(data);
  const layer = new VectorTile(new PbfReader(bytes)).layers.roads;
  if (!layer) return data;
  const extent = layer.extent;
  const rings = here.map((a) => a.ring.map(([mx, my]) => [(mx * n - x) * extent, (my * n - y) * extent] as const));
  const features: VectorTileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    const properties = f.properties as Record<string, number | string | boolean>;
    const lines = f.loadGeometry();
    const add = (geometry: Point[][], props = properties) => { if (geometry.length) features.push({ type: f.type, properties: props, id: f.id, extent, loadGeometry: () => geometry }); };
    if (f.type !== 2 || !KINDS.has(properties.kind)) { add(lines); continue; }
    const outside: Point[][] = [], inside: Point[][] = [];
    const whole = (part: XY[]) => part.map((p) => new Point(Math.round(p.x), Math.round(p.y)));
    for (const line of lines) {
      const cut = cutLine(line, rings);
      for (const p of cut.outside) outside.push(whole(p));
      for (const p of cut.inside) inside.push(whole(p));
    }
    add(outside);
    add(inside, { ...properties, [IN_RESORT]: true });
  }
  const roads = fromVectorTileJs({ layers: { roads: { version: 2, name: 'roads', extent, length: features.length, feature: (i) => features[i]! } } });
  // The other layers are copied as they are: only the roads are written again.
  const kept = otherLayers(bytes, 'roads');
  const out = new Uint8Array(kept.reduce((s, p) => s + p.length, roads.length));
  let at = 0;
  for (const p of [...kept, roads]) { out.set(p, at); at += p.length; }
  return out.buffer;
}

/** The bytes of every layer of a vector tile but one. */
function otherLayers(bytes: Uint8Array, name: string): Uint8Array[] {
  const out: Uint8Array[] = [];
  const pbf = new PbfReader(bytes);
  while (pbf.pos < bytes.length) {
    const start = pbf.pos;
    const tag = pbf.readVarint();
    if (tag !== 26) { pbf.skip(tag); continue; } // field 3, a layer
    const end = pbf.readVarint() + pbf.pos;
    let called = '';
    while (pbf.pos < end) {
      const t = pbf.readVarint();
      if (t === 10) { called = pbf.readString(); break; } // field 1, its name
      pbf.skip(t);
    }
    pbf.pos = end;
    if (called !== name) out.push(bytes.subarray(start, end));
  }
  return out;
}
