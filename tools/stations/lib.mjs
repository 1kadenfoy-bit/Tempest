// The station helper's reading and sorting, without network or files: turns
// each network's answers into one row format, joins them with what was
// published before, and files stations into 5° cells
// (tools/stations/relay.mjs runs it; adapters/station-relay/relay.ts reads it).
//
// A row is [minutes since 1970, air °C, wind km/h, wind from °, gust km/h,
// precipitation in the past hour mm, snow depth cm, relative humidity %,
// visibility km, wave height m, wave period s, water °C]; what a station did not measure is null, never zero. Rows
// from before Dec 22, 2026 end at the snow depth, and rows without a reading
// from the water end at the visibility.

export const CELL_DEG = 5;
/** Rows older than this are dropped, and a station with none left goes. */
export const KEEP_H = 50;

export const MS_KMH = 3.6;
export const KT_KMH = 1.852;

export const round = (v, d = 1) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d + 0); // + 0: −0 is 0
/** A number within what the instrument could read, else null (a broken Alberta thermometer reported −137.5 °C on Dec 21, 2026). */
export const within = (v, lo, hi) => {
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};

/** Relative humidity from the air temperature and the dew point, for reports that carry only those (Magnus formula). */
export function humidityFrom(air, dew) {
  if (air === null || dew === null || dew > air + 0.5) return null;
  const e = (t) => Math.exp((17.625 * t) / (243.04 + t));
  return Math.min(100, (100 * e(dew)) / e(air));
}

/** An airport's visibility in km: statute miles, "10+" and "6+" (10 km or more) being the most it reports. */
export function visibilityKm(miles) {
  if (miles === '6+') return 10;
  const n = within(String(miles ?? '').replace('+', ''), 0, 100);
  return n === null ? null : n * 1.609344;
}

/** One row, checked; null when nothing in it was measured. */
export function row(time, { air, wind, dir, gust, precip, snow, humidity, visibility, waves, period, water }) {
  const min = Math.round(new Date(time).getTime() / 60_000);
  if (!Number.isFinite(min)) return null;
  const r = [
    min, round(within(air, -70, 60)), round(within(wind, 0, 400)), round(within(dir, 0, 360), 0),
    round(within(gust, 0, 450)), round(within(precip, 0, 200)), round(within(snow, 0, 1500), 0),
    round(within(humidity, 0, 100), 0), round(within(visibility, 0, 200)),
  ];
  const sea = [round(within(waves, 0, 30)), round(within(period, 0, 40), 0), round(within(water, -5, 45))];
  if (sea.some((v) => v !== null)) r.push(...sea);
  return r.slice(1).some((v) => v !== null) ? r : null;
}

export const cellKey = (lat, lon) => `${Math.floor(lon / CELL_DEG) * CELL_DEG}_${Math.floor(lat / CELL_DEG) * CELL_DEG}`;

// ---- ECCC Datamart (SWOB-ML files) -------------------------------------------

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** The names and values of a SWOB file. "MSNG" is a missing value. */
export function swobFields(xml) {
  const out = new Map();
  for (const [tag] of xml.matchAll(/<element\b[^>]*>/g)) {
    const name = /\bname="([^"]*)"/.exec(tag)?.[1];
    const value = /\bvalue="([^"]*)"/.exec(tag)?.[1];
    if (name && value !== undefined && value !== 'MSNG' && !out.has(name)) out.set(name, unescape(value));
  }
  return out;
}

/** One partner report: its station and its row. Null without a place or an id. */
export function parseSwob(xml, src) {
  const f = swobFields(xml);
  // The first of these that holds a value in range.
  const num = (lo, hi, ...names) => {
    for (const n of names) { const v = within(f.get(n), lo, hi); if (v !== null) return v; }
    return null;
  };
  const id = f.get('msc_id') || f.get('stn_id');
  const lat = within(f.get('lat'), -90, 90), lon = within(f.get('long'), -180, 180);
  if (!id || lat === null || lon === null) return null;
  return {
    station: {
      id, src, name: f.get('stn_nam') || id, by: f.get('data_pvdr') || '', lat, lon,
      elev: round(within(f.get('stn_elev'), -10, 6000), 0),
      // The provider's notice, word for word, in English (the French follows the bar).
      notice: (f.get('data_attrib_not') ?? '').split(/\s\|\s/)[0].trim(),
    },
    row: row(f.get('date_tm') ?? '', {
      air: num(-70, 60, 'air_temp', 'avg_air_temp_pst2mts', 'avg_air_temp_pst1hr'),
      wind: num(0, 400, 'avg_wnd_spd_10m_pst10mts', 'avg_wnd_spd_pst10mts', 'avg_wnd_spd_10m_pst15mts', 'avg_wnd_spd_10m_pst2mts', 'avg_wnd_spd_pst2mts', 'avg_wnd_spd_10m_pst1hr'),
      dir: num(0, 360, 'avg_wnd_dir_10m_pst10mts', 'avg_wnd_dir_pst10mts', 'avg_wnd_dir_10m_pst15mts', 'avg_wnd_dir_10m_pst2mts', 'avg_wnd_dir_pst2mts', 'avg_wnd_dir_10m_pst1hr', 'avg_wnd_dir_pst1hr'),
      gust: num(0, 450, 'max_wnd_spd_10m_pst1hr', 'max_wnd_spd_pst1hr', 'max_wnd_spd_10m_pst10mts'),
      precip: num(0, 200, 'pcpn_amt_pst1hr', 'rnfl_amt_pst1hr'),
      snow: num(0, 1500, 'snw_dpth', 'avg_snw_dpth_pst5mts'),
      humidity: num(0, 100, 'rel_hum', 'avg_rel_hum_pst2mts', 'avg_rel_hum_pst1hr') ?? humidityFrom(num(-70, 60, 'air_temp'), num(-80, 40, 'dwpt_temp')),
      visibility: num(0, 200, 'vis', 'avg_vis_pst10mts'),
    }),
  };
}

/** The links of an Apache folder listing: files, and folders without their slash. */
export function listing(html) {
  return [...html.matchAll(/href="([^"?/][^"/]*)\/?"/g)].map((m) => decodeURIComponent(m[1]));
}

/** The report's time from its file name ("2026-12-21-2100-bc-hydro-aki-AUTO-swob.xml", the lighthouses' "20261222T2030Z_DND-CCG_SWOB_1060080.xml"), in minutes since 1970; null for other files. */
export function fileMinute(name) {
  const m = /^(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)-.*\.xml$/.exec(name) ?? /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)Z_.*\.xml$/.exec(name);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60_000 : null;
}

/**
 * One file an hour, the one nearest the hour, for the hours after the newest
 * reading held, newest `max`. Most networks report on the hour; road stations
 * every 5 to 20 minutes, Ontario's never on the hour itself.
 */
export function wantedFiles(names, sinceMinute, max) {
  const hour = (min) => Math.round(min / 60);
  const off = (min) => Math.abs(min - hour(min) * 60);
  const byHour = new Map();
  for (const name of names) {
    const min = fileMinute(name);
    if (min === null || hour(min) <= hour(sinceMinute)) continue;
    const had = byHour.get(hour(min));
    if (!had || off(min) < off(had.min)) byHour.set(hour(min), { name, min });
  }
  return [...byHour.values()].sort((a, b) => a.min - b.min).slice(-max).map((f) => f.name);
}

// ---- SLF (Switzerland, IMIS stations) ----------------------------------------

/** The day's half-hourly means: the ones on the hour are kept, m/s to km/h. */
export function parseSlf(stations, measurements, src) {
  const byId = new Map(stations.map((s) => [s.code, {
    station: { id: s.code, src, name: s.label, by: 'SLF', lat: s.lat, lon: s.lon, elev: round(within(s.elevation, -10, 6000), 0) }, rows: [],
  }]));
  for (const m of measurements) {
    const e = byId.get(m.station_code);
    if (!e || !/T\d\d:00/.test(m.measure_date ?? '')) continue;
    const kmh = (v) => (typeof v === 'number' ? v * MS_KMH : null);
    const r = row(m.measure_date, { air: m.TA_30MIN_MEAN, wind: kmh(m.VW_30MIN_MEAN), dir: m.DW_30MIN_MEAN, gust: kmh(m.VW_30MIN_MAX), snow: m.HS, humidity: m.RH_30MIN_MEAN });
    if (r) e.rows.push(r);
  }
  return [...byId.values()].filter((e) => e.rows.length);
}

// ---- Quebec's climate network (RSCQ) -------------------------------------------

/**
 * The past 24 hours of every station, one line per station and hour. Times
 * are Quebec's own clock with no zone named: Eastern standard time (the file
 * made at 16:20 UTC on Dec 22, 2026 ends at 11:00). Should they ever run ahead
 * of the present, the file is on summer time.
 */
export function parseRscq(csv, src, now) {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const cols = csvLine(lines[0] ?? '');
  const at = (line, c) => line[cols.indexOf(c)];
  for (const c of ['NO_STATION', 'NOM_STATION', 'DATE_RECUEILLIE', 'TINS', 'PREC', 'HUMIDITE', 'VVIT', 'VVIT_MAX', 'VDIR', 'NESOL', 'LONGITUDE', 'LATITUDE', 'ALTITUDE']) {
    if (!cols.includes(c)) throw new Error(`Quebec stations: no column ${c}`);
  }
  const table = lines.slice(1).map(csvLine);
  const newestTime = table.reduce((m, l) => (at(l, 'DATE_RECUEILLIE') > m ? at(l, 'DATE_RECUEILLIE') : m), '');
  const zone = Date.parse(`${newestTime}-05:00`) > now + 5 * 60_000 ? '-04:00' : '-05:00';
  const byId = new Map();
  for (const l of table) {
    const id = at(l, 'NO_STATION'), lat = within(at(l, 'LATITUDE'), -90, 90), lon = within(at(l, 'LONGITUDE'), -180, 180);
    const r = row(`${at(l, 'DATE_RECUEILLIE')}${zone}`, {
      air: at(l, 'TINS'), wind: at(l, 'VVIT'), dir: at(l, 'VDIR'), gust: at(l, 'VVIT_MAX'), precip: at(l, 'PREC'), snow: at(l, 'NESOL'), humidity: at(l, 'HUMIDITE'),
    });
    if (!id || lat === null || lon === null || !r) continue;
    if (!byId.has(id)) byId.set(id, { station: { id, src, name: at(l, 'NOM_STATION') || id, by: 'RSCQ', lat: round(lat, 5), lon: round(lon, 5), elev: round(within(at(l, 'ALTITUDE'), -10, 2000), 0) }, rows: [] });
    byId.get(id).rows.push(r);
  }
  return [...byId.values()];
}

// ---- Airports (aviationweather.gov) ------------------------------------------

/** One CSV line into its fields; quoted fields may hold commas. */
export function csvLine(line) {
  const out = [];
  for (const m of line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)) out.push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]);
  return out;
}

/** Airports the app already reads at their source: Canada's (ECCC) and the US's (National Weather Service). */
export const readElsewhere = (icao) => /^(C[A-Z]|K|PA|PF|PO|PP|PH)/.test(icao);

/** US airports: the app asks the National Weather Service for one's past when it is opened, so only its newest reading is copied. */
export const usAirport = (icao) => /^(K|PA|PF|PO|PP|PH|TJ|TI)/.test(icao);

/** The newest report of every airport in the world that `wanted` says yes to. */
export function parseMetars(csv, names, src, wanted = (icao) => !readElsewhere(icao)) {
  const lines = csv.split(/\r?\n/);
  const head = lines.findIndex((l) => l.startsWith('raw_text,'));
  if (head < 0) throw new Error('airport reports: no header line');
  const cols = csvLine(lines[head]);
  const at = Object.fromEntries(['station_id', 'observation_time', 'latitude', 'longitude', 'temp_c', 'dewpoint_c', 'visibility_statute_mi', 'wind_dir_degrees', 'wind_speed_kt', 'wind_gust_kt', 'elevation_m'].map((c) => {
    const i = cols.indexOf(c);
    if (i < 0) throw new Error(`airport reports: no column ${c}`);
    return [c, i];
  }));
  const kmh = (v) => (v === '' || v === undefined ? null : Number(v) * KT_KMH);
  const out = new Map();
  for (const line of lines.slice(head + 1)) {
    const v = csvLine(line);
    const id = v[at.station_id];
    const lat = within(v[at.latitude], -90, 90), lon = within(v[at.longitude], -180, 180);
    if (!id || lat === null || lon === null || !wanted(id)) continue;
    // A variable wind ("VRB") has no direction; the file gives it as 0, as it does calm.
    const dir = Number(v[at.wind_dir_degrees]);
    const r = row(v[at.observation_time], { air: v[at.temp_c], wind: kmh(v[at.wind_speed_kt]), dir: dir > 0 ? dir : null, gust: kmh(v[at.wind_gust_kt]),
      humidity: humidityFrom(within(v[at.temp_c], -70, 60), within(v[at.dewpoint_c], -80, 40)), visibility: visibilityKm(v[at.visibility_statute_mi]) });
    if (!r) continue;
    const had = out.get(id);
    if (had && had.rows[0][0] >= r[0]) continue;
    out.set(id, { station: { id, src, name: names.get(id) || id, by: id, lat, lon, elev: round(within(v[at.elevation_m], -450, 6000), 0) }, rows: [r] });
  }
  return [...out.values()];
}

// ---- The US station list -----------------------------------------------------

/**
 * Networks left out of the US list: neighbours' own stations (APRSWXNET: some
 * give wrong heights, such as 2,004 m in Spokane Valley), river gauges (HADS),
 * tide gauges, and entries without a network (none of the eight asked on
 * Dec 21, 2026 had a reading).
 */
const US_LEFT_OUT = new Set(['', 'APRSWXNET', 'HADS', 'MAP', 'NOS-NWLON', 'NOS-PORTS']);

/** National Weather Service stations as [id, name, lat, lon, elevation m, network]. */
export function parseNws(features) {
  const out = [];
  for (const f of features) {
    const p = f.properties ?? {};
    const [lon, lat] = f.geometry?.coordinates ?? [];
    if (!p.stationIdentifier || typeof lat !== 'number' || typeof lon !== 'number' || US_LEFT_OUT.has(p.provider ?? '')) continue;
    out.push([p.stationIdentifier, p.name || p.stationIdentifier, round(lat, 4), round(lon, 4), round(within(p.elevation?.value, -100, 6500), 0), p.provider]);
  }
  return out;
}

/** SNOTEL stations as [triplet, name, lat, lon, elevation m, hours from UTC]. */
export function parseSnotel(stations) {
  return stations.filter((s) => typeof s.latitude === 'number' && typeof s.longitude === 'number')
    .map((s) => [s.stationTriplet, s.name, round(s.latitude, 4), round(s.longitude, 4), round(s.elevation * 0.3048, 0), s.dataTimeZone]);
}

/** The US lists filed by cell. */
export function usCells(nws, snotel) {
  const cells = new Map();
  const add = (kind, s) => {
    const k = cellKey(s[2], s[3]);
    if (!cells.has(k)) cells.set(k, { nws: [], snotel: [] });
    cells.get(k)[kind].push(s);
  };
  for (const s of nws) add('nws', s);
  for (const s of snotel) add('snotel', s);
  return cells;
}

// ---- NOAA's MADIS mesonet file -----------------------------------------------

/** People's own stations (the Citizen Weather Observer Program), as MADIS names them. */
export const HOME = 'APRSWXNET';
/**
 * Providers MADIS does not let others pass on ("Restriction" 2 or 4 in its
 * provider list, read Dec 22, 2026). The public files should not hold them;
 * this makes sure.
 */
const MADIS_CLOSED = new Set(['AWS', 'CAIC', 'CO_E-470', 'GPSMET', 'KYMN', 'NDAWN', 'NE-MESO', 'NYDOT']);
/** Networks within MesoWest the app reads at their source, with more in them (snow depth, longer history). */
const MADIS_ELSEWHERE = new Set(['SNOTEL', 'EC-BC-ENV', 'EC-BC-FLNR', 'EC-BC-TRAN', 'BCHYDRO']);
/** North America, with Hawaii and the Caribbean's north. */
const inNorthAmerica = (lat, lon) => lat > 14 && lat < 84 && lon > -180 && lon < -50;

/** "EW5015 Saint Charles              MO US" → its name without the owner's call sign; "Spot Road   AZ US DRI" → its name and network. */
export function madisName(name, home) {
  const m = /^(.*?)(?:\s{2,}|\s(?=[A-Z]{2} US))(?:[A-Z]{2} )?\s*(?:US|CA|MX|TG)?(?:\s+(\S+))?$/.exec(name);
  const place = (m ? m[1] : name).replace(/\s+/g, ' ').trim();
  return { name: home ? place.replace(/^[A-Z0-9]*\d[A-Z0-9]*(-\d+)?\s+(?=\S)/, '') : place, network: m?.[2] ?? '' };
}

/**
 * Each North American station's newest reading in an hourly file. A value that
 * failed MADIS's checks (X, B) is left out; from a home station, one its
 * checks questioned (Q: unlike its own past or its neighbours) too. K to °C,
 * m/s to km/h. Precipitation only from home stations: theirs is the past hour's
 * amount spread over the hour (checked against raw reports, Dec 22, 2026); from
 * other networks the same column held 101 mm in an hour, a running total.
 */
export function parseMadis(table) {
  const text = Object.fromEntries(['dataProvider', 'stationId', 'stationName', 'temperatureDD', 'windSpeedDD', 'windDirDD', 'windGustDD', 'relHumidityDD', 'dewpointDD', 'precipAccumDD'].map((c) => [c, table.text(c)]));
  const number = Object.fromEntries(['latitude', 'longitude', 'elevation', 'observationTime', 'temperature', 'dewpoint', 'relHumidity', 'windSpeed', 'windGust', 'windDir', 'precipRate'].map((c) => [c, table.number(c)]));
  const out = new Map();
  for (let i = 0; i < table.rows; i++) {
    const lat = within(number.latitude(i), -90, 90), lon = within(number.longitude(i), -180, 180);
    if (lat === null || lon === null || !inNorthAmerica(lat, lon)) continue;
    const by = text.dataProvider(i), id = text.stationId(i), home = by === HOME;
    if (!id || MADIS_CLOSED.has(by)) continue;
    const had = out.get(id), time = number.observationTime(i);
    if (!(time > 0) || (had && had.row[0] * 60 > time)) continue;
    const { name, network } = madisName(text.stationName(i), home);
    if (MADIS_ELSEWHERE.has(network)) continue;
    const bad = home ? /[XBQ]/ : /[XB]/;
    const get = (value, check, lo, hi) => (bad.test(text[check](i)) ? null : within(number[value](i), lo, hi));
    const scale = (v, k, add = 0) => (v === null ? null : v * k + add);
    const air = scale(get('temperature', 'temperatureDD', 200, 335), 1, -273.15);
    const r = row(time * 1000, {
      air, wind: scale(get('windSpeed', 'windSpeedDD', 0, 110), MS_KMH), dir: get('windDir', 'windDirDD', 0, 360), gust: scale(get('windGust', 'windGustDD', 0, 125), MS_KMH),
      precip: !home ? null : scale(get('precipRate', 'precipAccumDD', 0, 1e-4), 3.6e6),
      humidity: get('relHumidity', 'relHumidityDD', 0, 100) ?? humidityFrom(air, scale(get('dewpoint', 'dewpointDD', 190, 315), 1, -273.15)),
    });
    if (r) out.set(id, { station: { id, name: name || id, by: network && by === 'MesoWest' ? network : by, lat: round(lat, 4), lon: round(lon, 4), elev: round(within(number.elevation(i), -100, 6500), 0) }, row: r });
  }
  return [...out.values()];
}

/** How long a newest reading stays when a run brings no newer one. */
const LATEST_KEEP_H = 24;

/**
 * Newest readings filed by cell, each [id, name, lat, lon, elevation m, network, ...row]:
 * `held` from the last run's files, then the fresh ones.
 */
export function latestCells(held, fresh, now) {
  const byId = new Map();
  for (const s of [...held, ...fresh.map(({ station: s, row: r }) => [s.id, s.name, s.lat, s.lon, s.elev, s.by, ...r])]) {
    const had = byId.get(s[0]);
    if (s[6] < now / 60_000 - LATEST_KEEP_H * 60 || s[6] > now / 60_000 + 60 || (had && had[6] > s[6])) continue;
    byId.set(s[0], s);
  }
  const cells = new Map();
  for (const s of byId.values()) {
    const k = cellKey(s[2], s[3]);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(s);
  }
  return cells;
}

// ---- Joining and filing ------------------------------------------------------

/** Adds new readings to the held ones: one row per time, oldest first, the last KEEP_H hours; stations with none go. */
export function join(held, fresh, now) {
  const from = now / 60_000 - KEEP_H * 60;
  const byKey = new Map();
  for (const { station, rows } of [...held, ...fresh]) {
    const key = `${station.src}:${station.id}`;
    const e = byKey.get(key) ?? { station, rows: new Map() };
    e.station = station;
    // A reading dated over an hour ahead is a clock fault.
    for (const r of rows) if (r[0] >= from && r[0] <= now / 60_000 + 60) e.rows.set(r[0], r);
    byKey.set(key, e);
  }
  return [...byKey.values()].filter((e) => e.rows.size)
    .map((e) => ({ station: e.station, rows: [...e.rows.values()].sort((a, b) => a[0] - b[0]) }));
}

/** Stations filed into cells, each cell with the notices its stations carry. */
export function toCells(entries) {
  const cells = new Map();
  for (const { station: { notice, ...s }, rows } of entries) {
    const k = cellKey(s.lat, s.lon);
    if (!cells.has(k)) cells.set(k, { notices: [], stations: [] });
    const c = cells.get(k);
    let n = -1;
    if (notice) { n = c.notices.indexOf(notice); if (n < 0) n = c.notices.push(notice) - 1; }
    c.stations.push({ ...s, ...(n >= 0 ? { n } : {}), rows });
  }
  return cells;
}

/** A cell file back into entries, to join the next run's readings to. */
export function fromCell(cell) {
  return cell.stations.map(({ rows, n, ...station }) => ({ station: n === undefined ? station : { ...station, notice: cell.notices[n] }, rows }));
}
