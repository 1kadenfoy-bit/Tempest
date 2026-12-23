// The station helper's reading of the networks outside North America's own
// feeds, and Hydro-Québec's (Kaden, Dec 22, 2026: "all of Canada's ... weather
// stations", "Kyrgyzstan, Japan, and alps stations"). Each turns one network's
// answer into the entries lib.mjs joins and files: { station, rows }. No
// network and no files here (tools/stations/relay.mjs runs it).
import { KT_KMH, MS_KMH, csvLine, humidityFrom, round, row, within } from './lib.mjs';

const elevation = (v) => round(within(v, -450, 9000), 0);
const kmh = (v) => (v === null || v === undefined || v === '' ? null : Number(v) * MS_KMH);

/** Entries by id, a station's rows together. */
function gather() {
  const byId = new Map();
  return {
    add(station, r) {
      if (!r || !station.id || within(station.lat, -90, 90) === null || within(station.lon, -180, 180) === null) return;
      if (!byId.has(station.id)) byId.set(station.id, { station, rows: [] });
      byId.get(station.id).rows.push(r);
    },
    list: () => [...byId.values()],
  };
}

// ---- Japan (JMA, AMeDAS) -------------------------------------------------------

/** "20261223070000": Japan's clock, as the map files are named. */
export const jmaStamp = (ms) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 19).replace(/[-T:]/g, '');

/**
 * One moment of every AMeDAS station. Each value comes with a quality mark: 0
 * normal, 1 slightly doubtful; anything above is left out. Wind direction is
 * one of 16 points, 0 calm.
 */
export function parseJma(table, map, time, src) {
  const out = gather();
  for (const [id, v] of Object.entries(map)) {
    const s = table[id];
    if (!s) continue;
    const get = (k) => (Array.isArray(v[k]) && v[k][1] !== null && v[k][1] <= 1 ? v[k][0] : null);
    const point = get('windDirection'), metres = get('visibility');
    out.add({
      id, src, name: s.enName, by: 'JMA', lat: round(s.lat[0] + s.lat[1] / 60, 4), lon: round(s.lon[0] + s.lon[1] / 60, 4), elev: elevation(s.alt),
    }, row(time, {
      air: get('temp'), wind: kmh(get('wind')), dir: point > 0 ? point * 22.5 : null, precip: get('precipitation1h'), snow: get('snow'),
      humidity: get('humidity'), visibility: metres === null ? null : metres / 1000,
    }));
  }
  return out.list();
}

// ---- Switzerland (MeteoSwiss, SwissMetNet) ---------------------------------------

/** The network's station list (semicolons, one line a station) as [{ id, name, lat, lon, elev }]. */
export function parseSwissStations(csv) {
  const [head, ...lines] = csv.split(/\r?\n/).filter(Boolean).map((l) => l.split(';'));
  const at = (l, c) => l[head.indexOf(c)];
  for (const c of ['station_abbr', 'station_name', 'station_height_masl', 'station_coordinates_wgs84_lat', 'station_coordinates_wgs84_lon']) {
    if (!head.includes(c)) throw new Error(`Swiss stations: no column ${c}`);
  }
  return lines.map((l) => ({
    id: at(l, 'station_abbr'), name: at(l, 'station_name'), lat: Number(at(l, 'station_coordinates_wgs84_lat')), lon: Number(at(l, 'station_coordinates_wgs84_lon')),
    elev: elevation(at(l, 'station_height_masl')),
  }));
}

/** One station's hours since yesterday, in UTC: means over the hour before each time, the hour's strongest gust and its precipitation. */
export function parseSwissHours(csv, { id, name, lat, lon, elev }, src) {
  const [head, ...lines] = csv.split(/\r?\n/).filter(Boolean).map((l) => l.split(';'));
  const out = gather();
  for (const l of lines) {
    const get = (c) => l[head.indexOf(c)] ?? null;
    const t = /^(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d)$/.exec(get('reference_timestamp') ?? '');
    if (!t) continue;
    out.add({ id, src, name, by: 'MeteoSwiss', lat, lon, elev }, row(`${t[3]}-${t[2]}-${t[1]}T${t[4]}:${t[5]}Z`, {
      air: get('tre200h0'), wind: get('fu3010h0'), dir: get('dkl010h0'), gust: get('fu3010h1'), precip: get('rre150h0'), snow: get('htoauths'), humidity: get('ure200h0'),
    }));
  }
  return out.list();
}

// ---- Tyrol (avalanche.report) -----------------------------------------------------

/** The Land Tirol's own stations: the file also passes on other operators', whose terms are their own. */
const TYROL = /^(LWD Tirol|HD Tirol)/;

/** Every station's newest reading. Wind is in km/h already (its values are whole hundredths of a m/s, times 3.6). */
export function parseTyrol(geojson, src) {
  const out = gather();
  for (const f of geojson.features ?? []) {
    const p = f.properties ?? {}, [lon, lat, elev] = f.geometry?.coordinates ?? [];
    if (!TYROL.test(p.operator ?? '') || !p.date) continue;
    out.add({ id: String(f.id), src, name: p.name, by: p.operator.startsWith('HD') ? 'Hydrographic Service Tyrol' : 'Avalanche Warning Service Tyrol', lat, lon, elev: elevation(elev) },
      row(p.date, { air: p.LT, wind: p.WG, dir: p.WR, gust: p.WG_BOE, snow: p.HS, humidity: p.RH }));
  }
  return out.list();
}

// ---- Germany (DWD) -----------------------------------------------------------------

/**
 * The hourly reports in one of DWD's GeoJSON files. A station's hour comes in
 * two reports with different values, joined here. Each is a list in which a
 * height or a period counts for the values after it: temperature is taken from
 * 2 m rather than the ground's 5 cm, precipitation and gusts from the past hour.
 */
export function parseDwd(geojson, src) {
  const byKey = new Map();
  for (const f of geojson.features ?? []) {
    const p = f.properties ?? {}, [lon, lat, elev] = f.geometry?.coordinates ?? [];
    let height = null, minutes = null;
    const first = {}, got = {};
    const keep = (k, v) => { if (v !== null && got[k] === undefined) got[k] = v; };
    for (const k of Object.keys(p).filter((n) => n.startsWith('data_')).sort()) {
      const { shortname, value, unit } = p[k];
      if (first[shortname] === undefined) first[shortname] = value;
      const hour = minutes === -60;
      if (shortname === 'heightOfSensorAboveLocalGroundOrDeckOfMarinePlatform') height = value;
      else if (shortname === 'timePeriod') minutes = value === null ? null : unit === 'h' ? value * 60 : value;
      else if (shortname === 'airTemperature' && height >= 1) keep('air', value === null ? null : value - 273.15);
      else if (shortname === 'relativeHumidity') keep('humidity', value);
      else if (shortname === 'windSpeed') keep('wind', kmh(value));
      else if (shortname === 'windDirection') keep('dir', value);
      else if (shortname === 'maximumWindGustSpeed' && hour) keep('gust', kmh(value));
      else if (shortname === 'totalPrecipitationOrTotalWaterEquivalent' && hour) keep('precip', value);
      else if (shortname === 'totalSnowDepth') keep('snow', value === null ? null : value * 100);
      else if (shortname === 'horizontalVisibility') keep('visibility', value === null ? null : value / 1000);
    }
    const id = String(first.wigosLocalIdentifierCharacter ?? '').trim();
    if (!id || first.minute !== 0) continue;
    const time = Date.UTC(first.year, first.month - 1, first.day, first.hour);
    const key = `${id} ${time}`;
    const had = byKey.get(key);
    byKey.set(key, {
      time, station: { id, src, name: String(first.stationOrSiteName ?? '').trim() || had?.station.name || id, by: 'DWD', lat: round(lat, 4), lon: round(lon, 4), elev: elevation(elev) },
      got: { ...got, ...had?.got },
    });
  }
  const out = gather();
  for (const { time, station, got } of byKey.values()) out.add(station, row(time, got));
  return out.list();
}

// ---- Slovenia (ARSO) -----------------------------------------------------------------

/** Every automatic station's newest reading, from one XML file. */
export function parseSlovenia(xml, src) {
  const out = gather();
  for (const [, m] of xml.matchAll(/<metData>([\s\S]*?)<\/metData>/g)) {
    const get = (tag) => new RegExp(`<${tag}>([^<]+)</${tag}>`).exec(m)?.[1] ?? null;
    const t = /^(\d\d?)\.(\d\d?)\.(\d{4}) (\d\d?):(\d\d) UTC$/.exec(get('tsValid_issued_UTC') ?? '');
    if (!t) continue;
    out.add({ id: get('domain_meteosiId'), src, name: get('domain_longTitle'), by: 'ARSO', lat: Number(get('domain_lat') ?? NaN), lon: Number(get('domain_lon') ?? NaN), elev: elevation(get('domain_altitude')) },
      row(Date.UTC(+t[3], +t[2] - 1, +t[1], +t[4], +t[5]), {
        air: get('t'), wind: get('ff_val_kmh'), dir: get('dd_val'), gust: get('ffmax_val_kmh'), precip: get('tp_1h_acc'), snow: get('snow'), humidity: get('rh'), visibility: get('vis_val'),
      }));
  }
  return out.list();
}

// ---- Italy (MeteoHub, the national agency's observations) ---------------------------------

/** Who runs each of MeteoHub's networks. MeteoNetwork is people's own stations. */
const ITALY = {
  agrmet: 'Arpae Emilia-Romagna', boa: 'Arpae Emilia-Romagna', claster: 'Arpae Emilia-Romagna', locali: 'Arpae Emilia-Romagna', marefe: 'Arpae Emilia-Romagna',
  simnbo: 'Arpae Emilia-Romagna', simnpr: 'Arpae Emilia-Romagna', spdsra: 'Arpae Emilia-Romagna', urbane: 'Arpae Emilia-Romagna',
  arpafvg: 'Arpa Friuli Venezia Giulia', 'open-trentino': 'Meteotrentino', 'sir-toscana': 'SIR Toscana',
  'dpcn-basilicata': 'Regione Basilicata', 'dpcn-bolzanoboze': 'Province of Bolzano – South Tyrol', 'dpcn-calabria': 'Arpacal', 'dpcn-campania': 'Regione Campania',
  'dpcn-lazio': 'Regione Lazio', 'dpcn-liguria': 'Arpa Liguria', 'dpcn-lombardia': 'Arpa Lombardia', 'dpcn-marche': 'Regione Marche', 'dpcn-molise': 'Regione Molise',
  'dpcn-piemonte': 'Arpa Piemonte', 'dpcn-puglia': 'Regione Puglia', 'dpcn-sardegna': 'Arpa Sardegna', 'dpcn-sicilia': 'Regione Siciliana', 'dpcn-umbria': 'Regione Umbria',
  'dpcn-veneto': 'Arpa Veneto', mnw: 'Home station',
};

/** The past hour's precipitation from amounts per 1 to 60 minutes: only when they fill the hour. */
function hourTotal(prods, hour) {
  for (const p of prods) {
    const seconds = Number(p.trange?.split(',')[2]);
    const inHour = new Map(p.val.map((v) => [Date.parse(`${v.ref}Z`), v.val]).filter(([t]) => t > hour - 3_600_000 && t <= hour));
    if (seconds > 0 && inHour.size * seconds === 3600) return [...inHour.values()].reduce((a, b) => a + b, 0);
  }
  return null;
}

/**
 * MeteoHub's stations at one full hour: `now` holds the hour's own values, `rain`
 * the amounts since the hour before. Heights are not in these answers: `heights`
 * has those asked for already, by id, null where MeteoHub has none.
 */
export function parseItaly(now, rain, hour, src, homeSrc, heights = new Map()) {
  const at = ({ stat }) => `${stat.net}:${stat.lat}_${stat.lon}`;
  const stations = new Map();
  for (const [kind, answer] of [['now', now], ['rain', rain]]) {
    for (const s of answer.data ?? []) {
      if (!(s.stat.net in ITALY)) continue;
      const e = stations.get(at(s)) ?? { stat: s.stat, now: [], rain: [] };
      e[kind].push(...s.prod);
      stations.set(at(s), e);
    }
  }
  const out = gather();
  for (const [id, e] of stations) {
    // A mean wind over 150 km/h is a broken instrument (184 at Casa Rota, Dec 22, 2026). Readings of the moment first, then means; the 10 m wind before any other height.
    const get = (code, ...spans) => {
      for (const span of spans) for (const p of e.now) if (p.var === code && p.trange?.split(',')[0] === span && p.val.length) return p.val[0].val;
      return null;
    };
    const air = get('B12101', '254', '0'), snow = get('B13013', '254');
    const title = e.stat.details?.find((d) => d.var === 'B01019')?.val ?? '';
    const home = e.stat.net === 'mnw';
    out.add({
      id, src: home ? homeSrc : src, name: home ? ITALY.mnw : String(title).replace(/^[A-Z]{0,2}\d+ - (SM )?/, '').trim() || ITALY[e.stat.net], by: ITALY[e.stat.net], lat: e.stat.lat, lon: e.stat.lon, elev: heights.get(id) ?? null, ...(heights.has(id) ? { asked: true } : {}),
    }, row(hour, {
      air: air === null ? null : air - 273.15, wind: kmh(within(get('B11002', '254', '0', '200'), 0, 42)), dir: get('B11001', '254', '200'), gust: kmh(get('B11041', '2')),
      precip: hourTotal(e.rain, hour), snow: snow === null ? null : snow * 100, humidity: get('B13003', '254', '0'),
    }));
  }
  return out.list();
}

/** A station's height in MeteoHub's answer about that one station. */
export function italyHeight(answer) {
  return elevation(answer.data?.[0]?.stat?.details?.find((d) => d.var === 'B07030')?.val) || null; // 0: not filled in (Osio Sotto, 180 m)
}

// ---- Hydro-Québec -------------------------------------------------------------------------

/**
 * Hydro-Québec's weather stations. It publishes each hour's lowest and highest
 * temperature and no other: the middle of the two is kept, and only when both
 * are there (the app says so with the station).
 */
export function parseHydroQuebec(json, src, now, keepH) {
  const from = now - keepH * 3_600_000;
  const out = gather();
  for (const s of json.Station ?? []) {
    const byTime = new Map();
    for (const c of s.Composition ?? []) {
      const key = { 'Température Maximum': 'high', 'Température Minimum': 'low', 'Humidité relative.2 mètres': 'humidity', 'Direction du vent.10 mètres': 'dir', 'Vitesse du vent.10 mètres': 'wind', 'Précipitation': 'precip', 'Épaisseur de neige': 'snow' }[c.type_point_donnee];
      if (!key) continue;
      for (const [t, v] of Object.entries(c.Donnees ?? {})) {
        // "2026/12/22 18:00:00Z" or "2026/12/22T18:00:00Z"
        const ms = Date.parse(t.replace(/^(\d{4})\/(\d\d)\/(\d\d)[ T]/, '$1-$2-$3T'));
        if (!(ms >= from)) continue;
        if (!byTime.has(ms)) byTime.set(ms, {});
        byTime.get(ms)[key] = v;
      }
    }
    for (const [ms, { high, low, ...v }] of byTime) {
      const hi = within(high, -70, 60), lo = within(low, -70, 60);
      out.add({ id: s.identifiant, src, name: s.nom.replace(/ \([A-Z0-9]{4}\)$/, ''), by: 'Hydro-Québec', lat: Number(s.ycoord), lon: Number(s.xcoord), elev: elevation(s.zcoord) },
        row(ms, { ...v, air: hi === null || lo === null ? null : (hi + lo) / 2, humidity: Number(v.humidity) > 0 ? v.humidity : null })); // 0 %: a broken sensor
    }
  }
  return out.list();
}

// ---- The world's hourly reports (SYNOP), from the US National Weather Service's gateway -----------

/**
 * WMO numbers left out: countries whose own feed the helper or the app reads,
 * with more in it (Austria, Canada, Germany, Japan, Switzerland, the US).
 */
export const synopWanted = (id) => !/^(06[6-9]|10|11[0-3]|47[4-9]|7[0-4])/.test(id);

/** Kyrgyz stations whose names in the lists are Soviet ones or cut short. */
const SPELLINGS = { 36911: 'Tokmok', 36927: 'Balykchy', 36934: 'Cholpon-Ata', 36982: 'Tien-Shan', 38358: 'Suusamyr', 38613: 'Jalal-Abad' };

/** "42-28N" or "42-28-15N" in degrees. */
const degrees = (v) => {
  const m = /^(\d+)-(\d+)(?:-(\d+))?([NSEW])$/.exec(v ?? '');
  return m ? round((+m[1] + +m[2] / 60 + (+m[3] || 0) / 3600) * (/[SW]/.test(m[4]) ? -1 : 1), 4) : null;
};

/**
 * Where the reporting stations stand: { number: [name, lat, lon, elevation m] },
 * from NCEI's station history (closer places, kept up to date), then the
 * National Weather Service's older list for those it lacks.
 */
export function parsePlaces(isdCsv, nsd, now) {
  const out = {};
  for (const line of nsd.split(/\r?\n/)) {
    const p = line.split(';');
    const id = `${p[0]}${p[1]}`, lat = degrees(p[7]), lon = degrees(p[8]);
    if (/^\d{5}$/.test(id) && synopWanted(id) && lat !== null && lon !== null) out[id] = [p[3], lat, lon, elevation(p[11])];
  }
  const recent = new Date(now - 5 * 365 * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
  for (const line of isdCsv.split(/\r?\n/).slice(1)) {
    const [usaf, , name, , , , lat, lon, elev, , end] = csvLine(line);
    const id = /^(\d{5})0$/.exec(usaf ?? '')?.[1];
    if (id && synopWanted(id) && lat && lon && Number(lat) !== 0 && end > recent) out[id] = [name || id, Number(lat), Number(lon), elev === '' || Number(elev) < -900 ? null : elevation(elev)];
  }
  return out;
}

/** The visibility code VV in km. */
function synopVisibility(vv) {
  const n = /^\d\d$/.test(vv) ? Number(vv) : null;
  if (n === null || (n > 50 && n < 56)) return null;
  if (n <= 50) return n / 10;
  if (n <= 80) return n - 50;
  if (n <= 88) return 30 + (n - 80) * 5;
  return n === 89 ? 70 : [0.05, 0.05, 0.2, 0.5, 1, 2, 4, 10, 20, 50][n - 90];
}

/** One station's report, the groups after its number, as the values it holds. */
export function synopValues(groups, windUnit) {
  const [head = '', wind = '', ...rest] = groups;
  const cut = rest.findIndex((g) => /^(222..|333|444|555)$/.test(g));
  const main = cut < 0 ? rest : rest.slice(0, cut);
  const from = rest.indexOf('333');
  const more = from < 0 ? [] : rest.slice(from + 1);
  const end = more.findIndex((g) => /^(444|555)$/.test(g));
  const extra = end < 0 ? more : more.slice(0, end);
  const speed = (v) => (/^\d+$/.test(v ?? '') ? Number(v) * ({ 0: MS_KMH, 1: MS_KMH, 3: KT_KMH, 4: KT_KMH }[windUnit] ?? NaN) : null);
  const tenths = (g) => (/^\d[01]\d{3}$/.test(g ?? '') ? (Number(g.slice(2)) / 10) * (g[1] === '1' ? -1 : 1) : null);
  // Groups come in the order of their first figure, so a later 1… or 2… is something else.
  let i = 0;
  const strong = /^00\d{3}$/.test(main[0] ?? '') ? main[i++] : null;
  const air = main[i]?.[0] === '1' ? tenths(main[i++]) : null;
  const second = main[i]?.[0] === '2' ? main[i] : null;
  const rain = main.slice(i).find((g) => /^6\d{3}[\d/]$/.test(g));
  const amount = rain?.[4] === '5' ? Number(rain.slice(1, 4)) : null; // 5: over the past hour
  const until = extra.findIndex((g) => /^[5-9]/.test(g));
  const snow = (until < 0 ? extra : extra.slice(0, until)).find((g) => /^4[\d/]\d{3}$/.test(g));
  const depth = snow ? Number(snow.slice(2)) : null;
  const dir = /^.\d\d/.test(wind) ? Number(wind.slice(1, 3)) : null;
  const blow = extra.find((g) => /^910\d\d$/.test(g));
  return {
    air, wind: strong ? speed(strong.slice(2)) : speed(wind.slice(3)), dir: dir > 0 && dir <= 36 ? dir * 10 : null, gust: blow ? speed(blow.slice(3)) : null,
    precip: amount === null ? null : amount >= 990 ? (amount - 990) / 10 : amount,
    // 997: under half a centimetre; 998 and 999: patches, or not measured.
    snow: depth === null ? null : depth === 997 ? 0 : depth > 0 && depth < 997 ? depth : null,
    humidity: second && /^29\d{3}$/.test(second) ? Number(second.slice(2)) : humidityFrom(air, tenths(second)),
    visibility: synopVisibility(head.slice(3)),
  };
}

/** Every land station's reports in one of the gateway's files whose place is known. */
export function parseSynop(text, places, src, now) {
  const out = gather();
  for (const bulletin of text.split(/####\d+####/)) {
    for (const [, day, hour, unit, body] of bulletin.matchAll(/AAXX\s+(\d\d)(\d\d)([\d/])\s([\s\S]*?)(?=AAXX|$)/g)) {
      const d = new Date(now);
      let time = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), +day, +hour);
      // A day still to come is last month's.
      if (time > now + 86_400_000) time = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, +day, +hour);
      if (new Date(time).getUTCDate() !== +day || +hour > 23) continue;
      for (const report of body.split('=')) {
        const [id, ...groups] = report.trim().split(/\s+/);
        const place = places[id];
        if (!place || !synopWanted(id) || groups.length < 3 || groups[0] === 'NIL') continue;
        const got = synopValues(groups, unit);
        // Every report gives the temperature: one without it came through garbled (349 km/h at Turchasovo, Dec 22, 2026).
        if (got.air !== null) out.add({ id, src, name: SPELLINGS[id] ?? place[0], by: `WMO ${id}`, lat: place[1], lon: place[2], elev: place[3] }, row(time, got));
      }
    }
  }
  return out.list();
}
