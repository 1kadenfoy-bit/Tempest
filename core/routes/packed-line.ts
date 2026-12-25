// A trail's line as a short piece of text, for the hike files (public/hikes):
// each point as its step from the last, in hundred-thousandths of a degree (about
// a metre). Google's "encoded polyline", which is about a fifth of the size of plain numbers.
import type { LngLat } from './join.ts';

function put(v: number): string {
  let n = v < 0 ? ~(v << 1) : v << 1, out = '';
  while (n >= 32) { out += String.fromCharCode((32 | (n & 31)) + 63); n >>>= 5; }
  return out + String.fromCharCode(n + 63);
}

export function packLine(line: readonly (readonly [number, number])[]): string {
  let x = 0, y = 0, out = '';
  for (const [lng, lat] of line) {
    const a = Math.round(lat * 1e5), b = Math.round(lng * 1e5);
    out += put(a - y) + put(b - x);
    y = a; x = b;
  }
  return out;
}

/** Calls `each` with every point. */
function read(text: string, each: (lng: number, lat: number) => void): void {
  let x = 0, y = 0, i = 0;
  const next = () => {
    let v = 0, shift = 0, c = 32;
    while (c >= 32 && i < text.length) { c = text.charCodeAt(i++) - 63; v |= (c & 31) << shift; shift += 5; }
    return v & 1 ? ~(v >> 1) : v >> 1;
  };
  while (i < text.length) { y += next(); x += next(); each(x / 1e5, y / 1e5); }
}

export function unpackLine(text: string): LngLat[] {
  const out: LngLat[] = [];
  read(text, (lng, lat) => out.push([lng, lat]));
  return out;
}

/** West, south, east and north of a packed line. */
export function boundsOf(text: string): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  read(text, (x, y) => { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); });
  return [w, s, e, n];
}
