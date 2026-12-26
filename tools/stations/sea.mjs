// Stations on the water, for the station helper: NOAA's National Data Buoy
// Center (NDBC), which gathers its own buoys, Environment Canada's, those of
// other countries, and lighthouses, piers, reefs and harbours. Checked Dec 26,
// 2026: all 24 of Canada's reporting buoys were in it, with the same readings
// as Environment Canada's own files.
//
// Its text files are columns under two header lines, "MM" where nothing was
// measured; times are UTC, winds m/s, visibility nautical miles.
import { humidityFrom, MS_KMH, row, within } from './lib.mjs';

const NMI_KM = 1.852;
const HOUR_MIN = 60;

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** The stations NDBC lists, by id in capitals: name, owner, kind and height. */
export function parseSeaStations(xml) {
  const out = new Map();
  for (const [tag] of xml.matchAll(/<station\b[^>]*>/g)) {
    const at = (name) => unescape(new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? '').trim();
    out.set(at('id').toUpperCase(), { name: at('name'), by: at('owner'), type: at('type'), elev: within(at('elev'), -10, 6000) });
  }
  return out;
}

/** Each line as { column: value }, by the names in the first header line; null for a missing value. */
function table(text) {
  const [head, ...lines] = text.split('\n').filter((l) => l.trim());
  // "#YY" and "YYYY" are both the year; "MM" is the month in the header, a gap below it.
  const names = (head ?? '').replace('#', '').trim().split(/\s+/).map((n) => (n === 'YY' ? 'YYYY' : n));
  return lines.filter((l) => !l.startsWith('#')).map((l) => {
    const cells = l.trim().split(/\s+/);
    return Object.fromEntries(names.map((n, i) => [n, cells[i] === 'MM' || cells[i] === undefined ? null : cells[i]]));
  });
}

function reading(r) {
  const n = (v, by = 1) => (v === null || v === undefined ? null : Number(v) * by);
  const air = n(r.ATMP);
  return row(Date.UTC(+r.YYYY, +r.MM - 1, +r.DD, +r.hh, +r.mm), {
    air, wind: n(r.WSPD, MS_KMH), dir: n(r.WDIR), gust: n(r.GST, MS_KMH), precip: null, snow: null,
    humidity: humidityFrom(air, n(r.DEWP)), visibility: n(r.VIS, NMI_KM), waves: n(r.WVHT), period: n(r.DPD), water: n(r.WTMP),
  });
}

/** "Halibut Bank" is a buoy, and says so; one without a name goes by its number. */
function seaName(id, s, afloat) {
  if (!s.name) return afloat ? `Buoy ${id}` : id;
  // US harbour gauges put their number first: "9449880 - Friday Harbor, WA".
  const name = s.name.replace(/^\d{7} - /, '');
  return s.type === 'buoy' && !/\bbuoy\b/i.test(name) ? `${name} buoy` : name;
}

/** Every station's newest reading: buoys and platforms as 'buoys', what stands on the shore as 'coast'. */
export function parseNewest(text, stations) {
  return table(text).flatMap((r) => {
    const id = String(r.STN ?? '').toUpperCase(), s = stations.get(id);
    const lat = within(r.LAT, -90, 90), lon = within(r.LON, -180, 180);
    const values = reading(r);
    if (!s || lat === null || lon === null || !values) return [];
    const afloat = s.type === 'buoy' || s.type === 'oilrig';
    return [{
      station: { id, src: afloat ? 'buoys' : 'coast', name: seaName(id, s, afloat), by: s.by, lat, lon, elev: afloat ? null : s.elev },
      rows: [values],
    }];
  });
}

/** Those whose past days were never asked for, Canada's side of the world first. */
export function unasked(entries) {
  const near = ({ station: s }) => Number(s.lat > 40 && s.lon > -180 && s.lon < -45);
  return entries.filter((e) => !e.station.asked).sort((a, b) => near(b) - near(a));
}

/**
 * A station's past hours, one row an hour. Many report every 10 minutes but
 * their waves only once or twice an hour, on lines of their own, so an hour's
 * row holds the newest of each value in it, at the time of its newest line.
 */
export function parsePast(text, now, keepH) {
  const from = now / 60_000 - keepH * HOUR_MIN;
  const byHour = new Map();
  for (const r of table(text).map(reading).filter((v) => v !== null && v[0] >= from).sort((a, b) => a[0] - b[0])) {
    const hour = Math.floor(r[0] / HOUR_MIN), had = byHour.get(hour) ?? [];
    byHour.set(hour, Array.from({ length: Math.max(r.length, had.length) }, (_, i) => r[i] ?? had[i] ?? null));
  }
  return [...byHour.values()];
}
