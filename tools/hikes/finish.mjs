// From every way worked out to the list a person reads: ways that are one hike
// become one, the names they go by, and what the parks publish about them.
import { endOf, gap } from './graph.mjs';
import { core, fold } from './make.mjs';

const KIND = ['peak', 'lake', 'waterfall', 'glacier', 'pass', 'hut', 'beach', 'sight', 'viewpoint', 'camp', 'loop', 'trail'];
const FROM = { place: 0, trail: 1, route: 2 };

const words = (s) => new Set(core(s).split(' ').filter((w) => w.length > 2));
const share = (a, b) => { const x = words(a), y = words(b); for (const w of x) if (y.has(w)) return true; return false; };

/** Metres two ways have in common. */
function common(g, a, b) { let m = 0; for (const e of a.edges) if (b.set.has(e)) m += g.len[e]; return m; }

/**
 * The same walk under several names (a lake, its campsite and hut, the trail to
 * them) becomes one hike with one name; the others are kept in `also`, for the search.
 */
export function mergeHikes(R) {
  const { g } = R;
  // Pieces of a trail whose marked route is there whole are not hikes of their own.
  const routes = new Map();
  for (const h of R.hikes) if (h.source === 'route') { const k = core(h.name); const l = routes.get(k); if (l) l.push(h); else routes.set(k, [h]); }
  for (const l of routes.values()) for (const h of l) h.set = new Set(h.edges);
  const hikes = R.hikes.filter((h) => h.source !== 'trail' || !(routes.get(core(h.name)) ?? []).some((r) => r.m >= h.m && common(g, h, r) > 0.5 * h.m));
  const cell = (p) => `${Math.round(g.lat[g.node[p]] / 1e5)},${Math.round(g.lon[g.node[p]] / 1e5)}`;
  const groups = new Map();
  for (const h of hikes) {
    h.set = new Set(h.edges);
    h.also = [];
    h.endAt = h.shape === 'loop' ? null : endOf(g, h.p, h.edges);
    const [la, lo] = cell(h.p).split(',').map(Number);
    let key = null;
    for (let y = la - 1; y <= la + 1 && key === null; y++) for (let x = lo - 1; x <= lo + 1; x++) if (groups.has(`${y},${x}`)) { key = `${y},${x}`; break; }
    key ??= `${la},${lo}`;
    const l = groups.get(key); if (l) l.push(h); else groups.set(key, [h]);
  }
  const out = [];
  for (const all of groups.values()) {
    // Longest first: a shorter way inside it joins it, not the other way round.
    all.sort((a, b) => b.m - a.m || FROM[b.source] - FROM[a.source]);
    const kept = [];
    for (const h of all) {
      const into = kept.find((k) => {
        const one = common(g, h, k);
        if (one < 0.85 * h.m) return false;
        const part = h.m / k.m, near = k.m - h.m < 1200;
        if ((k.shape === 'loop') !== (h.shape === 'loop')) return false;
        // Mount Bourgeau and Bourgeau Lake share a name and a trail, and are two hikes.
        const twoPlaces = h.kind !== k.kind && [h, k].every((x) => ['peak', 'lake', 'waterfall', 'pass', 'glacier'].includes(x.kind));
        if (core(h.name) === core(k.name)) return part > (twoPlaces ? 0.9 : 0.6);
        if (part > 0.97) return true;
        // A camp, hut or viewpoint on the way to the lake or peak of the same name.
        return near && part > 0.8 && share(h.name, k.name) && !(h.kind === 'peak' && k.kind === 'peak');
      });
      if (into) { into.group.push(h); } else { h.group = [h]; kept.push(h); }
    }
    for (const k of kept) {
      // The name: of the best-known kind of place, unless the trail's own name says the same with more.
      const ends = k.group.filter((h) => k.m - h.m < 1200);
      const best = ends.filter((h) => h.source === 'place').sort((a, b) => KIND.indexOf(a.kind) - KIND.indexOf(b.kind) || b.m - a.m)[0];
      const trail = ends.filter((h) => h.source !== 'place').sort((a, b) => FROM[b.source] - FROM[a.source])[0];
      let name = k.name, kind = k.kind;
      if (best) { name = best.name; kind = best.kind; }
      // A signed route is known by its own name (the Grouse Grind), unless it is the place's (Garibaldi Lake Trail).
      const signed = trail && trail.source === 'route' && core(trail.name) !== core(best?.name ?? '') && trail.m > 0.75 * k.m;
      if (trail && (signed || !best || !['peak', 'lake', 'waterfall', 'hut', 'pass', 'glacier'].includes(best.kind))) { name = trail.name; kind = best?.kind ?? trail.kind; }
      k.also = [...new Set(k.group.map((h) => h.name).filter((n) => core(n) !== core(name)))];
      k.names = [...new Set(k.group.map((h) => h.name))];
      k.marked = k.group.some((h) => h.source === 'route');
      k.official = k.group.find((h) => h.official)?.official;
      k.relation = k.group.find((h) => h.relation)?.relation;
      k.name = name; k.kind = kind;
      out.push(k);
    }
  }
  // "Garibaldi Lake Trail" ends at the campsite on Garibaldi Lake: it is the way to the lake.
  const named = new Map();
  for (const t of R.goals) { const k = core(t.name); const l = named.get(k); if (l) l.push(t); else named.set(k, [t]); }
  for (const h of out) {
    if (!h.endAt || ['peak', 'lake', 'waterfall', 'glacier', 'pass'].includes(h.kind)) continue;
    const n = g.node[h.endAt];
    const to = (named.get(core(h.name)) ?? []).filter((t) => ['peak', 'lake', 'waterfall', 'glacier', 'pass'].includes(t.kind)).find((t) => t.nodes.some((x) => gap(g.lat[x], g.lon[x], g.lat[n], g.lon[n]) < 800));
    if (to) { h.kind = to.kind; if (h.name !== to.name) { h.also.push(h.name); h.name = to.name; } }
  }
  // "Mount Seymour Trail" that stops short of the top, or goes on past it, beside "Mount Seymour" itself.
  const alike = new Map(), gone = new Set();
  for (const h of out) { const k = core(h.name); const l = alike.get(k); if (l) l.push(h); else alike.set(k, [h]); }
  for (const l of alike.values()) for (const k of l) for (const h of l) {
    if (h === k || gone.has(h) || gone.has(k) || (k.shape === 'loop') !== (h.shape === 'loop')) continue;
    if (gap(g.lat[g.node[h.p]], g.lon[g.node[h.p]], g.lat[g.node[k.p]], g.lon[g.node[k.p]]) > 400 || Math.abs(h.m - k.m) > 1200) continue;
    if (common(g, h, k) < 0.7 * Math.min(h.m, k.m)) continue;
    // The one that goes to the place itself stays; of two alike, the longer.
    const goes = (x) => x.group.some((y) => y.source === 'place' && core(y.name) === core(x.name)) ? 1 : 0;
    if (goes(k) > goes(h) || goes(k) === goes(h) && k.m >= h.m) { gone.add(h); k.official ??= h.official; k.marked ||= h.marked; k.relation ??= h.relation; k.names = [...new Set([...k.names, ...h.names])]; }
  }
  return out.filter((h) => !gone.has(h));
}

/** Two hikes that end at the same place by different ways say which: "from Rubble Creek", "via Helm Creek Trail". */
export function tellApart(hikes) {
  const by = new Map();
  for (const h of hikes) { const k = fold(h.name); const l = by.get(k); if (l) l.push(h); else by.set(k, [h]); }
  for (const same of by.values()) {
    for (const h of same) {
      h.from = '';
      const near = same.filter((o) => o !== h && gap(o.la, o.lo, h.la, h.lo) < 40_000);
      if (!near.length) continue;
      const start = tidyStart(h.start.name) || tidyStart(startBy(h));
      const own = h.via.find((v) => core(v) !== core(h.name) && !near.some((o) => o.via.includes(v)));
      if (start && core(start) !== core(h.name) && !near.some((o) => (tidyStart(o.start.name) || tidyStart(startBy(o))) === start)) h.from = `from ${start}`;
      else if (own) h.from = `by ${own}`;
    }
  }
  return hikes;
}
/** A car park without a name goes by its road's, when that is known. */
const startBy = (h) => h.start.road ?? '';
/** "Rubble Creek Trailhead" as a place to set out from: "Rubble Creek". */
export const tidyStart = (s) => (s ?? '').replace(/\s*(-\s*)?(trail\s?head|trail\s+head|parking( lot| area)?|stationnement|car park|day use( area)?|public parking)\s*$/i, '').replace(/^(parking( lot)?|stationnement|p\d+)\s*(-|–|:|du|de la|de)?\s*/i, '').trim();

/** What the parks publish (tools/hikes/published/): names, distances, climbs and ratings of hikes, matched to ours by name, place and length. */
export function matchPublished(hikes, published, boxes) {
  const report = [];
  const used = new Map();
  for (const p of published) {
    const box = boxes[p.park];
    if (!box) continue;
    const near = hikes.filter((h) => h.lo >= box[0] * 1e7 && h.lo <= box[2] * 1e7 && h.la >= box[1] * 1e7 && h.la <= box[3] * 1e7);
    // "Sentinel Pass via Larch Valley", "Larch Valley / Minnestimma Lakes", "Arnica Lake (to Vista Lake)": each way of saying it.
    const says0 = p.name.replace(/#\d+/g, ' ').replace(/\b(backcountry )?campground\b/gi, ' ');
    const forms = [says0, says0.replace(/\(.*?\)/g, ' '), says0.replace(/\s(via|from|by|to|and)\s.*$/i, ''), ...says0.split(/\s*[/;(),]\s*|\s(?:and|to)\s/i)].map(words).filter((x) => x.size);
    let best = null;
    for (const h of near) {
      let name = 0;
      for (const [n, w] of [[h.name, 1], ...h.names.map((x) => [x, 1]), ...h.via.map((x) => [x, 0.75])]) {
        const x = words(n);
        forms.forEach((mine, i) => {
          let hit = 0;
          for (const q of x) if (mine.has(q)) hit++;
          name = Math.max(name, x.size ? (i ? 0.9 : 1) * w * hit / Math.max(x.size, mine.size) : 0);
        });
      }
      if (name < 0.5) continue;
      const trip = h.shape === 'out-and-back' ? 2 * h.m : h.m, km = p.km * 1000;
      const says = [h.m, trip, 2 * h.m];
      const off = Math.min(...says.map((m) => Math.abs(Math.log(m / km))));
      const score = off + (1 - name) * 0.5;
      if (!best || score < best.score) best = { h, off, name, score };
    }
    report.push({ p, hit: best && best.off < 0.2 ? best.h : null, near: best?.h ?? null, off: best?.off ?? null });
    if (best && best.off < 0.2 && (!used.has(best.h) || used.get(best.h) > best.score)) { used.set(best.h, best.score); best.h.published = p; }
  }
  return report;
}

/** Words on the map that name no hike: map codes ("28", "LR-2"), a bare "Lookout", a city's whole network, routes for bikes, canoes or snowmobiles. */
const NO_NAME = /^(the )?(lookout|look out|view ?point|scenic view|viewing platform|observation (deck|tower|platform)|site d observation|point de vue|belvedere|water tower|warming (shelter|hut)|picnic shelter|shelter|connect(or|ing)( trail)?|access( trail)?|pack out your garbage)$/;
const NOT_A_HIKE = /\b(snowmobile|motoneige|canoe route|multi use trails|route verte|veloroute|side trails|pluz|ohv|atv|jeep (trail|road))\b|^(gdt|cdt|pct) /;
export const wellNamed = (name) => /\p{L}{3}/u.test(name) && !NO_NAME.test(fold(name)) && !NOT_A_HIKE.test(fold(name));
/** Hikes people can call by a name, in Canada at one end at least. One that goes by a map code takes its other name where it has one. */
export function withNames(hikes) {
  return hikes.filter((h) => {
    if (!h.where || NOT_A_HIKE.test(fold(h.name))) return false;
    if (wellNamed(h.name)) return true;
    const other = h.also?.find(wellNamed);
    if (other) { h.also = h.also.filter((n) => n !== other); h.name = other; }
    return !!other;
  });
}
