// The one place values become text. Everything inside the app is metric
// (°C, mm, cm, km/h, m), UTC and plain latitude/longitude; this file turns it
// into what the screen shows, in the unit system chosen in app settings:
// metric by default, or imperial (°F, in, mph, ft, mi). Only text changes:
// data, colours and thresholds stay metric underneath.

export type UnitSystem = 'metric' | 'imperial';

let current: UnitSystem = 'metric';

/** The unit system every formatter uses when none is passed. Set once from app settings, and on change. */
export function setUnitSystem(u: UnitSystem): void {
  current = u === 'imperial' ? 'imperial' : 'metric';
}
export function unitSystem(): UnitSystem {
  return current;
}

// ---- Conversions (exact factors) -------------------------------------------
export const cToF = (c: number): number => (c * 9) / 5 + 32;
export const kmhToMph = (kmh: number): number => kmh / 1.609344;
export const mToFt = (m: number): number => m / 0.3048;
export const mmToIn = (mm: number): number => mm / 25.4;
export const cmToIn = (cm: number): number => cm / 2.54;
export const kmToMi = (km: number): number => km / 1.609344;

/** A temperature in the shown unit (°C or °F), unrounded: for chart axes and scales. */
export function tempValue(c: number, u: UnitSystem = current): number {
  return u === 'imperial' ? cToF(c) : c;
}
/** A wind speed in the shown unit (km/h or mph), unrounded. */
export function speedValue(kmh: number, u: UnitSystem = current): number {
  return u === 'imperial' ? kmhToMph(kmh) : kmh;
}
/** A height in the shown unit (m or ft), unrounded. */
export function elevationValue(m: number, u: UnitSystem = current): number {
  return u === 'imperial' ? mToFt(m) : m;
}

export type UnitKind = 'temp' | 'rate' | 'rain' | 'snow' | 'speed' | 'elevation' | 'distance';
const LABELS: Record<UnitSystem, Record<UnitKind, string>> = {
  metric: { temp: '°C', rate: 'mm/h', rain: 'mm', snow: 'cm', speed: 'km/h', elevation: 'm', distance: 'km' },
  imperial: { temp: '°F', rate: 'in/h', rain: 'in', snow: 'in', speed: 'mph', elevation: 'ft', distance: 'mi' },
};
/** The unit's symbol for stat cards and legends: "km/h" or "mph". */
export function unitLabel(kind: UnitKind, u: UnitSystem = current): string {
  return LABELS[u][kind];
}

const intl = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 });
const twoDecimals = new Intl.NumberFormat('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const threeDecimals = new Intl.NumberFormat('en-CA', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const upToOne = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 });
const upToTwo = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 });
const upToThree = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 3 });

const SHORE_NOISE_M = 3;
/** "1,180" or "3,871": a height's number in the shown unit, whole. */
export function formatElevationNumber(metres: number, u: UnitSystem = current): string {
  // The height data's noise along a shore (a metre or two under the sea) is the sea's level; lower land has a real minus sign.
  return intl.format(metres < 0 && metres > -SHORE_NOISE_M ? 0 : Math.round(elevationValue(metres, u)) || 0).replace('-', '−');
}

/** "1,180 m" or "3,871 ft". Rounds to the metre (or foot). */
export function formatElevation(metres: number, u: UnitSystem = current): string {
  return `${formatElevationNumber(metres, u)} ${unitLabel('elevation', u)}`;
}

/** "2.5" or "1.6": a distance's number in the shown unit; one decimal under 10 unless `whole`. */
export function formatDistanceNumber(km: number, u: UnitSystem = current, whole = false): string {
  const v = u === 'imperial' ? kmToMi(km) : km;
  return !whole && Math.abs(v) < 10 ? upToOne.format(v) : intl.format(Math.round(v));
}
/** "74%": a share, whole; the same in both unit systems. */
export function formatPercent(pct: number): string {
  return `${intl.format(Math.round(pct))}%`;
}
/** "2.5 km" or "1.6 mi". */
export function formatDistance(km: number, u: UnitSystem = current, whole = false): string {
  return `${formatDistanceNumber(km, u, whole)} ${unitLabel('distance', u)}`;
}

// ---- The clock follows the place --------------------------------------------
// Every time on screen is read in the local time of the pin's place (Interface
// rule 35). The zone is kept here, once; the pin sets it (setTimeZone) and
// every formatter, day start and week strip reads it. Stored data has no zone
// in it (UTC all the way), so only what is shown changes.

/** The zone before any place is known: BC, where the app starts. */
export const DEFAULT_TIME_ZONE = 'America/Vancouver';

let place = DEFAULT_TIME_ZONE;
const zoneListeners = new Set<(zone: string) => void>();

let utc = false;

/** The IANA zone every time is shown in: the pin's place, or "UTC" when app settings ask for it. */
export function timeZone(): string {
  return zoneNow();
}
function zoneNow(): string {
  return utc ? 'UTC' : place;
}

/** The pin's own zone, whatever the UTC setting says: for times an issuer gave in the place's clock (weather alerts). */
export function placeTimeZone(): string {
  return place;
}

/** App settings: show every time in UTC instead of the place's time. Returns whether it changed. */
export function setShowUtc(on: boolean): boolean {
  if (on === utc) return false;
  utc = on;
  for (const fn of zoneListeners) fn(timeZone());
  return true;
}
/** True when the browser knows the zone's name. */
function knownZone(zone: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return true; } catch { return false; }
}

/** Show times in this zone from now on. A name the browser does not know is ignored. Returns whether the zone changed. */
export function setTimeZone(zone: string): boolean {
  if (zone === place || !knownZone(zone)) return false;
  place = zone;
  if (!utc) for (const fn of zoneListeners) fn(zone);
  return true;
}

/** Called after the zone changes, so what is on screen can be shown again. Returns a stop function. */
export function onTimeZoneChange(fn: (zone: string) => void): () => void {
  zoneListeners.add(fn);
  return () => { zoneListeners.delete(fn); };
}

let phoneZone: string | null = null;
/** The phone's own zone (what its clock says). Tests may set one; `null` goes back to the browser's. */
export function setPhoneTimeZone(zone: string | null): void {
  phoneZone = zone;
}
export function phoneTimeZone(): string {
  return phoneZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
/** One formatter per locale, zone and options: building them is the slow part of formatting a time. */
export function dtf(locale: string, timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${timeZone}|${JSON.stringify(options)}`;
  let f = formatters.get(key);
  if (!f) { f = new Intl.DateTimeFormat(locale, { timeZone, ...options }); formatters.set(key, f); }
  return f;
}
const zoneText = (d: Date, timeZone: string, locale: string, style: 'short' | 'longOffset') =>
  dtf(locale, timeZone, { timeZoneName: style }).formatToParts(d).find((x) => x.type === 'timeZoneName')?.value ?? '';

/**
 * The zone's short name at a moment, "CET" or "PST" or "MDT", or "" when its
 * clock reads the same as the phone's then (no need to name it). The browser
 * has abbreviations only for some places (en-US: the US and Canada; en-GB:
 * Europe); anywhere else it gives "GMT+9".
 */
export function zoneTag(d: Date, zone: string = zoneNow()): string {
  if (zone === 'UTC') return 'UTC';
  return zoneTagFor(d, zone);
}
function zoneTagFor(d: Date, timeZone: string): string {
  if (zoneText(d, timeZone, 'en-US', 'longOffset') === zoneText(d, phoneTimeZone(), 'en-US', 'longOffset')) return '';
  let name = zoneText(d, timeZone, 'en-US', 'short');
  if (/^GMT[+\-\u2212]/.test(name)) name = zoneText(d, timeZone, 'en-GB', 'short') || name;
  return name;
}
const tagged = (text: string, tag: string) => (tag ? `${text} ${tag}` : text);

function parts(d: Date, timeZone: string) {
  const p = dtf('en-US', timeZone, { weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return { weekday: get('weekday'), hour: get('hour'), minute: get('minute'), period: get('dayPeriod').toUpperCase() };
}
/** "Fri 5 PM", without the zone's name. */
function clock(d: Date, timeZone: string): string {
  const { weekday, hour, minute, period } = parts(d, timeZone);
  return `${weekday} ${hour}${minute === '00' ? '' : `:${minute}`} ${period}`;
}
/** The calendar day a moment falls on in a zone, "2026-11-14": for comparing days. */
function dayKey(d: Date, timeZone: string): string {
  return dtf('en-CA', timeZone, { dateStyle: 'short' }).format(d);
}

/** "2026-11-14": the calendar day of a moment in a zone (the place's by default). For comparing a moment with days a source issued. */
export function formatIsoDay(d: Date, timeZone: string = zoneNow()): string {
  return dtf('en-CA', timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** "Wed": the weekday of an issued calendar day ("2026-11-14"), whatever zone the phone or the place is in. */
export function formatIssuedWeekday(isoDay: string): string {
  return dtf('en-US', 'UTC', { weekday: 'short' }).format(new Date(`${isoDay}T12:00:00Z`));
}

/** The hour of day (0 to 23) in the place's zone. */
export function formatHourOfDay(d: Date, timeZone: string = zoneNow()): number {
  return Number(dtf('en-CA', timeZone, { hour: 'numeric', hourCycle: 'h23' }).format(d));
}

/** "Fri 5 PM", or "Fri 5:30 PM" off the hour, in the place's time; with the zone's name ("Fri 5 PM CET") when that clock differs from the phone's. */
export function formatCursorTime(d: Date, timeZone: string = zoneNow()): string {
  return tagged(clock(d, timeZone), zoneTag(d, timeZone));
}

/** "9:40 AM" in the place's time, to the minute (a route's arrival times); `short` gives "9:40a" for tight spaces. */
export function formatClock(d: Date, short = false, timeZone: string = zoneNow()): string {
  const { hour, minute, period } = parts(d, timeZone);
  return short ? `${hour}:${minute}${period.charAt(0).toLowerCase()}` : `${hour}:${minute} ${period}`;
}

/** "45 min", "3 h", "5 h 20 min": how long something takes, to the nearest 5 minutes. */
export function formatDuration(hours: number): string {
  const total = Math.max(0, Math.round((hours * 60) / 5) * 5);
  const h = Math.floor(total / 60), m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Hours to the nearest half: "6", "6½", "½"; "<½" for a little, "0" for none. */
export function formatHalfHours(hours: number): string {
  const n = Math.round(hours * 2);
  if (!n) return hours > 0 ? '<½' : '0';
  return `${n > 1 ? Math.floor(n / 2) : ''}${n % 2 ? '½' : ''}`;
}

/** "now", "in 6 h", "3 h ago", "in 2 d". */
export function formatRelative(target: Date, now: Date): string {
  const hours = Math.round((target.getTime() - now.getTime()) / 3_600_000);
  if (hours === 0) return 'now';
  const abs = Math.abs(hours);
  const text = abs >= 48 ? `${Math.round(abs / 24)} d` : `${abs} h`;
  return hours > 0 ? `in ${text}` : `${text} ago`;
}

/** Minutes for recent frames (radar): "now" under 3 minutes, "18 min ago", then "2 h 6 min ago". */
export function formatMinutesAgo(target: Date, now: Date): string {
  const min = Math.round((now.getTime() - target.getTime()) / 60_000);
  if (min < 3) return min < -2 ? formatRelative(target, now) : 'now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${m} min ago` : `${h} h ago`;
}

const oneDecimal = new Intl.NumberFormat('en-CA', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "2.4" mm/h, or "0.09" in/h (three decimals under 0.01 in/h): a liquid rate's number. */
export function formatRateNumber(mmPerHour: number, u: UnitSystem = current): string {
  if (u === 'metric') return oneDecimal.format(mmPerHour);
  const v = mmToIn(mmPerHour);
  return v > 0 && v < 0.01 ? threeDecimals.format(v) : twoDecimals.format(v);
}

/** "2.4 mm/h" or "0.09 in/h" (liquid rate). */
export function formatRate(mmPerHour: number, u: UnitSystem = current): string {
  return `${formatRateNumber(mmPerHour, u)} ${unitLabel('rate', u)}`;
}

/** A legend's span of rates: "0.1 to 6+ mm/h", or "0.004 to 0.24+ in/h". */
export function formatRateRange(lo: number, hi: number, u: UnitSystem = current): string {
  const n = (mm: number) => (u === 'metric' ? upToOne.format(mm) : upToThree.format(mmToIn(mm)));
  return `${n(lo)} to ${u === 'metric' ? n(hi) : upToTwo.format(mmToIn(hi))}+ ${unitLabel('rate', u)}`;
}

/** "0.7 cm/h" or "0.28 in/h": a snowfall rate (radar's snow product). */
export function formatSnowRate(cmPerHour: number, u: UnitSystem = current): string {
  const n = u === 'metric' ? oneDecimal.format(cmPerHour) : twoDecimals.format(cmToIn(cmPerHour));
  return `${n} ${unitLabel('snow', u)}/h`;
}

/** A legend's span of snowfall rates: "0.1 to 20+ cm/h", or "0.04 to 7.9+ in/h". */
export function formatSnowRateRange(lo: number, hi: number, u: UnitSystem = current): string {
  const n = (cm: number) => (u === 'metric' ? upToOne.format(cm) : upToTwo.format(cmToIn(cm)));
  return `${n(lo)} to ${u === 'metric' ? n(hi) : upToOne.format(cmToIn(hi))}+ ${unitLabel('snow', u)}/h`;
}

/** Rain's number: "12", "0.4" below 1 mm; inches "0.47", "1.2" from 1 in. `whole` rounds metric to the mm (tables). */
export function formatMmNumber(mm: number, u: UnitSystem = current, whole = false): string {
  if (u === 'metric') return (whole || !(mm < 0.95 && mm > 0)) ? intl.format(Math.round(mm)) : oneDecimal.format(mm);
  const v = mmToIn(mm);
  return v < 1 ? twoDecimals.format(v) : oneDecimal.format(v);
}

/** "12 mm", or "0.4 mm" below 1; "0.47 in". */
export function formatMm(mm: number, u: UnitSystem = current): string {
  return `${formatMmNumber(mm, u)} ${unitLabel('rain', u)}`;
}

/** Snow's number: "21", "0.7" below 1 cm; inches "8", "0.3" below 1 in. `whole` rounds metric to the cm (tables). */
export function formatCmNumber(cm: number, u: UnitSystem = current, whole = false): string {
  const v = u === 'imperial' ? cmToIn(cm) : cm;
  if (u === 'metric' && whole) return intl.format(Math.round(v));
  return v < 0.95 && v > 0 ? oneDecimal.format(v) : intl.format(Math.round(v));
}

/** A change in snow depth, whole, with its sign: "+22", "−4", "0". */
export function formatCmSigned(cm: number, u: UnitSystem = current): string {
  const v = Math.round(u === 'imperial' ? cmToIn(cm) : cm);
  return v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0';
}
/** How high the water stands, to the tenth of a metre or a foot (`digits` more for a sum): "3.4", "−0.2". The unit is unitLabel('elevation')'s. */
export function formatWaterNumber(m: number, digits = 1, u: UnitSystem = current): string {
  const v = Number(elevationValue(m, u).toFixed(digits));
  return `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;
}
/** The same with its sign, for a part of a sum or a height from the middle level: "+0.31", "−1.2", "0.0". */
export function formatWaterSigned(m: number, digits = 1, u: UnitSystem = current): string {
  return `${Number(elevationValue(m, u).toFixed(digits)) > 0 ? '+' : ''}${formatWaterNumber(m, digits, u)}`;
}
/** How fast the water rises or falls, whole, without its sign: "35 cm an hour", "14 in an hour". */
export function formatWaterRate(mPerHour: number, u: UnitSystem = current): string {
  return `${formatCmNumber(Math.round(Math.abs(mPerHour) * 100), u, true)} ${unitLabel('snow', u)} an hour`;
}
/** How fast the water runs, in knots, as at sea everywhere: "2.4". */
export function formatKnots(knots: number): string {
  return knots.toFixed(1);
}

/** "21 cm", or "0.7 cm" below 1; "8 in". */
export function formatCm(cm: number, u: UnitSystem = current): string {
  return `${formatCmNumber(cm, u)} ${unitLabel('snow', u)}`;
}

/** Chart axis label: "Fri 18" at midnight (day and date, Kaden Dec 15 2026), "12 PM" at noon, else "3 PM". */
export function formatAxisTime(d: Date, timeZone: string = zoneNow()): string {
  const { weekday, hour, period } = parts(d, timeZone);
  if (hour === '12' && period === 'AM') {
    const day = dtf('en-US', timeZone, { day: 'numeric' }).format(d);
    return `${weekday} ${day}`;
  }
  return `${hour} ${period}`;
}

/** "Sun Dec 13": a day by its name and date, in the place's time. */
export function formatDayDate(d: Date, timeZone: string = zoneNow()): string {
  return dtf('en-US', timeZone, { weekday: 'short', month: 'short', day: 'numeric' }).format(d).replace(',', '');
}

/** Week strip day label: "Today", else "Wed 11". */
export function formatDayLabel(d: Date, today: Date, timeZone: string = zoneNow()): string {
  if (dayKey(d, timeZone) === dayKey(today, timeZone)) return 'Today';
  const p = dtf('en-US', timeZone, { weekday: 'short', day: 'numeric' }).formatToParts(d);
  return `${p.find((x) => x.type === 'weekday')?.value} ${p.find((x) => x.type === 'day')?.value}`;
}

/** A span of hours: "6 h", "24 h", "3.5 d". */
export function formatSpan(hours: number): string {
  if (hours < 72) return `${intl.format(hours)} h`;
  const d = hours / 24;
  return `${Number.isInteger(d) ? d : oneDecimal.format(d)} d`;
}

const MINUS = '−';
const signed = (n: number, plus: boolean) => (n < 0 ? `${MINUS}${Math.abs(n)}` : plus && n > 0 ? `+${n}` : String(n));

/** "−6", "+2" with `plus`: a temperature's number in the shown unit, whole, with a real minus. */
export function formatTempNumber(c: number, plus = false, u: UnitSystem = current): string {
  const n = Math.round(tempValue(c, u)) || 0;
  return signed(n, plus);
}

/** "−1 °C" or "30 °F" (readout). Rounds to the degree; never shows "−0". */
export function formatTemp(c: number, u: UnitSystem = current): string {
  return `${formatTempNumber(c, false, u)} ${unitLabel('temp', u)}`;
}

/** "0.5 °C" or "32.9 °F": a threshold to one decimal. */
export function formatTempOneDecimal(c: number, u: UnitSystem = current): string {
  const v = tempValue(c, u);
  return `${v < 0 ? MINUS : ''}${oneDecimal.format(Math.abs(v))} ${unitLabel('temp', u)}`;
}

/** "+2 °C" (stat values and In view lines, sign shown). */
export function formatTempSigned(c: number, u: UnitSystem = current): string {
  return `${formatTempNumber(c, true, u)} ${unitLabel('temp', u)}`;
}

/** "+2°", "−5°", "0°" (summaries and the week strip, sign shown). */
export function formatDegrees(c: number, plus = true, u: UnitSystem = current): string {
  return `${formatTempNumber(c, plus, u)}°`;
}

/** "Thu 5 PM – Sat 5 PM", the zone's name once at the end ("Thu 5 PM – Sat 5 PM CET") when both ends share it. */
export function formatTimeRange(a: Date, b: Date, timeZone: string = zoneNow()): string {
  const ta = zoneTag(a, timeZone), tb = zoneTag(b, timeZone);
  return ta === tb ? tagged(`${clock(a, timeZone)} – ${clock(b, timeZone)}`, tb) : `${formatCursorTime(a, timeZone)} – ${formatCursorTime(b, timeZone)}`;
}

/** "Thu Oct 1, 4 PM": a time that may be weeks away (issued bulletins). Pass the issuer's own zone to show a bulletin's time as issued. */
export function formatDateTime(d: Date, timeZone: string = zoneNow()): string {
  const p = dtf('en-US', timeZone, { weekday: 'short', month: 'short', day: 'numeric' }).format(d).replace(',', '');
  const full = formatCursorTime(d, timeZone);
  return `${p}, ${full.slice(full.indexOf(' ') + 1)}`;
}

/** "Dec 3, 2026": a calendar day with no time of its own (the base map's build day), read in UTC so it never slips a day. */
export function formatCalendarDay(d: Date): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(d);
}

/** "4 PM" on the same day (in the place's time) as `ref`, else "Fri 4 PM"; the zone's name follows when it differs from the phone's. */
export function formatWhen(t: Date, ref: Date, timeZone: string = zoneNow()): string {
  const full = formatCursorTime(t, timeZone);
  return dayKey(t, timeZone) === dayKey(ref, timeZone) ? full.slice(full.indexOf(' ') + 1) : full;
}

/** Wind speed: "28 km/h" or "17 mph". Whole units; model wind is not finer than that. */
export function formatSpeed(kmh: number, unit = true, u: UnitSystem = current): string {
  const v = String(Math.round(speedValue(kmh, u)) || 0);
  return unit ? `${v} ${unitLabel('speed', u)}` : v;
}

/** Where the wind blows from, with its bearing: "SW 230°". `name` is the compass name. */
export function formatBearing(name: string, degrees: number): string {
  return `${name} ${Math.round(degrees) % 360}°`;
}

/** How old a measurement is: "just now", "25 min ago", "3 h ago", "2 d ago" (minutes under an hour, days from 48 h). */
export function formatAgo(t: Date, now: Date): string {
  const min = Math.max(0, Math.round((now.getTime() - t.getTime()) / 60_000));
  if (min < 2) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h >= 48 ? `${Math.round(h / 24)} d ago` : `${h} h ago`;
}

/**
 * A concentration of fine particles: "38 µg/m³", "4.2 µg/m³" (one decimal
 * under 10). The same in both unit systems: µg/m³ is what every source and
 * health guide uses.
 */
export function formatConcentration(ug: number, unit = true): string {
  const v = ug < 10 ? upToOne.format(Math.max(0, ug)) : intl.format(Math.round(ug));
  return unit ? `${v} µg/m³` : v;
}

/** The UV index (no unit): one decimal under 3, where winter values sit, whole numbers above ("0.4", "6"). */
export function formatUvIndex(v: number): string {
  const x = Math.max(0, v);
  return x < 3 ? (Math.round(x * 10) / 10).toFixed(1) : String(Math.round(x));
}

/** "×1.08": a factor a value is multiplied by, to two decimals. */
export function formatFactor(f: number): string {
  return `×${f.toFixed(2)}`;
}

/** "+800 m" or "−300 m": a height difference with its sign. */
export function formatElevationGap(metres: number, u: UnitSystem = current): string {
  const r = Math.round(elevationValue(metres, u));
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${intl.format(Math.abs(r))} ${unitLabel('elevation', u)}`;
}

/** Hours and minutes of a span: "8 h 11 min". */
export function formatHoursMinutes(hours: number): string {
  const m = Math.round(hours * 60);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/** A fire's size as issued, in hectares: "500 ha", "3.5 ha", "0.009 ha". */
export function formatHectares(ha: number): string {
  return `${ha >= 1 ? upToOne.format(ha) : upToThree.format(ha)} ha`;
}

/** Bytes in plain words: "340 kB", "8.4 MB" (one decimal under 10 MB, Kaden, Dec 11), "48 MB", "1.2 GB". Every size the app shows. */
export function formatBytes(b: number): string {
  if (b < 1e6) return `${Math.max(1, Math.round(b / 1e3))} kB`;
  if (b < 1e9) return `${b < 1e7 ? (b / 1e6).toFixed(1) : Math.round(b / 1e6)} MB`;
  return `${(b / 1e9).toFixed(1)} GB`;
}

/** An area in plain words: "0.8 km²", "38 km²", "1,240 km²". */
export function formatArea(km2: number): string {
  if (km2 < 10) return `${km2.toFixed(1)} km²`;
  return `${Math.round(km2).toLocaleString('en-CA')} km²`;
}

const CUBIC_FEET = 35.3147;
/** River flow in the unit setting, without its unit: m³/s or ft³/s, in as many figures as a gauge can tell. */
export function formatFlowNumber(m3s: number, u: UnitSystem = current): string {
  const v = u === 'imperial' ? m3s * CUBIC_FEET : m3s;
  return v >= 10 ? Math.round(v >= 1000 ? Math.round(v / 10) * 10 : v).toLocaleString('en-CA') : v.toFixed(v >= 1 ? 1 : 2);
}
export const flowUnit = (u: UnitSystem = current): string => (u === 'imperial' ? 'ft³/s' : 'm³/s');
export const formatFlow = (m3s: number, u: UnitSystem = current): string => `${formatFlowNumber(m3s, u)} ${flowUnit(u)}`;

/** A share gained or lost ("+22%", "−5%"). */
export function formatChange(pct: number): string {
  const n = Math.round(pct);
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`;
}
