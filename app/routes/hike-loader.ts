// Reads the hikes of Canada and the US for Find and the pencil (public/hikes/,
// public/hikes-us/): the squares
// of one degree near the middle of the map, a few held at once so a phone's
// memory stays free, and every hike's name when something is typed. Squares
// seen before are kept on the phone and open without signal.
import type { Place } from '../../core/routes/route';
import { entryOf, findNames, namesOf, squareOf, squaresIn, type FoundName, type HikeIndex, type HikeKind, type NamesFile, type SquareFile, type TrailEntry } from '../../core/routes/hike-files';
import type { LngLat } from '../../core/routes/join';
import { fetchKeptBytes } from '../data/kept-fetch';
import { savedOnlyActive } from '../data/connection';

/** Squares held at once, and read for one view; a view over more than that reads only the few around its middle. */
const HELD = 9, WIDE = 4;
const FRESH_MS = 90 * 24 * 3_600_000;

type View = [number, number, number, number];
interface Square { hikes: TrailEntry[]; places: Place[]; starts: LngLat[] }

/** The two countries' hikes; each is built on its own and has its own squares, two of them where the border runs through one. */
type Country = 'ca' | 'us';
/** A square's key among both countries': "us/-122_47" for one of the US. */
const countryOf = (key: string): Country => (key.startsWith('us/') ? 'us' : 'ca');
/** The names of the US are read when the map is this near one of its squares (degrees): a megabyte or more, which most do not need. */
const NEAR_US = 3;

/** What a kind of place is among a route's points. */
export const pointKind = (k: HikeKind): Place['kind'] | null => (k === 'peak' || k === 'lake' || k === 'hut' || k === 'camp' ? k : k === 'loop' || k === 'trail' ? null : 'sight');

export function hikeLoader(changed: () => void) {
  let index: HikeIndex | null = null;
  let number = new Map<string, number>();
  let reading: Promise<void> | null = null;
  let failed = false;
  const names = new Map<Country, ReturnType<typeof namesOf>>(), readingNames = new Set<Country>();
  let namesFailed = false;
  /** Each country's edition. */
  const made: Record<Country, string> = { ca: '', us: '' };
  /** In the order they were last used, the oldest first. */
  const held = new Map<string, Square>();
  const asking = new Map<string, Promise<void>>();
  const missing = new Set<string>();

  // A chat preview reads the main site's hikes instead of carrying its own copy: VITE_HIKES_BASE at build time.
  const base = new URL((import.meta.env.VITE_HIKES_BASE as string | undefined) ?? 'hikes/', document.baseURI);
  const file = (name: string) => new URL(name.startsWith('us/') ? `../hikes-us/${name.slice(3)}` : name, base).href;
  async function json<T>(name: string): Promise<T> {
    const r = await fetch(file(name), { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return await r.json() as T;
  }
  function readIndex(): Promise<void> {
    return reading ??= Promise.all([json<HikeIndex>('index.json'), json<HikeIndex>('us/index.json').catch((err: unknown) => { console.warn('no list of US hikes', err); return null; })]).then(([ca, us]) => {
      made.ca = ca.made;
      made.us = us?.made ?? '';
      index = { ...ca, squares: [...ca.squares, ...(us?.squares ?? []).map((k) => `us/${k}`)] };
      number = new Map(index.squares.map((k, at) => [k, at]));
      failed = false;
    }).catch((err: unknown) => { console.warn('no list of hikes', err); failed = true; }).finally(changed);
  }

  async function readSquare(key: string): Promise<void> {
    const parse = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as SquareFile;
    const ask = (fresh: number) => fetchKeptBytes(`${file(`${key}.json`)}?v=${made[countryOf(key)]}`, `hikes-${key}`, fresh, !savedOnlyActive());
    let got = await ask(FRESH_MS), s = got && parse(got.bytes);
    // Kept from an older edition of the hikes than the index.
    if (s && got!.kept && s.e !== made[countryOf(key)]) { got = await ask(0); s = got && parse(got.bytes); }
    if (!s) throw new Error('not kept on this phone');
    const at = number.get(key)!;
    held.set(key, {
      hikes: s.hikes.map((h, i) => entryOf(h, at, i)),
      places: s.places.flatMap(([name, k, lng, lat]) => { const kind = pointKind(k); return kind ? [{ name, kind, lng, lat }] : []; }),
      starts: s.starts.flatMap((x, i) => (i % 2 ? [] : [[x, s.starts[i + 1]!] as LngLat])),
    });
  }
  /** Reads a square, or waits for the one asking is on; never fails. */
  function square(key: string): Promise<void> {
    if (held.has(key)) { const s = held.get(key)!; held.delete(key); held.set(key, s); return Promise.resolve(); }
    let p = asking.get(key);
    if (!p) {
      p = readSquare(key).then(() => { missing.delete(key); }, (err: unknown) => { console.warn(`no hikes for ${key}`, err); missing.add(key); }).finally(() => {
        asking.delete(key);
        while (held.size > HELD) held.delete(held.keys().next().value!);
      });
      asking.set(key, p);
    }
    return p;
  }
  function wanted(view: View): string[] {
    const all = squaresIn(view);
    return (all.length > HELD ? all.slice(0, 2 * WIDE) : all).flatMap((k) => [k, `us/${k}`]).filter((k) => number.has(k)).slice(0, all.length > HELD ? WIDE : HELD);
  }

  const hikes = () => [...held.values()].flatMap((s) => s.hikes);
  return {
    /** The hikes read so far; what the view still lacks is asked for, and `changed` called as it comes. */
    near(view: View): TrailEntry[] {
      if (!index) { void readIndex(); return []; }
      for (const k of wanted(view)) if (!held.has(k)) { if (!missing.has(k) && !asking.has(k)) void square(k).then(changed); } else void square(k);
      return hikes();
    },
    /** The view's squares, read; for a tapped trail, which wants the places and starts round it. */
    async ready(view: View): Promise<void> {
      await readIndex();
      if (index) await Promise.all(wanted(view).map(square));
    },
    state(view: View): 'reading' | 'ready' | 'failed' {
      if (!index) return failed ? 'failed' : 'reading';
      const need = wanted(view).filter((k) => !held.has(k));
      return need.some((k) => !missing.has(k)) ? 'reading' : need.length && need.length === wanted(view).length ? 'failed' : 'ready';
    },
    /** Asks again for what could not be read. */
    retry() { missing.clear(); if (failed) { reading = null; failed = false; } if (namesFailed) namesFailed = false; },
    byId: (id: number): TrailEntry | undefined => { const key = index?.squares[squareOf(id)]; return key === undefined ? undefined : held.get(key)?.hikes.find((h) => h.id === id); },
    /** A hike the search found, its square read first. */
    async open(f: FoundName): Promise<TrailEntry | undefined> {
      const key = index?.squares[squareOf(f.id)];
      if (key === undefined) return undefined;
      missing.delete(key);
      await square(key);
      const all = held.get(key)?.hikes ?? [], hit = all.find((h) => h.id === f.id);
      // A square kept from another edition has its hikes in another order.
      return hit?.name === f.name ? hit : all.find((h) => h.name === f.name && h.from === f.from) ?? all.find((h) => h.name === f.name);
    },
    /** What a typed name finds; null while the names are being read, 'failed' when they could not be. */
    find(query: string, near: LngLat): FoundName[] | null | 'failed' {
      const countries: Country[] = ['ca'];
      if (index?.squares.some((k) => { if (countryOf(k) !== 'us') return false; const [x, y] = k.slice(3).split('_').map(Number); return Math.abs(x! + 0.5 - near[0]) < NEAR_US && Math.abs(y! + 0.5 - near[1]) < NEAR_US; })) countries.push('us');
      if (index && countries.every((k) => names.has(k))) return findNames(countries.flatMap((k) => names.get(k)!), query, near);
      if (namesFailed || failed) return 'failed';
      if (!index) { void readIndex(); return null; }
      for (const country of countries) {
        if (names.has(country) || readingNames.has(country)) continue;
        readingNames.add(country);
        const before = country === 'us' ? 'us/' : '';
        void json<NamesFile>(`${before}names.json`).then((f) => { names.set(country, namesOf({ ...f, hikes: f.hikes.map(([k, rows]) => [before + k, rows]) }, index!)); })
          .catch((err: unknown) => { console.warn('no names of hikes', err); namesFailed = true; }).finally(() => { readingNames.delete(country); changed(); });
      }
      return null;
    },
    places: () => [...held.values()].flatMap((s) => s.places),
    starts: () => [...held.values()].flatMap((s) => s.starts),
    hikes,
  };
}
