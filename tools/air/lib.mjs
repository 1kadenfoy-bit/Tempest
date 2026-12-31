// Reading AirNow's file of reporting areas (tools/air/relay.mjs).
//
// reportingarea.dat, checked Dec 30, 2026: one line for each area, day and
// pollutant, 17 parts between "|": issued | valid date | hour | zone | day (0
// is today) | O observed, F forecast, Y yesterday | Y when it is the area's
// main pollutant | area | state | latitude | longitude | pollutant | AQI |
// category | action day (Yes/No) | discussion | agency. Forecast lines may
// have a category and no number.

/** Hours from UTC, by the zones the file names. */
const ZONES = {
  EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7, AKT: -9, AKST: -9, AKDT: -8, HST: -10, AST: -4, ADT: -3,
};
const STATES = new Set('AK AL AR AZ CA CO CT DC DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN MO MS MT NC ND NE NH NJ NM NV NY OH OK OR PA PR RI SC SD TN TX UT VA VI VT WA WI WV WY'.split(' '));

/** "12/30/26" as "2026-12-30". */
const day = (t) => { const m = /^(\d\d)\/(\d\d)\/(\d\d)$/.exec(t); return m ? `20${m[3]}-${m[1]}-${m[2]}` : null; };
const aqi = (t) => (/^\d+$/.test(t) ? Number(t) : null);

/**
 * The US areas: { name, state, lat, lon, zone (hours from UTC), agency,
 * now: [when (ms), AQI, category, pollutant] or null,
 * days: [["2026-12-31", AQI or null, category, pollutant, action day]…] }.
 */
export function parseAreas(text) {
  const areas = new Map();
  for (const line of text.split('\n')) {
    const p = line.trimEnd().split('|');
    if (p.length < 17 || p[6] !== 'Y' || !STATES.has(p[8])) continue;
    const zone = ZONES[p[3]], lat = Number(p[9]), lon = Number(p[10]), date = day(p[1]);
    if (zone === undefined || !Number.isFinite(lat) || !Number.isFinite(lon) || !date) continue;
    const key = `${p[7]}|${p[8]}`;
    const a = areas.get(key) ?? { name: p[7], state: p[8], lat, lon, zone, agency: p[16], now: null, days: [] };
    areas.set(key, a);
    if (p[5] === 'O' && aqi(p[12]) !== null) {
      const m = /^(\d\d?):(\d\d)$/.exec(p[2]);
      if (m) a.now = [Date.parse(`${date}T00:00:00Z`) + (Number(m[1]) - zone) * 3_600_000 + Number(m[2]) * 60_000, aqi(p[12]), p[13], p[11]];
    } else if (p[5] === 'F' && p[13] && !a.days.some((d) => d[0] === date)) a.days.push([date, aqi(p[12]), p[13], p[11], p[14] === 'Yes']);
  }
  return [...areas.values()].filter((a) => a.now || a.days.length).map((a) => ({ ...a, days: a.days.sort((x, y) => (x[0] < y[0] ? -1 : 1)) }));
}
