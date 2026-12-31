// The sums behind the Rivers layer's files (tools/rivers/build.mjs), without
// any downloading, so they can be tested.

const RAD = Math.PI / 180;
export const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos(((a.lat + b.lat) / 2) * RAD));
const round = (v) => (v >= 100 ? Math.round(v) : Number(v.toPrecision(3)));
const quantile = (sorted, p) => { const i = p * (sorted.length - 1), a = Math.floor(i), b = Math.min(sorted.length - 1, a + 1); return sorted[a] + (sorted[b] - sorted[a]) * (i - a); };

/** Shares of all days with less water, at the ends of the ten colour steps: finer at the top, where floods are. */
export const SHARES = [0, 0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.97, 0.99, 0.998, 1];
/** Fewer days than this (two years) say too little about a river. */
const FEWEST_DAYS = 730;

/** A gauge's record from its daily means [date, level m, flow m³/s]: null when too short. */
export function record(rows) {
  const days = rows.filter((r) => typeof r[2] === 'number' && r[2] >= 0);
  if (days.length < FEWEST_DAYS) return null;
  const all = days.map((r) => r[2]).sort((a, b) => a - b);
  if (all.at(-1) <= 0) return null;
  const mon = Array.from({ length: 12 }, (_, m) => {
    const q = days.filter((r) => Number(r[0].slice(5, 7)) === m + 1).map((r) => r[2]).sort((a, b) => a - b);
    return q.length >= 20 ? [0.1, 0.5, 0.9].map((p) => round(quantile(q, p))) : null;
  });
  return { pct: SHARES.map((p) => round(quantile(all, p))), mon, years: new Set(days.map((r) => r[0].slice(0, 4))).size, last: days.at(-1)[0].slice(0, 4) };
}

/**
 * Level from flow, h = h0 + (Q / a)^(1/b), fitted to the last four years a
 * gauge has: [ln a, b, h0, typical miss in cm]. Null when they do not go together.
 */
export function fitRating(rows, fewest = 200) {
  const both = rows.filter((r) => typeof r[1] === 'number' && r[2] > 0).slice(-1460);
  if (both.length < fewest) return null;
  const h = both.map((r) => r[1]), lnQ = both.map((r) => Math.log(r[2])), lowest = Math.min(...h), span = Math.max(...h) - lowest;
  if (span < 0.1) return null;
  let best = null;
  for (let k = 0; k <= 60; k++) {
    const h0 = lowest - 0.005 - span * 1.5 * (k / 60) ** 2, x = h.map((v) => Math.log(v - h0));
    let keep = x.map(() => 1), a = 0, b = 0;
    // Three passes: days off the line (ice, weeds, a moved bed) count less each time.
    for (let pass = 0; pass < 3; pass++) {
      let s = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      x.forEach((v, i) => { const w = keep[i]; s += w; sx += w * v; sy += w * lnQ[i]; sxx += w * v * v; sxy += w * v * lnQ[i]; });
      b = (s * sxy - sx * sy) / (s * sxx - sx * sx); a = (sy - b * sx) / s;
      keep = x.map((v, i) => 1 / (1 + ((lnQ[i] - a - b * v) / 0.05) ** 2));
    }
    if (!(b > 0.5 && b < 8)) continue;
    const miss = h.map((v, i) => Math.abs(h0 + Math.exp((lnQ[i] - a) / b) - v)).sort((p, q) => p - q), typical = quantile(miss, 0.5);
    if (!best || typical < best.typical) best = { a, b, h0, typical };
  }
  return best && best.typical < 0.25 ? [+best.a.toFixed(4), +best.b.toFixed(4), +best.h0.toFixed(3), +(best.typical * 100).toFixed(1)] : null;
}

const SMALL = new Set(['near', 'above', 'below', 'at', 'the', 'of', 'mouth', 'and', 'outlet', 'intake', 'upper', 'lower', 'km']);
const words = (s) => s.toLowerCase().replace(/[a-z0-9’'.]+/g, (w) => (SMALL.has(w) ? w : /\.\w/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).replaceAll("'", '’');
const SMALL_FR = new Set(['a', 'au', 'aux', 'de', 'du', 'des', 'la', 'le', 'les', 'en', 'aval', 'amont', 'sur', 'dans', 'pres', 'km', 'et', 'du', 'avec', 'confluence', 'pont', 'barrage', 'route']);
const WATERS = { RIVIERE: 'Rivière', LAC: 'Lac', RUISSEAU: 'Ruisseau', FLEUVE: 'Fleuve', CANAL: 'Canal', RESERVOIR: 'Réservoir' };
/** "LOUP (RIVIERE DU) A 0,6 KM EN AMONT DU PONT": "Rivière du Loup", "à 0,6 km en amont du pont". The Survey writes them without accents. */
function frenchName([, name, water, of, spot]) {
  const say = (t) => t.toLowerCase().replace(/[a-z0-9]+/g, (w) => (SMALL_FR.has(w) ? w : w[0].toUpperCase() + w.slice(1))).replaceAll("'", '’').replace(/\ba\b/g, 'à').replace(/\bpres\b/g, 'près');
  return { short: `${WATERS[water]}${of ? say(of) : ''} ${say(name)}`, spot: say(spot) };
}
/** "SQUAMISH RIVER NEAR BRACKENDALE" as a name and where on the river it is. */
export function nameOf(name) {
  const french = /^(.+?) \((RIVIERE|LAC|RUISSEAU|FLEUVE|CANAL|RESERVOIR)( [A-Z' ]+)?\) ?(.*)$/.exec(name.replace(/\s+/g, ' '));
  if (french) return frenchName(french);
  const at = name.search(/ (NEAR|ABOVE|BELOW|AT|BETWEEN|NO\.) ?/);
  const short = words(at > 0 ? name.slice(0, at) : name);
  return { short: short[0].toUpperCase() + short.slice(1), spot: at > 0 ? words(name.slice(at + 1)) : '' };
}

const SHORT = { R: 'River', RV: 'River', RIV: 'River', C: 'Creek', CR: 'Creek', CK: 'Creek', CRK: 'Creek', FK: 'Fork', FRK: 'Fork', BR: 'Branch', LK: 'Lake', BYU: 'Bayou', SLU: 'Slough', TRIB: 'Tributary', SPR: 'Spring', SPGS: 'Springs', MF: 'Middle Fork', NF: 'North Fork', SF: 'South Fork', EF: 'East Fork', WF: 'West Fork', NB: 'North Branch', SB: 'South Branch', EB: 'East Branch', WB: 'West Branch', CYN: 'Canyon', LTL: 'Little', LIL: 'Little', MTN: 'Mountain', MT: 'Mount' };
const STATE_END = /(?:[,.] *| +)\(?(?:AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|Nebr|Florida|Calif|Tex|Ariz|Wash)\.?\)?$/i;
const SIDES = { N: 'North', S: 'South', E: 'East', W: 'West', M: 'Middle', MID: 'Middle', NO: 'North', SO: 'South' };
const WHERE = { NR: 'near', BL: 'below', BLW: 'below', BLO: 'below', AB: 'above', ABV: 'above', '@': 'at' };
const PLACES = { RD: 'Road', HWY: 'Highway', ST: 'Street', DR: 'Drive', AV: 'Avenue', AVE: 'Avenue', PKWY: 'Parkway', CYN: 'Canyon', CONFL: 'confluence', BNDY: 'boundary', BLVD: 'Boulevard', LN: 'Lane', CO: 'County', DIV: 'Diversion', RES: 'Reservoir', SPGS: 'Springs', CRK: 'Creek', CTR: 'Center', LK: 'Lake', CR: 'Creek', CK: 'Creek', R: 'River', C: 'Creek', FK: 'Fork', BR: 'Bridge', MTN: 'Mountain', JCT: 'Junction' };
/** "MF SNOQUALMIE R NR TANNER, WA" as a name, "Middle Fork Snoqualmie River", and where on it, "near Tanner": the US Geological Survey shortens its words, each state in its own way. */
export function nameOfUs(name) {
  const all = name.replace(/\s+/g, ' ').trim().replace(STATE_END, '').replace(/\.(?= |$|,)/g, '').replaceAll('@', ' @ ').replace(/\bNO (?=\d)/gi, '№').replace(/\s+/g, ' ').split(' ');
  const plain = (w) => w.toUpperCase().replace(/,$/, '');
  let at = all.findIndex((w, i) => i > 0 && (WHERE[plain(w)] || /^(NEAR|ABOVE|BELOW|AT|BETWEEN|BTW|DS|US|UPSTREAM|DOWNSTREAM)$/.test(plain(w)) || (plain(w) === 'A' && i > 1)));
  if (at < 0) at = all.length;
  const say = (w) => (/^\d+(ST|ND|RD|TH)$/i.test(w) ? w.toLowerCase() : /\d/.test(w) ? w : (w[0] === '(' ? w.slice(0, 2) : w[0]).toUpperCase() + w.slice(w[0] === '(' ? 2 : 1).toLowerCase().replace(/([-/'’])(\w)(?=\w)/g, (_, s, c) => s + c.toUpperCase()));
  const tail = (w) => (w.endsWith(',') ? ',' : ''), little = new Set(['OF', 'THE', 'AND', 'TO', 'IN', 'ON', 'A', 'DE', 'AT', 'NEAR', 'ABOVE', 'BELOW', 'BETWEEN', 'UPSTREAM', 'DOWNSTREAM', 'MOUTH']);
  const short = all.slice(0, at).map((w, i) => (i > 0 && little.has(plain(w)) ? w.toLowerCase() : `${(i > 0 || SHORT[plain(w)]?.includes(' ') || ['LTL', 'LIL', 'MT'].includes(plain(w)) ? SHORT[plain(w)] : undefined) ?? (i < at - 1 ? SIDES[plain(w)] : undefined) ?? say(plain(w))}${tail(w)}`)).join(' ');
  const spot = all.slice(at).map((w, i) => (i === 0 && plain(w) === 'A' ? 'at' : WHERE[plain(w)] ?? (little.has(plain(w)) ? w.toLowerCase() : `${(i > 1 || ['HWY', 'LK', 'CRK', 'SPGS'].includes(plain(w)) ? PLACES[plain(w)] : undefined) ?? (/^(N|S|E|W)$/.test(plain(w)) && i < all.length - at - 1 ? SIDES[plain(w)] : undefined) ?? say(w.replace(/,$/, ''))}${tail(w)}`))).join(' ');
  const tidy = (t) => t.replace(/,$/, '').replaceAll("'", '’').replaceAll('№', 'No. ').replace(/\bMc([a-z])(?=[a-z])/g, (_, c) => `Mc${c.toUpperCase()}`);
  return { short: tidy(short), spot: tidy(spot) };
}

/** Each month's average over all years, from the Survey's own table [month, average, how many years]. Null with none. */
export function monthsOf(rows, unit = 1) {
  const avg = Array.from({ length: 12 }, (_, m) => { const r = (rows ?? []).filter((x) => x[0] === m + 1 && typeof x[1] === 'number' && x[1] >= 0).sort((a, b) => b[2] - a[2])[0]; return r && r[2] >= FEWEST_MONTHS ? [round(r[1] * unit), r[2]] : null; });
  return avg.some(Boolean) ? { avg } : null;
}

/**
 * The gauges a river's size is estimated from: the nearest, counting a
 * difference in the land drained as distance (25 km for each factor of e). A
 * gauge counts by its closeness; shares are parts of 1,000.
 */
export function neighbours(gauges, at, most) {
  const near = gauges.map((gauge) => ({ gauge, km: km(gauge, at), far: km(gauge, at) + 25 * Math.abs(Math.log(gauge.area / at.area)) })).sort((a, b) => a.far - b.far).slice(0, most);
  const sum = near.reduce((s, n) => s + 1 / (n.far + 10), 0);
  return near.map((n) => ({ gauge: n.gauge, km: n.km, share: Math.round(1000 / (n.far + 10) / sum) }));
}

/** The piece of river [id, into, area, lat, lon] a gauge stands on: close by, and draining the same land within 15%. */
export function matchReach(reaches, g) {
  let best = null;
  for (const r of reaches) {
    if (Math.abs(r[3] - g.lat) > 0.15 || Math.abs(Math.log(r[2] / g.area)) > 0.15) continue;
    const far = km(g, { lat: r[3], lon: r[4] });
    if (far < Math.min(15, 3 + Math.sqrt(g.area) * 0.06) && (!best || far < best.far)) best = { far, r };
  }
  return best?.r ?? null;
}

/** Up to five places that stand for the land draining past a piece of river, each with its share (of 100): [lat, lon, share]. */
export function basinPoints(upstream, from, most = 5) {
  const all = [], todo = [from], seen = new Set();
  while (todo.length) { const r = todo.pop(); if (seen.has(r[0])) continue; seen.add(r[0]); all.push([r[3], r[4]]); todo.push(...(upstream.get(r[0]) ?? [])); }
  const n = Math.min(most, Math.ceil(all.length / 3)), sorted = [...all].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let mid = Array.from({ length: n }, (_, k) => sorted[Math.floor(((k + 0.5) * sorted.length) / n)]), groups = [];
  for (let pass = 0; pass < 12; pass++) {
    groups = mid.map(() => []);
    for (const p of all) { let b = 0; mid.forEach((m, k) => { if (Math.hypot(p[0] - m[0], (p[1] - m[1]) * 0.65) < Math.hypot(p[0] - mid[b][0], (p[1] - mid[b][1]) * 0.65)) b = k; }); groups[b].push(p); }
    mid = groups.map((g, k) => (g.length ? [0, 1].map((i) => g.reduce((s, p) => s + p[i], 0) / g.length) : mid[k]));
  }
  return mid.map((m, k) => [+m[0].toFixed(2), +m[1].toFixed(2), Math.round((100 * groups[k].length) / all.length)]).filter((p) => p[2] > 0);
}

/** Rapids closer than 60 m are one; an official name goes to the nearest within 1 km, or stands where the name's own place is. */
export function thin(at, names) {
  const out = [];
  const cells = new Map();
  for (const [lon, lat] of at) {
    const key = [Math.round(lat * 100), Math.round(lon * 100)], near = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(`${key[0] + i},${key[1] + j}`) ?? []));
    if (near.some((s) => km(s, { lat, lon }) < 0.06)) continue;
    const s = { lon, lat };
    out.push(s);
    cells.set(key.join(), [...(cells.get(key.join()) ?? []), s]);
  }
  for (const [name, lon, lat] of names) {
    const best = out.filter((s) => !s.name && km(s, { lat, lon }) < 1).sort((a, b) => km(a, { lat, lon }) - km(b, { lat, lon }))[0];
    if (best) best.name = name; else out.push({ lon, lat, name });
  }
  return out;
}

/** A rapid's class as the International Scale writes it ("3+" is "III+", "2-3" is "II–III"); undefined where it is none. */
export function classOf(text) {
  const one = (t) => { const m = /^(?:class )?(?:([1-6])|(VI|IV|V|I{1,3}))([+-]?)$/i.exec(t.trim()); return m ? (m[1] ? ['I', 'II', 'III', 'IV', 'V', 'VI'][m[1] - 1] : m[2].toUpperCase()) + m[3].replace('-', '−') : null; };
  const whole = one(text);
  if (whole) return whole;
  const ends = text.split(/\s*(?:[-–/;]|to)\s*/).filter(Boolean).map(one);
  return ends.length === 2 && ends.every(Boolean) ? (ends[0] === ends[1] ? ends[0] : `${ends[0]}–${ends[1]}`) : undefined;
}
/** The rapids of the US from rapids-us.json's rows [lon, lat, name, class]: one for each within 60 m, a name or class told twice within 2 km kept once. */
export function rapidsOf(rows) {
  const out = thin(rows.filter((r) => !r[2] && !r[3]), []), told = rows.filter((r) => r[2] || r[3]).map(([lon, lat, name, cls]) => ({ lon, lat, name: name || undefined, cls: classOf(cls) }));
  const cells = new Map(), key = (s, i = 0, j = 0) => `${Math.floor(s.lat * 40) + i},${Math.floor(s.lon * 40) + j}`, put = (s) => { const k = key(s); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s); }, near = (s, far) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(key(s, i, j)) ?? [])).map((o) => [km(o, s), o]).filter((x) => x[0] < far).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  out.forEach(put);
  for (const s of told) {
    const twin = s.name && near(s, 2).find((o) => o.name?.toLowerCase() === s.name.toLowerCase()), spot = twin ?? near(s, 0.3).find((o) => (!o.name || !s.name) && (!o.cls || !s.cls));
    if (spot) { spot.name ??= s.name; spot.cls ??= s.cls; } else { out.push(s); put(s); }
  }
  return out;
}

/** Fewer whole months than this say too little about a month's average. */
const FEWEST_MONTHS = 3;
/** Each month's average flow over all years on record, from monthly means ["1986-09", m³/s]: [average, how many years], and the first year. Null with none. */
export function averages(rows) {
  const known = rows.filter((r) => typeof r[1] === 'number' && r[1] >= 0);
  const avg = Array.from({ length: 12 }, (_, m) => {
    const q = known.filter((r) => Number(r[0].slice(5, 7)) === m + 1).map((r) => r[1]);
    return q.length >= FEWEST_MONTHS ? [round(q.reduce((a, b) => a + b, 0) / q.length), q.length] : null;
  });
  return avg.some(Boolean) ? { avg, since: Math.min(...known.map((r) => Number(r[0].slice(0, 4)))) } : null;
}

/** A river's pieces [from, to, area, points, line, gauged] in order going up, joined into longer ones while they touch and drain about the same land (within 12%), up to `most` metres and none past a gauge. Each keeps the numbers of its lines. */
export function joinPieces(pieces, most = 12_000) {
  const out = [];
  for (const [from, to, area, points, line, gauged] of [...pieces].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && !last.gauged && Math.abs(from - last.to) < 1 && to - last.from < most && Math.abs(Math.log(last.area / area)) < 0.12) { last.points.push(...points.slice(1)); last.to = to; last.lines.push(line); last.gauged = gauged; } else out.push({ from, to, area, points: [...points], lines: [line], gauged });
  }
  return out;
}

/** A line in parts of no more than about `most` km each, which end where the next begins. */
export function cutUp(points, most) {
  const out = [];
  let part = [points[0]], long = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], far = km(a, b);
    let done = 0;
    while (long + far - done > most && far > 0) {
      done += most - long;
      const at = { lat: a.lat + ((b.lat - a.lat) * done) / far, lon: a.lon + ((b.lon - a.lon) * done) / far };
      part.push(at); out.push(part); part = [at]; long = 0;
    }
    long += far - done;
    part.push(b);
  }
  // A crumb at the end stays with the part before it.
  if (out.length && long < most / 4) out.at(-1).push(...part.slice(1)); else out.push(part);
  return out;
}

/** Fewer points for the same line: none left out is further than `off` from it (Douglas and Peucker's way). */
export function simplify(points, off) {
  const keep = new Uint8Array(points.length), todo = [[0, points.length - 1]];
  keep[0] = keep[points.length - 1] = 1;
  while (todo.length) {
    const [i, j] = todo.pop(), a = points[i], b = points[j], dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    let far = off, at = -1;
    for (let k = i + 1; k < j; k++) {
      const p = points[k], t = len ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0, d = Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
      if (d > far) { far = d; at = k; }
    }
    if (at > 0) { keep[at] = 1; todo.push([i, at], [at, j]); }
  }
  return points.filter((_, k) => keep[k]);
}

/** The parts of a line inside a square from `lo` to `hi` both ways, cut at its sides. */
export function clip(points, lo, hi) {
  const out = [];
  let part = null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b.x - a.x, dy = b.y - a.y;
    let t0 = 0, t1 = 1;
    for (const [p, q] of [[-dx, a.x - lo], [dx, hi - a.x], [-dy, a.y - lo], [dy, hi - a.y]]) {
      if (p === 0) { if (q < 0) t1 = -1; } else if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p);
    }
    if (t0 > t1) { part = null; continue; }
    if (!part || t0 > 0) out.push(part = [{ x: a.x + t0 * dx, y: a.y + t0 * dy }]);
    part.push({ x: a.x + t1 * dx, y: a.y + t1 * dy });
    if (t1 < 1) part = null;
  }
  return out;
}

// BC Albers (EPSG:3005), the province's own map grid, on the GRS80 ellipsoid.
const E2 = 0.00669438002290, ECC = Math.sqrt(E2), SEMI = 6_378_137;
const qOf = (sin) => (1 - E2) * (sin / (1 - E2 * sin * sin) - Math.log((1 - ECC * sin) / (1 + ECC * sin)) / (2 * ECC));
const mOf = (lat) => Math.cos(lat) / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
const [P1, P2, P0] = [50, 58.5, 45].map((d) => d * RAD);
const N = (mOf(P1) ** 2 - mOf(P2) ** 2) / (qOf(Math.sin(P2)) - qOf(Math.sin(P1))), C = mOf(P1) ** 2 + N * qOf(Math.sin(P1)), RHO0 = (SEMI * Math.sqrt(C - N * qOf(Math.sin(P0)))) / N;
/** A point of BC Albers (metres) as [lon, lat]. */
export function fromAlbers(x, y) {
  const dx = x - 1_000_000, dy = RHO0 - y, q = (C - ((Math.hypot(dx, dy) * N) / SEMI) ** 2) / N;
  let lat = Math.asin(q / 2);
  for (let k = 0; k < 6; k++) { const s = Math.sin(lat), w = 1 - E2 * s * s; lat += ((w * w) / (2 * Math.cos(lat))) * (q / (1 - E2) - s / w + Math.log((1 - ECC * s) / (1 + ECC * s)) / (2 * ECC)); }
  return [-126 + Math.atan2(dx, dy) / N / RAD, lat / RAD];
}

/** Whether a place is inside a shape of rings: an outline, then its islands. */
export function inside(shape, p) {
  let odd = false;
  for (const ring of shape) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}
const boxOf = (points) => points.reduce((b, p) => [Math.min(b[0], p.x), Math.min(b[1], p.y), Math.max(b[2], p.x), Math.max(b[3], p.y)], [Infinity, Infinity, -Infinity, -Infinity]);

/** The parts of a line outside every shape, cut where it crosses a shore; crumbs shorter than `least` left by a cut are dropped. */
export function outside(points, shapes, least = 10) {
  const mine = boxOf(points), near = shapes.map((shape) => ({ shape, box: boxOf(shape[0]) })).filter(({ box }) => box[0] <= mine[2] && box[2] >= mine[0] && box[1] <= mine[3] && box[3] >= mine[1]);
  if (!near.length) return [points];
  const out = [];
  let part = null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b.x - a.x, dy = b.y - a.y, seg = boxOf([a, b]), cuts = [0, 1];
    const here = near.filter(({ box }) => box[0] <= seg[2] && box[2] >= seg[0] && box[1] <= seg[3] && box[3] >= seg[1]);
    for (const { shape } of here) for (const ring of shape) for (let k = 0; k < ring.length; k++) {
      const c = ring[k], d = ring[(k + 1) % ring.length], ex = d.x - c.x, ey = d.y - c.y, by = dx * ey - dy * ex;
      if (!by) continue;
      const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / by, u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / by;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    }
    cuts.sort((p, q) => p - q);
    for (let k = 1; k < cuts.length; k++) {
      if (cuts[k] - cuts[k - 1] < 1e-9) continue;
      const at = (t) => ({ x: a.x + t * dx, y: a.y + t * dy }), mid = at((cuts[k] + cuts[k - 1]) / 2);
      if (here.some(({ shape }) => inside(shape, mid))) { part = null; continue; }
      if (!part) out.push(part = [at(cuts[k - 1])]);
      part.push(at(cuts[k]));
    }
  }
  return out.filter((p) => p.length > 1 && (out.length === 1 || lengthOf(p) >= least));
}
const lengthOf = (p) => p.reduce((s, b, i) => (i ? s + Math.hypot(b.x - p[i - 1].x, b.y - p[i - 1].y) : 0), 0);

/** Water the map does not name as a lake or a river: a lake where it is wide for the length of river inside it (over a quarter as wide as long). */
export function isLake(shape, lines) {
  const area = shape.reduce((s, r, i) => s + (i ? -1 : 1) * Math.abs(r.reduce((t, a, k) => t + a.x * r[(k + 1) % r.length].y - r[(k + 1) % r.length].x * a.y, 0) / 2), 0);
  const all = lines.reduce((s, l) => s + lengthOf(l), 0), out = lines.reduce((s, l) => s + outside(l, [shape], 0).reduce((t, p) => t + lengthOf(p), 0), 0), within = all - out;
  return within > 0 && area / within ** 2 > 0.25;
}

/**
 * Gives each line ({ name, points }) the land it drains, `area`, from GEOGLOWS's
 * pieces of river [id, into, area, lat, lon]. Each piece speaks for the line
 * nearest to it. A line takes the largest it is told, unless that is far more
 * than its own river's usual: a larger river's piece beside its mouth. One told
 * nothing takes its river's nearest, or the smallest it touches, and is marked
 * `guess`. Gives back the
 * lines of the same river round a line, by number.
 */
export function landOf(lines, reaches, most = 1.5) {
  const SIZE = 0.03, cells = new Map(), key = (i, j) => i * 100_000 + j;
  lines.forEach((l, n) => {
    for (let i = 1; i < l.points.length; i++) {
      const a = l.points[i - 1], b = l.points[i], parts = Math.max(1, Math.ceil(km(a, b) / 0.3));
      for (let k = 0; k < parts; k++) { const lat = a.lat + ((b.lat - a.lat) * k) / parts, lon = a.lon + ((b.lon - a.lon) * k) / parts, c = key(Math.floor(lat / SIZE), Math.floor((lon + 180) / SIZE)); if (!cells.has(c)) cells.set(c, []); cells.get(c).push(lat, lon, n); }
    }
  });
  const told = lines.map(() => []);
  for (const [, , area, lat, lon] of reaches) {
    const i = Math.floor(lat / SIZE), j = Math.floor((lon + 180) / SIZE), wide = Math.cos(lat * RAD);
    let best = most / 111.2, line = -1;
    for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) { const c = cells.get(key(i + p, j + q)); if (c) for (let k = 0; k < c.length; k += 3) { const far = Math.hypot(c[k] - lat, (c[k + 1] - lon) * wide); if (far < best) { best = far; line = c[k + 2]; } } }
    if (line >= 0) told[line].push(area);
  }
  // Lines of one name, close by, are one river.
  const same = new Map(), middle = (l) => l.points[l.points.length >> 1];
  lines.forEach((l, n) => { if (l.name && told[n].length) { const m = middle(l), c = `${l.name}|${Math.floor(m.lat / 0.3)}|${Math.floor(m.lon / 0.45)}`; if (!same.has(c)) same.set(c, []); same.get(c).push(n); } });
  told.forEach((v, n) => { if (!v.length) lines[n].guess = true; });
  const round = lines.map((l) => { if (!l.name) return []; const m = middle(l), i = Math.floor(m.lat / 0.3), j = Math.floor(m.lon / 0.45); return [-1, 0, 1].flatMap((p) => [-1, 0, 1].flatMap((q) => same.get(`${l.name}|${i + p}|${j + q}`) ?? [])); });
  const usual = (n) => { const v = (round[n].length ? round[n] : [n]).flatMap((k) => told[k]).sort((a, b) => a - b); return v.length ? quantile(v, 0.8) : NaN; };
  lines.forEach((l, n) => { const cap = usual(n) * 3, v = told[n].filter((a) => a <= cap); if (v.length) l.area = Math.max(...v); });
  lines.forEach((l, n) => { if (!l.area) { const m = middle(l), near = round[n].filter((k) => told[k].length && lines[k].area).sort((a, b) => km(middle(lines[a]), m) - km(middle(lines[b]), m))[0]; if (near !== undefined) l.area = lines[near].area; } });
  // A long stretch with nothing told: the same name further off, up to 150 km.
  const byName = new Map();
  for (const l of lines) if (l.name && l.area) { if (!byName.has(l.name)) byName.set(l.name, []); byName.get(l.name).push(l); }
  for (const [l, area] of lines.filter((x) => x.name && !x.area).flatMap((x) => {
    const m = middle(x), best = (byName.get(x.name) ?? []).map((o) => [km(middle(o), m), o.area]).sort((a, b) => a[0] - b[0])[0];
    return best && best[0] < 150 ? [[x, best[1]]] : [];
  })) l.area = area;
  const ends = new Map(), end = (p) => `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`, tips = (l) => [l.points[0], l.points.at(-1)];
  let left = lines.filter((l) => !l.area);
  for (const l of lines) if (l.area) for (const p of tips(l)) ends.set(end(p), Math.min(l.area, ends.get(end(p)) ?? Infinity));
  for (let pass = 0; pass < 10; pass++) {
    const got = left.map((l) => [l, Math.min(...tips(l).map((p) => ends.get(end(p)) ?? Infinity))]).filter(([, area]) => area < Infinity);
    if (!got.length) break;
    for (const [l, area] of got) { l.area = area; for (const p of tips(l)) ends.set(end(p), Math.min(area, ends.get(end(p)) ?? Infinity)); }
    left = left.filter((l) => !l.area);
  }
  return round;
}
