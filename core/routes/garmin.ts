// A route as a Garmin course: a FIT file, the format Garmin's own watches use
// (Kaden, Dec 25 2026: "There should be a button to export it to my garmin").
// FIT rather than GPX: it carries the stops as course points with their place
// along the route, and people report that the iPhone's share sheet offers
// Garmin Connect for it more reliably. The whole walk goes in, the way back
// too, with the heights and times the trip page shows. No UI here.
//
// Written from Garmin's FIT protocol and profile (developer.garmin.com/fit):
// a header, then for each kind of message its fields once and its values each
// time, then a checksum.
import { metres, type LngLat } from './join';
import type { Activity, KeyPoint, Sample, Shape } from './route';

export interface Course {
  name: string;
  activity: Activity;
  shape: Shape;
  /** The line itself, the way it is walked: the way out of an out-and-back, the whole of any other. */
  line: readonly LngLat[];
  samples: readonly Sample[];
  /** Hours from the start at each sample. */
  hours: readonly number[];
  keys: readonly KeyPoint[];
}

/** FIT counts seconds from the end of 1989 (UTC). */
const FIT_EPOCH_S = Date.UTC(1989, 11, 31) / 1000;
const SEMICIRCLES = 2 ** 31 / 180;

/** The base types used here: their code in the file and their size. */
const TYPES = { enum: [0x00, 1], uint16: [0x84, 2], sint32: [0x85, 4], uint32: [0x86, 4], uint32z: [0x8c, 4], string: [0x07, 0] } as const;
type Kind = keyof typeof TYPES;
/** A field: its number in Garmin's profile, its type, and for words the bytes kept for them. */
type Field = readonly [number: number, kind: Kind, size?: number];

const NAME_BYTES = 48;
const STOP_BYTES = 32;

const TIMESTAMP = 253, INDEX = 254;
// Each message: its number in Garmin's profile, then its fields.
const FILE_ID = { id: 0, fields: [[0, 'enum'], [1, 'uint16'], [2, 'uint16'], [3, 'uint32z'], [4, 'uint32']] } as const; // type, manufacturer, product, serial, created
const COURSE = { id: 31, fields: [[4, 'enum'], [7, 'enum'], [5, 'string', NAME_BYTES]] } as const; // sport, sub sport, name
const LAP = { id: 19, fields: [[TIMESTAMP, 'uint32'], [2, 'uint32'], [3, 'sint32'], [4, 'sint32'], [5, 'sint32'], [6, 'sint32'], [7, 'uint32'], [8, 'uint32'], [9, 'uint32'], [21, 'uint16'], [22, 'uint16']] } as const; // start time, start and end places, elapsed and moving ms, distance cm, up, down
const EVENT = { id: 21, fields: [[TIMESTAMP, 'uint32'], [0, 'enum'], [1, 'enum']] } as const; // event, what happened
const RECORD = { id: 20, fields: [[TIMESTAMP, 'uint32'], [0, 'sint32'], [1, 'sint32'], [2, 'uint16'], [5, 'uint32']] } as const; // place, height, distance
const COURSE_POINT = { id: 32, fields: [[INDEX, 'uint16'], [1, 'uint32'], [2, 'sint32'], [3, 'sint32'], [4, 'uint32'], [5, 'enum'], [6, 'string', STOP_BYTES]] } as const; // time, place, distance, kind, name

const HIKING = 17, ALPINE_SKIING = 13, BACKCOUNTRY = 37;
const COURSE_FILE = 6, DEVELOPMENT = 255, TIMER = 0, STARTED = 0, STOPPED = 9;

/** Garmin's course point for each kind of stop. */
const STOP: Record<KeyPoint['kind'], number> = {
  start: 0, end: 0, turn: 23, peak: 1, high: 1, low: 2, water: 3, lake: 0, camp: 27, hut: 36, sight: 0, trailhead: 0,
};

/** Words as UTF-8 ending in a zero, cut between letters where they are too long. */
function wordBytes(text: string, size: number): Uint8Array {
  const out = new Uint8Array(size), enc = new TextEncoder();
  let at = 0;
  for (const letter of text) {
    const b = enc.encode(letter);
    if (at + b.length > size - 1) break;
    out.set(b, at);
    at += b.length;
  }
  return out;
}

const CRC = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400] as const;
function checksum(bytes: readonly number[] | Uint8Array): number {
  let crc = 0;
  for (const b of bytes) {
    crc = ((crc >> 4) & 0x0fff) ^ CRC[crc & 0xf]! ^ CRC[b & 0xf]!;
    crc = ((crc >> 4) & 0x0fff) ^ CRC[crc & 0xf]! ^ CRC[b >> 4]!;
  }
  return crc;
}

class FitFile {
  private readonly body: number[] = [];

  private number(value: number, size: number) {
    for (let k = 0; k < size; k++) this.body.push(Math.floor(value / 2 ** (8 * k)) & 0xff);
  }

  /** Says which fields a kind of message has; `slot` stands for it from then on. */
  define(slot: number, m: { id: number; fields: readonly Field[] }) {
    this.body.push(0x40 | slot, 0, 0);
    this.number(m.id, 2);
    this.body.push(m.fields.length);
    for (const [n, kind, size] of m.fields) this.body.push(n, size ?? TYPES[kind][1], TYPES[kind][0]);
  }

  write(slot: number, m: { fields: readonly Field[] }, values: readonly (number | string)[]) {
    this.body.push(slot);
    m.fields.forEach(([, kind, size], k) => {
      const v = values[k]!;
      if (typeof v === 'string') this.body.push(...wordBytes(v, size ?? 1));
      else this.number(Math.round(v), TYPES[kind][1]);
    });
  }

  bytes(): Uint8Array<ArrayBuffer> {
    const size = this.body.length;
    const head = [14, 0x20, 2195 & 0xff, 2195 >> 8, size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, (size >> 24) & 0xff, 0x2e, 0x46, 0x49, 0x54]; // ".FIT"
    const h = checksum(head);
    const all = new Uint8Array(size + 16);
    all.set([...head, h & 0xff, h >> 8]);
    all.set(this.body, 14);
    const c = checksum(all.subarray(0, size + 14));
    all.set([c & 0xff, c >> 8], size + 14);
    return all;
  }
}

/** A sample this close to one of the line's own points adds nothing to it. */
const SAME_SPOT_M = 4;

/**
 * Every point of the walk: the line's own, so the tips of the switchbacks are
 * kept (Kaden, Dec 25 2026: "look at how course the saved file is"), and the
 * samples between them, which carry the heights and times.
 */
export function coursePoints(c: Course): CoursePoint[] {
  const { samples: s, hours } = c;
  const total = s[s.length - 1]!.d;
  const way = c.shape === 'out-and-back' ? [...c.line, ...c.line.slice(0, -1).reverse()] : c.line;
  let run = 0;
  const far = way.map((p, i) => (run += i ? metres(way[i - 1]!, p) : 0));
  // Both were measured along the same line; this takes out what rounding is left.
  const scale = run ? total / run : 1;
  const out: CoursePoint[] = [];
  const add = (p: CoursePoint) => { if (!out.length || p.d > out[out.length - 1]!.d) out.push(p); };
  let i = 0;
  const samplesBefore = (d: number) => {
    for (; i < s.length && s[i]!.d < d - SAME_SPOT_M; i++) {
      if (!out.length || s[i]!.d > out[out.length - 1]!.d + SAME_SPOT_M) add({ ...s[i]!, h: hours[i]! });
    }
  };
  let k = 0;
  way.forEach(([lng, lat], n) => {
    const d = Math.min(total, far[n]! * scale);
    samplesBefore(d);
    while (k < s.length - 2 && s[k + 1]!.d < d) k++;
    const a = s[k]!, b = s[k + 1]!, u = b.d > a.d ? Math.min(1, Math.max(0, (d - a.d) / (b.d - a.d))) : 0;
    add({ lng, lat, d, e: a.e + (b.e - a.e) * u, h: hours[k]! + (hours[k + 1]! - hours[k]!) * u });
  });
  return out;
}

interface Spot { lng: number; lat: number }
interface CoursePoint extends Spot { d: number; e: number; /** Hours from the start. */ h: number }

const place = (s: Spot) => [s.lat * SEMICIRCLES, s.lng * SEMICIRCLES] as const;
/** Heights are kept in fifths of a metre above -500 m. */
const height = (e: number) => Math.min(65534, Math.max(0, (e + 500) * 5));

/** The route as a FIT course file, made at `now`. */
export function courseFile(c: Course, totals: { up: number; down: number }, now: Date): Uint8Array<ArrayBuffer> {
  const { samples: s, hours } = c;
  const first = s[0], last = s[s.length - 1];
  if (!first || !last || s.length < 2) throw new Error('A course needs at least two points');
  const t0 = Math.floor(now.getTime() / 1000) - FIT_EPOCH_S;
  const at = (h: number) => t0 + Math.round(h * 3600);
  const end = at(hours[s.length - 1]!), ms = (end - t0) * 1000;
  const f = new FitFile();
  f.define(0, FILE_ID);
  f.write(0, FILE_ID, [COURSE_FILE, DEVELOPMENT, 0, t0, t0]);
  f.define(1, COURSE);
  f.write(1, COURSE, [c.activity === 'ski' ? ALPINE_SKIING : HIKING, c.activity === 'ski' ? BACKCOUNTRY : 0, c.name]);
  f.define(2, LAP);
  f.write(2, LAP, [end, t0, ...place(first), ...place(last), ms, ms, last.d * 100, totals.up, totals.down]);
  f.define(3, EVENT);
  f.write(3, EVENT, [t0, TIMER, STARTED]);
  f.define(4, COURSE_POINT);
  c.keys.forEach((k, n) => { const p = s[k.i]!; f.write(4, COURSE_POINT, [n, at(hours[k.i]!), ...place(p), p.d * 100, STOP[k.kind], k.name]); });
  f.define(5, RECORD);
  for (const p of coursePoints(c)) f.write(5, RECORD, [at(p.h), ...place(p), height(p.e), p.d * 100]);
  f.write(3, EVENT, [end, TIMER, STOPPED]);
  return f.bytes();
}

/** A file name from the route's name, safe on any phone. */
export function courseFileName(name: string): string {
  const safe = name.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${safe || 'Tempest-route'}.fit`;
}
