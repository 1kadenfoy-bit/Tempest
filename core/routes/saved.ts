// Saved and completed hikes (Kaden, Dec 22 2026): what is kept of a route, the
// checks a file goes through before the app trusts it, and backup files. A hike
// keeps its heights with it, so it opens with no connection. No UI and no
// storage here: app/routes/hike-store.ts keeps the list on the phone.
import type { LngLat } from './join';
import type { Stops } from './edit';
import { hoursAlong, totals, type Activity, type Place, type Sample, type Shape } from './route';

export interface SavedHike {
  id: string;
  name: string;
  activity: Activity;
  shape: Shape;
  /** "Via Garibaldi Lake Trail, …"; empty for a single trail or a drawn route. */
  via: string;
  edited: boolean;
  /** The line on the map. */
  line: LngLat[];
  /** The way out it was made from, when that is not the line itself (a loop made from a trail). */
  out: LngLat[] | null;
  /** The points it was drawn or edited with. */
  stops: Stops | null;
  asDrawn: boolean;
  /** Its line is known to begin at the trailhead. */
  fromStart: boolean;
  /** Named places near it, for its key points. */
  places: Place[];
  /** As walked: the way out of an out-and-back, the whole of any other. */
  samples: Sample[];
  /** When it was saved, and last changed (milliseconds). */
  savedAt: number;
  changedAt: number;
  /** The day it was done, "2026-12-22"; null while it is only saved. */
  done: string | null;
  note: string;
}

export interface HikeBook {
  hikes: SavedHike[];
  /** When a backup file was last made, and how many changes there have been since. */
  backedUpAt: number | null;
  changes: number;
}

export const emptyBook = (): HikeBook => ({ hikes: [], backedUpAt: null, changes: 0 });

/** Limits on what a file may hold: far above any real hike, low enough that a bad file cannot fill the phone. */
export const MAX_FILE_BYTES = 40_000_000;
export const MAX_HIKES = 2000;
const MAX_POINTS = 50_000;
const MAX_SAMPLES = 5000;
const MAX_PLACES = 300;
/** The longest trip kept, metres. */
const MAX_METRES = 2_000_000;
export const MAX_NAME = 120;
export const MAX_NOTE = 1000;

/** Every sample of the trip, the way back of an out-and-back included, as the route card draws it. */
export function walked(h: Pick<SavedHike, 'samples' | 'shape'>): { samples: Sample[]; turn: number } {
  const out = h.samples;
  if (h.shape !== 'out-and-back') return { samples: out, turn: -1 };
  const total = out[out.length - 1]!.d;
  return { samples: [...out, ...out.slice(0, -1).reverse().map((p) => ({ ...p, d: 2 * total - p.d }))], turn: out.length - 1 };
}

/** The numbers a list shows for a hike, at the moderate pace. */
export function hikeNumbers(h: SavedHike): { m: number; up: number; hours: number; profile: number[] } {
  const { samples } = walked(h);
  const t = totals(samples);
  const hrs = hoursAlong(samples, h.activity, 'moderate');
  const step = Math.max(1, Math.floor(samples.length / 40));
  return { m: t.m, up: t.up, hours: hrs[hrs.length - 1]!, profile: samples.filter((_, i) => i % step === 0).map((x) => x.e) };
}

/** Saved ones: the latest saved first. */
export const savedOnes = (b: HikeBook): SavedHike[] => b.hikes.filter((h) => h.done === null).sort((a, z) => z.savedAt - a.savedAt);
/** Completed ones: the latest hike first. */
export const doneOnes = (b: HikeBook): SavedHike[] => b.hikes.filter((h) => h.done !== null).sort((a, z) => z.done!.localeCompare(a.done!) || z.savedAt - a.savedAt);

/** A hike put in the book, in place of the one with its id if there is one. */
export function withHike(b: HikeBook, h: SavedHike): HikeBook {
  const at = b.hikes.findIndex((x) => x.id === h.id);
  return { ...b, hikes: at < 0 ? [...b.hikes, h] : b.hikes.map((x, i) => (i === at ? h : x)), changes: b.changes + 1 };
}
export const withoutHike = (b: HikeBook, id: string): HikeBook => ({ ...b, hikes: b.hikes.filter((h) => h.id !== id), changes: b.changes + 1 });

/** A backup's hikes put with those here: new ones are added, and of two versions of one the later change stays. */
export function merged(b: HikeBook, from: readonly SavedHike[]): { book: HikeBook; added: number; updated: number } {
  const byId = new Map(b.hikes.map((h) => [h.id, h]));
  let added = 0, updated = 0;
  for (const h of from) {
    const have = byId.get(h.id);
    if (!have) added++;
    else if (h.changedAt > have.changedAt) updated++;
    else continue;
    byId.set(h.id, h);
  }
  return { book: { ...b, hikes: [...byId.values()], changes: b.changes + added + updated }, added, updated };
}

// The file: points as flat number lists, rounded to about 10 cm, so a long hike is some 50 kB.
const FORMAT = 'tempest-hikes';
const VERSION = 1;
const r = (x: number, p: number) => Math.round(x * p) / p;
const flat = (l: readonly LngLat[]) => l.flatMap(([x, y]) => [r(x, 1e6), r(y, 1e6)]);

const packed = (h: SavedHike) => ({
  ...h,
  line: flat(h.line),
  out: h.out && flat(h.out),
  stops: h.stops && { points: flat(h.stops.points), legs: h.stops.legs.map(flat) },
  samples: h.samples.flatMap((s) => [r(s.lng, 1e6), r(s.lat, 1e6), r(s.d, 10), r(s.e, 10), r(s.s, 10)]),
});

export function bookText(b: HikeBook): string {
  return JSON.stringify({ format: FORMAT, version: VERSION, backedUpAt: b.backedUpAt, changes: b.changes, hikes: b.hikes.map(packed) });
}

/** Why a list was not kept: too many hikes for one file, or something in it the app could not read back. */
export class NotKept extends Error {
  constructor(readonly why: 'full' | 'unfit') { super(`The hikes were not kept: ${why}`); }
}

/** The file to keep, read back first: a list the app could not open again is never written. */
export function checkedText(b: HikeBook): string {
  if (b.hikes.length > MAX_HIKES) throw new NotKept('full');
  const json = bookText(b);
  if (json.length > MAX_FILE_BYTES) throw new NotKept('full');
  const back = readBook(json);
  if (!back || back.skipped) throw new NotKept('unfit');
  return json;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const numbers = (x: unknown, max: number): number[] | null => (Array.isArray(x) && x.length <= max && x.every((v) => typeof v === 'number' && Number.isFinite(v)) ? x as number[] : null);
const text = (x: unknown, max: number): string => (typeof x === 'string' ? x.slice(0, max) : '');
const onEarth = (lng: number, lat: number) => Math.abs(lng) <= 180 && Math.abs(lat) <= 85.06;
const count = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);
/** A moment in the past: a later one is taken as now, so it cannot break a date or win over every later change. */
const moment = (x: unknown): number => Math.min(count(x), Date.now());

function points(x: unknown, least: number): LngLat[] | null {
  const f = numbers(x, 2 * MAX_POINTS);
  if (!f || f.length % 2 || f.length < 2 * least) return null;
  const out: LngLat[] = [];
  for (let i = 0; i < f.length; i += 2) {
    if (!onEarth(f[i]!, f[i + 1]!)) return null;
    out.push([f[i]!, f[i + 1]!]);
  }
  return out;
}

function samplesOf(x: unknown): Sample[] | null {
  const f = numbers(x, 5 * MAX_SAMPLES);
  if (!f || f.length % 5 || f.length < 10) return null;
  const out: Sample[] = [];
  for (let i = 0; i < f.length; i += 5) {
    const s = { lng: f[i]!, lat: f[i + 1]!, d: f[i + 2]!, e: f[i + 3]!, s: f[i + 4]! };
    if (!onEarth(s.lng, s.lat) || s.d < (out[out.length - 1]?.d ?? 0) || s.d > MAX_METRES || Math.abs(s.e) > 12_000 || s.s < 0 || s.s > 90) return null;
    out.push(s);
  }
  return out;
}

function stopsOf(x: unknown): Stops | null {
  if (!isObject(x) || !Array.isArray(x.legs) || x.legs.length > MAX_POINTS) return null;
  const pts = points(x.points, 2);
  if (!pts || pts.length !== x.legs.length) return null;
  const legs: LngLat[][] = [];
  for (const l of x.legs) { const p = points(l, 0); if (!p) return null; legs.push(p); }
  return { points: pts, legs };
}

const KINDS: readonly Place['kind'][] = ['peak', 'hut', 'camp', 'lake', 'trailhead', 'water'];
const SHAPES: readonly Shape[] = ['loop', 'out-and-back', 'one-way'];
const placesOf = (x: unknown): Place[] => (Array.isArray(x) ? x : []).slice(0, MAX_PLACES).flatMap((p: unknown): Place[] => {
  if (!isObject(p) || !KINDS.includes(p.kind as Place['kind']) || typeof p.lng !== 'number' || typeof p.lat !== 'number' || !onEarth(p.lng, p.lat)) return [];
  return [{ name: text(p.name, MAX_NAME), kind: p.kind as Place['kind'], lng: p.lng, lat: p.lat }];
});

/** A real day written "2026-12-22". */
export const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().startsWith(x);

function hikeOf(x: unknown): SavedHike | null {
  if (!isObject(x) || typeof x.id !== 'string' || !/^[\w-]{1,64}$/.test(x.id)) return null;
  const line = points(x.line, 2), samples = samplesOf(x.samples);
  if (!line || !samples || !SHAPES.includes(x.shape as Shape)) return null;
  return {
    id: x.id, name: text(x.name, MAX_NAME) || 'Unnamed route', activity: x.activity === 'ski' ? 'ski' : 'hike', shape: x.shape as Shape,
    via: text(x.via, 2000), edited: x.edited === true, line, out: points(x.out, 2), stops: stopsOf(x.stops), asDrawn: x.asDrawn === true, fromStart: x.fromStart === true,
    places: placesOf(x.places), samples, savedAt: moment(x.savedAt), changedAt: moment(x.changedAt), done: isDay(x.done) ? x.done : null, note: text(x.note, MAX_NOTE),
  };
}

/**
 * A hikes file read back, checked piece by piece: nothing in it is taken on
 * trust, as a backup can come from anywhere. Null when it is not one (or is
 * from a newer version); `skipped` counts hikes that did not pass.
 */
export function readBook(json: string): { book: HikeBook; skipped: number } | null {
  let x: unknown;
  try { x = JSON.parse(json); } catch { return null; }
  if (!isObject(x) || x.format !== FORMAT || x.version !== VERSION || !Array.isArray(x.hikes) || x.hikes.length > MAX_HIKES) return null;
  const hikes = new Map<string, SavedHike>();
  for (const h of x.hikes) { const ok = hikeOf(h); if (ok) hikes.set(ok.id, ok); }
  return { book: { hikes: [...hikes.values()], backedUpAt: moment(x.backedUpAt) || null, changes: count(x.changes) }, skipped: x.hikes.length - hikes.size };
}

// A backup with a password: AES-GCM, the key made from the password (PBKDF2, SHA-256). Web Crypto only.
const LOCKED = 'tempest-hikes-locked';
const ROUNDS = 600_000;
const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(password: string, salt: Uint8Array<ArrayBuffer>, use: 'encrypt' | 'decrypt') {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}

export async function lock(plain: string, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt, 'encrypt'), new TextEncoder().encode(plain));
  return JSON.stringify({ format: LOCKED, version: VERSION, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) });
}

const lockedParts = (json: string): { salt: string; iv: string; data: string } | null => {
  try {
    const x: unknown = JSON.parse(json);
    return isObject(x) && x.format === LOCKED && x.version === VERSION && typeof x.salt === 'string' && typeof x.iv === 'string' && typeof x.data === 'string' ? { salt: x.salt, iv: x.iv, data: x.data } : null;
  } catch { return null; }
};
export const isLocked = (json: string): boolean => lockedParts(json) !== null;

/** The backup inside, or null when the password is wrong or the file is damaged. */
export async function unlock(json: string, password: string): Promise<string | null> {
  const p = lockedParts(json);
  if (!p) return null;
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(p.iv) }, await keyFrom(password, unb64(p.salt), 'decrypt'), unb64(p.data)));
  } catch { return null; }
}
