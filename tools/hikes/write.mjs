// The finished hikes as the app reads them: one file for each square degree of
// Canada, the list of those squares, and every hike's name to search (public/hikes/,
// read by core/routes/hike-files.ts, which says what each letter means).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { FLAGS } from '../../core/routes/hike-files.ts';
import { metres } from '../../core/routes/join.ts';
import { packLine } from '../../core/routes/packed-line.ts';

/**
 * How hard a hike is, when nobody official says: the energy it takes (Shenandoah
 * National Park's measure, the square root of twice the climb in feet times the miles,
 * with the bands set for mountain days: Garibaldi Lake is hard, Panorama Ridge very hard),
 * never easy where the map marks hands-on or exposed ground, and hard when it is a
 * long steep climb whatever its length (the Grouse Grind).
 */
export function difficultyOf(h) {
  const effort = Math.sqrt(2 * (h.climb ?? 0) * 3.281 * (h.shape === 'out-and-back' ? 2 * h.m : h.m) / 1609);
  let k = effort < 60 ? 0 : effort < 130 ? 1 : effort < 280 ? 2 : 3;
  if (h.sac >= 4) k = Math.max(k, 2); else if (h.sac === 3) k = Math.max(k, 1);
  if (h.climb > 400 && h.climb > 0.25 * h.m) k = Math.max(k, 2);
  return ['easy', 'moderate', 'hard', 'very hard'][k];
}
const RATING = { easy: 'easy', moderate: 'moderate', difficult: 'hard' };

export const flagsOf = (h) => (h.sac >= 4 ? FLAGS.scramble : 0) | (h.sac === 3 ? FLAGS.steep : 0) | (h.faint ? FLAGS.faint : 0) | (h.rough ? FLAGS.rough : 0) | (h.noDogs ? FLAGS.noDogs : 0) | (h.paved > 0.5 ? FLAGS.paved : 0) | (h.camp ? FLAGS.camp : 0) | (h.permit ? FLAGS.permit : 0);

/** Marks the hikes that pass a campsite or hut on the way, within 150 m; those that end at one say so already. */
export function passCamps(hikes, places) {
  const CELL = 0.005, cells = new Map(), key = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  for (const p of places) if (p.kind === 'camp' || p.kind === 'hut') { const k = key(...p.at); const l = cells.get(k); if (l) l.push(p.at); else cells.set(k, [p.at]); }
  for (const h of hikes) {
    if (h.kind === 'camp' || h.kind === 'hut') continue;
    h.camp = h.line.some(([x, y]) => [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => (cells.get(key(x + i * CELL, y + j * CELL)) ?? []).some((c) => metres(c, [x, y]) < 150))));
  }
}

export function writeHikes(hikes, places, starts, about, dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  passCamps(hikes, places);
  const squares = new Map();
  const at = (lng, lat) => { const k = `${Math.floor(lng)}_${Math.floor(lat)}`; let s = squares.get(k); if (!s) squares.set(k, s = { hikes: [], places: [], starts: [] }); return s; };
  for (const h of hikes) {
    const said = h.official?.rating ?? h.published?.difficulty;
    at(h.lo / 1e7, h.la / 1e7).hikes.push({
      n: h.name, f: h.from, a: h.also, k: h.kind, s: h.shape, m: h.m, c: h.climb, h: h.hours, t: h.high,
      d: RATING[said] ?? difficultyOf(h), r: RATING[said] ? 1 : undefined,
      b: h.start.name || h.start.road || undefined, bk: h.start.kind, v: h.via.length ? h.via : undefined, p: h.park, q: h.where, g: flagsOf(h) || undefined,
      o: h.published ? 'parks-canada' : h.official?.source, u: h.published?.url, w: h.marked ? 1 : undefined, l: packLine(h.line),
    });
  }
  for (const p of places) at(p.at[0], p.at[1]).places.push([p.name, p.kind, ...p.at]);
  for (const s of starts) at(s.at[0], s.at[1]).starts.push(...s.at);
  const table = [], number = new Map();
  const word = (w) => { if (!w) return -1; let k = number.get(w); if (k === undefined) { k = table.length; table.push(w); number.set(w, k); } return k; };
  const index = [];
  for (const [key, s] of [...squares].sort()) {
    s.hikes.sort((a, b) => (a.n < b.n ? -1 : a.n > b.n ? 1 : a.m - b.m));
    writeFileSync(`${dir}/${key}.json`, JSON.stringify({ e: about.made, ...s }));
    // Name (with its other names after a bar), square, kind, whole trip in 100 m, park or province.
    if (s.hikes.length) index.push([key, s.hikes.map((h) => [h.a ? `${h.n}|${h.a.join('|')}` : h.n, h.f ?? 0, h.k, Math.round((h.s === 'out-and-back' ? 2 : 1) * h.m / 100), word(h.p ?? h.q)])]);
  }
  const keys = [...squares.keys()].sort();
  writeFileSync(`${dir}/index.json`, JSON.stringify({ version: 1, ...about, hikes: hikes.length, squares: keys }));
  writeFileSync(`${dir}/names.json`, JSON.stringify({ version: 1, words: table, hikes: index }));
  return { squares: squares.size };
}
