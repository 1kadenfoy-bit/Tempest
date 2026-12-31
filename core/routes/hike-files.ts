// The hikes of Canada and the US as the app reads them (public/hikes/,
// public/hikes-us/, made by tools/hikes/build.mjs): a file for each square degree, read when the map is
// there, and every hike's name in one short file for the search. No UI here.
import { metres, type LngLat } from './join.ts';
import { boundsOf, unpackLine } from './packed-line.ts';

/** Where a hike goes: a place, round a loop, or along a trail to its end. */
export type HikeKind = 'peak' | 'lake' | 'waterfall' | 'glacier' | 'pass' | 'hut' | 'beach' | 'sight' | 'viewpoint' | 'camp' | 'loop' | 'trail';
export type HikeShape = 'loop' | 'out-and-back' | 'one-way';
export type Level = 'easy' | 'moderate' | 'hard' | 'very hard';

/** What a hiker should know before setting out, as bits of one number. */
export const FLAGS = { scramble: 1, steep: 2, faint: 4, rough: 8, noDogs: 16, paved: 32, camp: 64, permit: 128 } as const;
const FLAG_WORDS: [number, string][] = [
  [FLAGS.permit, 'Part of it needs a permit'],
  [FLAGS.scramble, 'Hands needed: part of it is a scramble'], [FLAGS.steep, 'Steep or exposed in places'], [FLAGS.faint, 'The trail is faint in places'],
  [FLAGS.rough, 'The start is on a rough road'], [FLAGS.noDogs, 'No dogs'], [FLAGS.paved, 'Mostly paved'],
  [FLAGS.camp, 'Passes a campsite or hut'],
];
export const notesOf = (flags: number): string[] => FLAG_WORDS.filter(([bit]) => flags & bit).map(([, words]) => words);

/** Who publishes trails the hikes are named and rated from (tools/hikes/official.mjs reads them), with their licences for the credits. */
export const PUBLISHERS: Record<string, { name: string; licence: string; link: string }> = {
  'parks-canada': { name: 'Parks Canada', licence: 'Open Government Licence – Canada', link: 'https://open.canada.ca/data/en/dataset/64a90e8d-5bc0-4027-8645-b5881b4068d4' },
  sepaq: { name: 'Sépaq', licence: 'CC BY 4.0', link: 'https://www.donneesquebec.ca/recherche/dataset/sentiers-estivaux' },
  bc: { name: 'Recreation Sites and Trails BC', licence: 'Open Government Licence – British Columbia', link: 'https://catalogue.data.gov.bc.ca/dataset/recreation-line' },
  ontario: { name: 'Ontario Trail Network', licence: 'Open Government Licence – Ontario', link: 'https://data.ontario.ca/dataset/2bf9f4e2-7fdb-4568-9f55-731ad96c94e2' },
  alberta: { name: 'Government of Alberta', licence: 'Open Government Licence – Alberta', link: 'https://open.alberta.ca/licence' },
  ncc: { name: 'National Capital Commission', licence: 'Open Government Licence – Canada', link: 'https://open.canada.ca' },
  manitoba: { name: 'Government of Manitoba', licence: 'OpenMB Information and Data Use Licence', link: 'https://geoportal.gov.mb.ca' },
};

/** A hike in a square's file. */
export interface HikeRow {
  /** Name; "from Rubble Creek" when others share it; other names it is known by. */
  n: string; f?: string; a?: string[];
  k: HikeKind; s: HikeShape;
  /** Metres from end to end; climb of the whole trip, metres; hours at a moderate pace; highest point, metres. */
  m: number; c?: number; h?: number; t?: number;
  /** How hard, and 1 when that is the park's own rating. */
  d: Level; r?: 1;
  /** Where it begins, and what kind of start that is. */
  b?: string; bk: string;
  /** The trails it follows; the park and the province it is in; notes (FLAGS). */
  v?: string[]; p?: string; q?: string; g?: number;
  /** Who publishes it, its page there, and 1 for a marked route. */
  o?: string; u?: string; w?: 1;
  /** The line (packed-line.ts). */
  l: string;
}
/** A square's file; `e` is the edition it belongs to (the index's `made`). */
export interface SquareFile { e: string; hikes: HikeRow[]; places: [name: string, kind: HikeKind, lng: number, lat: number][]; starts: number[] }
export interface HikeIndex { version: 1; map: string; made: string; hikes: number; squares: string[] }
export interface NamesFile { version: 1; words: string[]; hikes: [square: string, rows: [names: string, from: string | 0, kind: HikeKind, trip: number, where: number][]][] }

export interface TrailEntry {
  /** Its square's place in the index and its own in the square, in one number. */
  id: number;
  name: string;
  from: string;
  also: string[];
  kind: HikeKind;
  /** The trail's own length, end to end, metres. */
  m: number;
  bbox: [number, number, number, number];
  shape: HikeShape;
  via: string[];
  climb: number | undefined;
  hours: number | undefined;
  high: number | undefined;
  level: Level;
  /** The level is the park's own rating, not worked out by the app. */
  rated: boolean;
  start: string;
  park: string;
  province: string;
  flags: number;
  publisher: string;
  url: string;
  /** Unpacked when first asked for: a square holds hundreds of hikes and a list shows a few. */
  readonly line: LngLat[];
}

const IN_SQUARE = 10_000;
export const squareOf = (id: number): number => Math.floor(id / IN_SQUARE);

export function entryOf(row: HikeRow, square: number, at: number): TrailEntry {
  let line: LngLat[] | null = null;
  return {
    id: square * IN_SQUARE + at, name: row.n, from: row.f ?? '', also: row.a ?? [], kind: row.k, m: row.m, bbox: boundsOf(row.l), shape: row.s, via: row.v ?? [],
    climb: row.c, hours: row.h, high: row.t, level: row.d, rated: row.r === 1, start: row.bk === 'lift' ? `Top of ${row.b ?? 'the lift'}` : row.b ?? '', park: row.p ?? '', province: row.q ?? '',
    flags: row.g ?? 0, publisher: PUBLISHERS[row.o ?? '']?.name ?? '', url: row.u?.startsWith('https://') ? row.u : '',
    get line() { return (line ??= unpackLine(row.l)); },
  };
}

/** The squares of one degree a view touches, the closest to its middle first. */
export function squaresIn(view: readonly [number, number, number, number]): string[] {
  const [w, s, e, n] = view, cx = (w + e) / 2 - 0.5, cy = (s + n) / 2 - 0.5;
  const out: { key: string; d: number }[] = [];
  for (let y = Math.floor(s); y <= n; y++) for (let x = Math.floor(w); x <= e; x++) out.push({ key: `${x}_${y}`, d: Math.hypot(x - cx, y - cy) });
  return out.sort((a, b) => a.d - b.d).map((q) => q.key);
}

/** Words to compare names by: lower case, accents and punctuation left out. */
export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export interface FoundName { id: number; name: string; from: string; kind: HikeKind; /** The whole trip, metres. */ trip: number; where: string }

/** Every hike's name, ready to search. */
export function namesOf(file: NamesFile, index: HikeIndex): { hike: FoundName; names: string[]; words: string; at: LngLat }[] {
  const number = new Map(index.squares.map((k, i) => [k, i]));
  return file.hikes.flatMap(([key, rows]) => {
    const square = number.get(key), [x, y] = key.slice(key.indexOf('/') + 1).split('_').map(Number);
    if (square === undefined) return [];
    return rows.map(([names, from, kind, trip, where], i) => {
      const all = names.split('|'), place = file.words[where] ?? '';
      return { hike: { id: square * IN_SQUARE + i, name: all[0]!, from: from || '', kind, trip: trip * 100, where: place }, names: all.map((n) => fold(n).replace(/^the /, '')), words: ` ${fold([...all, from || '', place].join(' '))}`, at: [x! + 0.5, y! + 0.5] as LngLat };
    });
  });
}

/**
 * The hikes a typed name finds: every word typed starts a
 * word of its names, its start or its park. The name itself first, then names
 * that begin with it, then the rest, each closest to `near` first.
 */
export function findNames(all: ReturnType<typeof namesOf>, query: string, near: LngLat, max = 20): FoundName[] {
  const q = fold(query);
  if (!q) return [];
  // "Garibaldi Lake Trail" finds the hike to Garibaldi Lake: these words say nothing of which hike.
  const typed = q.split(' '), own = typed.filter((w) => !/^(the|trails?|hikes?|routes?)$/.test(w));
  const words = (own.length ? own : typed).map((w) => ` ${w}`);
  return all.filter((x) => words.every((w) => x.words.includes(w)))
    .map((x) => {
      const fit = x.names[0] === q.replace(/^the /, '') || x.names[0] === own.join(' ') ? 0 : x.names.includes(q) ? 1 : x.names.some((n) => n.startsWith(q)) ? 2 : words.every((w) => ` ${x.names.join(' ')}`.includes(w)) ? 3 : 4;
      return { x, fit, d: metres(x.at, near) };
    })
    .sort((a, b) => a.fit - b.fit || a.d - b.d)
    .slice(0, max).map((r) => r.x.hike);
}
