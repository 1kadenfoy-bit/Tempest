// The sun and the moon in the sky, worked out on the phone: no service, works
// offline, for any place and any day. Pure.
//
// The formulas are the low-precision ones from Jean Meeus, "Astronomical
// Algorithms" (2nd ed., 1998), in the compact form popularised by the SunCalc
// library (Vladimir Agafonkin, BSD-2) and the "Astronomy Answers" pages: good
// to a minute or two for rise and set times, which is far finer than the
// difference a ridge makes. Times are found by stepping through the day and
// narrowing each crossing of the horizon, so a day with no sunrise (or two
// moonrises) is handled the same way as any other.
//
// Rise and set are for a flat horizon at sea level, as almanacs give them. In a
// valley the sun shows later and leaves earlier behind the terrain.

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
/** 2000-01-01 12:00 UTC (J2000.0), in Unix milliseconds. */
const J2000_MS = 946_728_000_000;
/** Tilt of the Earth's axis. */
const OBLIQUITY = 23.4397 * RAD;

/** Days since J2000.0 (fractional). */
const daysSinceJ2000 = (t: Date): number => (t.getTime() - J2000_MS) / DAY_MS;

interface Equatorial { ra: number; dec: number }

function toEquatorial(lon: number, lat: number): Equatorial {
  return {
    ra: Math.atan2(Math.sin(lon) * Math.cos(OBLIQUITY) - Math.tan(lat) * Math.sin(OBLIQUITY), Math.cos(lon)),
    dec: Math.asin(Math.sin(lat) * Math.cos(OBLIQUITY) + Math.cos(lat) * Math.sin(OBLIQUITY) * Math.sin(lon)),
  };
}

function sunCoords(d: number): Equatorial {
  const m = RAD * (357.5291 + 0.98560028 * d);
  const c = RAD * (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m));
  const lon = m + c + RAD * 102.9372 + Math.PI;
  return toEquatorial(lon, 0);
}

function moonCoords(d: number): Equatorial & { km: number } {
  const l = RAD * (218.316 + 13.176396 * d);
  const m = RAD * (134.963 + 13.064993 * d);
  const f = RAD * (93.272 + 13.22935 * d);
  const lon = l + RAD * 6.289 * Math.sin(m);
  const lat = RAD * 5.128 * Math.sin(f);
  return { ...toEquatorial(lon, lat), km: 385_001 - 20_905 * Math.cos(m) };
}

/** Local sidereal angle for a place (east longitude in degrees). */
const sidereal = (d: number, lon: number): number => RAD * (280.16 + 360.9856235 * d) + lon * RAD;

function altitudeOf(c: Equatorial, d: number, lat: number, lon: number): number {
  const h = sidereal(d, lon) - c.ra;
  const phi = lat * RAD;
  return Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(h)) / RAD;
}

function horizontalOf(c: Equatorial, d: number, lat: number, lon: number): { altitude: number; azimuth: number } {
  const h = sidereal(d, lon) - c.ra;
  const phi = lat * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(h));
  // Measured from south, then turned to the compass: clockwise from north.
  const az = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(phi) - Math.tan(c.dec) * Math.cos(phi));
  return { altitude: alt / RAD, azimuth: ((az / RAD + 180) % 360 + 360) % 360 };
}

/** Where the sun is in the sky: height above the horizon and compass direction (degrees clockwise from north). */
export function sunPosition(t: Date, lat: number, lon: number): { altitude: number; azimuth: number } {
  const d = daysSinceJ2000(t);
  return horizontalOf(sunCoords(d), d, lat, lon);
}

/** Where the moon is in the sky, as sunPosition. */
export function moonPosition(t: Date, lat: number, lon: number): { altitude: number; azimuth: number } {
  const d = daysSinceJ2000(t);
  return horizontalOf(moonCoords(d), d, lat, lon);
}

/** The sun's centre above the horizon, in degrees (no refraction). */
export function sunAltitude(t: Date, lat: number, lon: number): number {
  const d = daysSinceJ2000(t);
  return altitudeOf(sunCoords(d), d, lat, lon);
}

/** The moon's centre above the horizon, in degrees, seen from the Earth's centre (no refraction or parallax). */
export function moonAltitude(t: Date, lat: number, lon: number): number {
  const d = daysSinceJ2000(t);
  return altitudeOf(moonCoords(d), d, lat, lon);
}

/**
 * Where the sun's or moon's centre sits when its top edge touches a flat
 * horizon, light bent by the air included (the almanac convention):
 * the sun at −0.833°; the moon at +0.125° (it is close enough that its
 * parallax lifts it, Meeus ch. 15).
 */
export const SUN_HORIZON = -0.833;
export const MOON_HORIZON = 0.125;
/** Civil twilight ends: enough light to walk without a headlamp. */
export const CIVIL_TWILIGHT = -6;

export interface Crossing { time: Date; rising: boolean }

/**
 * Every time in [from, to) that `altitude` crosses `horizon`, rising or
 * setting, to within about 20 seconds. Steps of 10 minutes; each crossing is
 * narrowed by halving.
 */
export function crossings(altitude: (t: Date) => number, horizon: number, from: Date, to: Date, stepMin = 10): Crossing[] {
  const out: Crossing[] = [];
  const step = stepMin * 60_000;
  let t0 = from.getTime();
  let a0 = altitude(new Date(t0)) - horizon;
  while (t0 < to.getTime()) {
    const t1 = Math.min(t0 + step, to.getTime());
    const a1 = altitude(new Date(t1)) - horizon;
    if ((a0 < 0) !== (a1 < 0)) {
      let lo = t0, hi = t1, alo = a0;
      while (hi - lo > 20_000) {
        const mid = (lo + hi) / 2;
        const am = altitude(new Date(mid)) - horizon;
        if ((am < 0) === (alo < 0)) { lo = mid; alo = am; } else hi = mid;
      }
      out.push({ time: new Date(Math.round((lo + hi) / 2)), rising: a0 < 0 });
    }
    t0 = t1;
    a0 = a1;
  }
  return out;
}

export interface SunDay {
  /** Null when the sun does not rise (or set) within the day. */
  rise: Date | null;
  set: Date | null;
  /** Civil dawn and dusk: the sun 6° below the horizon. */
  firstLight: Date | null;
  lastLight: Date | null;
  /** When the sun stands highest, and how high (degrees). */
  noon: Date;
  noonAltitude: number;
  /** Hours the sun is above the horizon. */
  daylightHours: number;
  /** 'up': above the horizon all day (midnight sun); 'down': below all day (polar night). */
  allDay: 'up' | 'down' | null;
}

/**
 * The sun over one day at a place: from `start` (the day's local midnight)
 * to `end` (the next; 23 or 25 hours on a clock-change day).
 */
export function sunDay(start: Date, lat: number, lon: number, end = new Date(start.getTime() + DAY_MS)): SunDay {
  const alt = (t: Date) => sunAltitude(t, lat, lon);
  const main = crossings(alt, SUN_HORIZON, start, end);
  const civil = crossings(alt, CIVIL_TWILIGHT, start, end);
  const rise = main.find((c) => c.rising)?.time ?? null;
  const set = main.find((c) => !c.rising && (!rise || c.time > rise))?.time ?? main.find((c) => !c.rising)?.time ?? null;
  // Highest point: a coarse look every 10 minutes, then narrowed.
  let best = start.getTime(), bestAlt = -90;
  for (let t = start.getTime(); t <= end.getTime(); t += 600_000) {
    const a = alt(new Date(t));
    if (a > bestAlt) { bestAlt = a; best = t; }
  }
  for (let span = 600_000; span > 15_000; span /= 2) {
    for (const t of [best - span / 2, best + span / 2]) {
      const a = alt(new Date(t));
      if (a > bestAlt) { bestAlt = a; best = t; }
    }
  }
  // Daylight: the time above the horizon, from the crossings (and the state at midnight).
  let up = alt(start) > SUN_HORIZON;
  let last = start.getTime(), ms = 0;
  for (const c of main) {
    if (up) ms += c.time.getTime() - last;
    up = c.rising;
    last = c.time.getTime();
  }
  if (up) ms += end.getTime() - last;
  const allDay = main.length ? null : alt(start) > SUN_HORIZON ? 'up' : 'down';
  return {
    rise, set,
    firstLight: civil.find((c) => c.rising)?.time ?? null,
    lastLight: [...civil].reverse().find((c) => !c.rising)?.time ?? null,
    noon: new Date(Math.round(best)), noonAltitude: bestAlt,
    daylightHours: ms / 3_600_000,
    allDay,
  };
}

export interface MoonDay {
  rise: Date | null;
  set: Date | null;
  /** 'up' or 'down' all day; null when it rises or sets. */
  allDay: 'up' | 'down' | null;
}

/** The moon over one day at a place, from `start` to `end`. */
export function moonDay(start: Date, lat: number, lon: number, end = new Date(start.getTime() + DAY_MS)): MoonDay {
  const alt = (t: Date) => moonAltitude(t, lat, lon);
  const c = crossings(alt, MOON_HORIZON, start, end);
  return {
    rise: c.find((x) => x.rising)?.time ?? null,
    set: c.find((x) => !x.rising)?.time ?? null,
    allDay: c.length ? null : alt(start) > MOON_HORIZON ? 'up' : 'down',
  };
}

export interface MoonPhase {
  /** Share of the moon's face lit, 0 to 1. */
  lit: number;
  /** Place in the cycle: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
  phase: number;
  /** "Waxing gibbous". */
  name: string;
}

/** Phase names: the four main phases cover about a day either side of their moment. */
export function phaseName(phase: number): string {
  const p = ((phase % 1) + 1) % 1;
  const day = 1 / 29.53;
  if (p < day || p > 1 - day) return 'New moon';
  if (Math.abs(p - 0.25) < day) return 'First quarter';
  if (Math.abs(p - 0.5) < day) return 'Full moon';
  if (Math.abs(p - 0.75) < day) return 'Last quarter';
  if (p < 0.25) return 'Waxing crescent';
  if (p < 0.5) return 'Waxing gibbous';
  if (p < 0.75) return 'Waning gibbous';
  return 'Waning crescent';
}

/** The moon's phase at a moment (the same everywhere on Earth). */
export function moonPhase(t: Date): MoonPhase {
  const d = daysSinceJ2000(t);
  const s = sunCoords(d);
  const m = moonCoords(d);
  const sunKm = 149_598_000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sunKm * Math.sin(phi), m.km - sunKm * Math.cos(phi));
  const angle = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
  const phase = 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / Math.PI;
  return { lit: (1 + Math.cos(inc)) / 2, phase, name: phaseName(phase) };
}
