// Reads the BC River Forecast Centre's forecast files and the Water Survey's
// live readings into the small tables the app reads (tools/rivers/relay.mjs).

const H = 3_600_000;
/** Steps of the forecast that are kept, in hours. */
export const STEP = 3;

/** Three figures are as many as a river gauge can tell. */
export const flowNumber = (v) => (v >= 1000 ? Math.round(v / 10) * 10 : v >= 100 ? Math.round(v) : Number(v.toPrecision(3)));

/** The time a clock in BC shows, as UTC milliseconds. */
export function bcTime(date, hour, minute = 0) {
  const [y, m, d] = date.split('-').map(Number), guess = Date.UTC(y, m - 1, d, hour, minute);
  const shown = (t) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); };
  const first = guess + (guess - shown(guess));
  return first + (guess - shown(first));
}

/** One gauge's CLEVER file: when it was issued, and its flow (m³/s) with the lower and upper bound every STEP hours. */
export function parseClever(text) {
  const said = /ISSUED AT:\s*(\d+):(\d+)\s*(AM|PM)\s+\w+\s+(\d{4}-\d\d-\d\d)/i.exec(text);
  if (!said) throw new Error('no issue time');
  const issued = bcTime(said[4], (Number(said[1]) % 12) + (/pm/i.test(said[3]) ? 12 : 0), Number(said[2]));
  const rows = [...text.matchAll(/^(\d{4}-\d\d-\d\d),(\d+),([\d.]+),([\d.]+),([\d.]+)\s*$/gm)].map((r) => ({ t: bcTime(r[1], Number(r[2])) / H, v: r.slice(3, 6).map(Number) })).filter((r) => r.t % STEP === 0);
  if (rows.length < 2 || rows.some((r, k) => r.t !== rows[0].t + k * STEP)) throw new Error('hours missing');
  return { issued, from: rows[0].t, q: rows.map((r) => flowNumber(r.v[0])), lo: rows.map((r) => flowNumber(r.v[1])), hi: rows.map((r) => flowNumber(r.v[2])) };
}

/** The reading nearest one hour from a batch of them: gauge → [level m, flow m³/s], null where it does not say. */
export function atHour(features, hour) {
  const best = new Map();
  for (const { properties: p } of features) {
    const off = Math.abs(Date.parse(p.DATETIME) - hour * H), had = best.get(p.STATION_NUMBER);
    if (!Number.isFinite(off) || (had && had.off <= off)) continue;
    best.set(p.STATION_NUMBER, { off, v: [typeof p.LEVEL === 'number' ? Math.round(p.LEVEL * 100) / 100 : null, typeof p.DISCHARGE === 'number' && p.DISCHARGE >= 0 ? flowNumber(p.DISCHARGE) : null] });
  }
  return new Map([...best].map(([id, b]) => [id, b.v]));
}

/** The Survey's daily means, "id,2026-01-01T08:00:00Z,6,91.5,…" a line, as each gauge's flow by day since 1970; the date is BC's own. */
export function parseDaily(csv) {
  const out = new Map();
  for (const line of csv.split(/\r?\n/)) {
    const [id, date, what, value] = line.split(','), day = Date.parse(`${date?.slice(0, 10)}T00:00Z`) / 86_400_000;
    if (what !== '6' || !value || !Number.isInteger(day) || !(Number(value) >= 0)) continue;
    if (!out.has(id)) out.set(id, new Map());
    out.get(id).set(day, flowNumber(Number(value)));
  }
  return out;
}
