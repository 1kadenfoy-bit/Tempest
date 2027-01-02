// The Summary by the day (Kaden, Dec 31 2026: the first of three designs,
// "Days, then layers"): seven days to choose from, and what each layer says
// about the one chosen. The numbers are the layers' own values at the pin,
// hour by hour; only a day's highest, lowest and total are worked out here.
// Pure: no page, so it runs in unit tests. Drawn by app/shell/cards-days.ts.
import { CLOUD_COLORS, decksOf, inCloud, skyCover } from '../../core/clouds/clouds';
import { sunAltitude } from '../../core/sun/astro';
import { cloudColumn } from '../../core/routes/day';
import { PRECIP_CUTOFF } from '../../core/precip/type';
import { freezingLevels } from '../../core/temperature/profile';
import { dayStart, hoursKnown } from '../../core/time/window';
import { compass } from '../../core/wind/wind';
import type { PinWind } from '../../core/wind/at-pin';
import { formatCm, formatCmNumber, formatDayLabel, formatDegrees, formatElevationNumber, formatHourOfDay, formatMm, formatMmNumber, formatPercent, formatSpeed, unitLabel } from '../../core/units/format';
import type { PointSeries } from '../../core/vocabulary';
import type { Bars, Card } from '../../layers/contract';

export type DaysCard = Extract<Card, { kind: 'days' }>;
export type TilesCard = Extract<Card, { kind: 'day-tiles' }>;
export type Tile = TilesCard['tiles'][number];
export type Sky = NonNullable<DaysCard['days'][number]['sky']>;

const H = 3_600_000;
/** Days to choose from, today first. */
export const DAYS = 7;
/** Hours one bar of a tile covers. */
const BAR = 3;
/** From these shares of the sky on, a sun or moon goes behind a cloud, then the cloud stands alone (weather observers' "partly" and "mostly" cloudy). */
const PARTLY = 0.32;
const MOSTLY = 0.88;
/** The sun's upper edge meets the horizon, with the air's bending of light, at this height (degrees). */
const HORIZON = -0.833;
/** Less than this over a day is no more than a trace: half a millimetre of rain or half a centimetre of snow. */
const SOME = 0.5;
/** On a day at least this warm the feels-like shown is the highest, not the lowest (°C). */
const WARM = 20;
/** The least a tile's bars span, so quiet weather does not look wild: mm of water in 3 h, km/h, metres. */
const LEAST = { fall: 14, wind: 60, freezing: 2400 };

/** The sky over the pin at `ground` metres at step i, from the humidity by height as the Clouds layer reads it, over the model's own ground; null where there is no humidity. */
export function skyAtStep(s: PointSeries, i: number, ground: number, modelGround: number | null): { cover: number; inside: boolean } | null {
  const col = cloudColumn(s, i, modelGround);
  // A pin higher than the air read here (about 4 km): nothing is known of its sky, which is not a clear one.
  if (!col?.length || ground > Math.max(...col.map((l) => l.z))) return null;
  const decks = decksOf(col, ground);
  return { cover: skyCover(decks).total, inside: inCloud(decks, ground) };
}

export function skyForm(cover: number | null, up: boolean, falls: 'rain' | 'mixed' | 'snow' | null): Sky | null {
  if (falls) return falls;
  if (cover === null) return null;
  if (cover >= MOSTLY) return 'cloud';
  if (cover >= PARTLY) return up ? 'sun-cloud' : 'moon-cloud';
  return up ? 'sun' : 'moon';
}

/** What falls between two times. */
export interface Falls { rainMm: number; snowCm: number; snowMm: number; mixedMm: number }

export interface DaysInput {
  series: PointSeries;
  lat: number; lng: number;
  /** The ground at the pin (m). */
  ground: number;
  /** The forecast model's own ground there (m); null when it could not be read. */
  modelGround: number | null;
  now: Date;
  /** The time looked at: its day is the one chosen. */
  cursor: Date;
  /** The air and the feels-like at the pin, step by step. */
  air: { temp: readonly number[]; feels: readonly number[] };
  wind: PinWind;
  falls(from: Date, to: Date): Falls;
  /** The Precipitation layer's own bars, for their colours. */
  fallBars(from: Date, to: Date, hours: number): Bars | null;
  temperatureColour(c: number): string;
  windColour(kmh: number): string;
}

const finite = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);
const least = (v: readonly number[]) => Math.min(...v), most = (v: readonly number[]) => Math.max(...v);
const mean = (v: readonly number[]) => v.reduce((a, x) => a + x, 0) / v.length;

/** "3 PM". */
export const hourName = (t: Date): string => { const h = Math.round(formatHourOfDay(t)) % 24; return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`; };

export interface Day { start: Date; end: Date; from: Date; /** Where a tap moves the time: now for today, else midday. */ at: Date }

/** The place's day holding `t`; today counts from the hour it is now. */
export function dayOf(t: Date, now: Date): Day {
  const start = dayStart(t), end = dayStart(new Date(start.getTime() + 36 * H));
  const today = now >= start && now < end;
  return { start, end, from: today ? new Date(Math.max(start.getTime(), Math.floor(now.getTime() / H) * H)) : start, at: today ? now : new Date(start.getTime() + 12 * H) };
}

export function daysFrom(now: Date): Day[] {
  const out = [dayOf(now, now)];
  while (out.length < DAYS) out.push(dayOf(new Date(out.at(-1)!.end.getTime() + H), now));
  return out;
}

/** The snow or the rain, whichever is more water, and the other where it counts too; null for a dry day or a trace. */
export function mainFall(f: Falls): { kind: 'snow' | 'rain'; value: string; unit: string; text: string; other: string } | null {
  const snow = f.snowCm >= SOME, rain = f.rainMm >= SOME;
  if (!snow && !rain) return null;
  return snow && (!rain || f.snowMm >= f.rainMm)
    ? { kind: 'snow', value: formatCmNumber(f.snowCm), unit: unitLabel('snow'), text: formatCm(f.snowCm), other: rain ? `and ${formatMm(f.rainMm)} rain` : '' }
    : { kind: 'rain', value: formatMmNumber(f.rainMm), unit: unitLabel('rain'), text: formatMm(f.rainMm), other: snow ? `and ${formatCm(f.snowCm)} snow` : '' };
}

const sky = new WeakMap<PointSeries, Map<string, ReturnType<typeof skyAtStep>>>();
/** The sky at a step, worked out once: the card is drawn again with every hour. */
function skyAt(x: DaysInput, i: number) {
  let m = sky.get(x.series);
  if (!m) { m = new Map(); sky.set(x.series, m); }
  const key = `${i}|${x.ground}|${x.modelGround}`;
  let got = m.get(key);
  if (got === undefined) { got = skyAtStep(x.series, i, x.ground, x.modelGround); m.set(key, got); }
  return got;
}

/** The steps from one time up to another, both counted. */
const stepsIn = (x: DaysInput, from: Date, to: Date): number[] => x.series.times.flatMap((t, i) => (t >= from && t <= to ? [i] : []));
const isUp = (x: DaysInput, t: Date) => sunAltitude(t, x.lat, x.lng) > HORIZON;

/** The colour of a day's hardest three hours, as the Precipitation layer colours them. */
function hardest(x: DaysInput, d: Day): string | null {
  const bins = (x.fallBars(d.start, d.end, BAR)?.bins ?? []).filter((b) => b.hi > 0 && b.end > d.from);
  return bins.length ? bins.reduce((a, b) => (b.hi > a.hi ? b : a)).colorHi : null;
}

/** A day's picture: what falls while it is light, else how much of the light hours' sky is covered; the hours left when it is dark. */
function daySky(x: DaysInput, d: Day): Sky | null {
  const all = stepsIn(x, d.from, d.end), lit = all.filter((i) => isUp(x, x.series.times[i]!)), idx = lit.length ? lit : all;
  if (!idx.length) return null;
  const first = x.series.times[idx[0]!]!, fall = x.falls(new Date(Math.max(d.from.getTime(), first.getTime() - H)), x.series.times[idx.at(-1)!]!);
  const m = mainFall(fall), water = fall.rainMm + fall.snowMm;
  const cover = idx.flatMap((i) => skyAt(x, i)?.cover ?? []);
  return skyForm(cover.length ? mean(cover) : null, lit.length > 0, m ? (fall.mixedMm > water / 2 ? 'mixed' : m.kind) : null);
}

/** Whether the forecast has hours of a day, and where it ends within it ("to 10 AM"; empty for a whole day). */
function reachOf(x: DaysInput, d: Day): { known: boolean; until: string } {
  const whole = (d.end.getTime() - d.from.getTime()) / H, reach = hoursKnown(x.series.times, (i) => finite(x.air.temp[i]), d.from.getTime(), whole);
  return { known: reach > 0, until: reach > 0 && reach < whole ? `to ${hourName(new Date(d.from.getTime() + reach * H))}` : '' };
}

/** The strip of days. A day the forecast does not reach has no numbers. */
export function daysCard(x: DaysInput): DaysCard {
  return {
    kind: 'days',
    days: daysFrom(x.now).map((d) => {
      const temps = stepsIn(x, d.from, d.end).map((i) => x.air.temp[i]!).filter(finite);
      const label = formatDayLabel(d.at, x.now), { known, until } = reachOf(x, d), fall = known ? mainFall(x.falls(d.from, d.end)) : null;
      const chosen = x.cursor >= d.start && x.cursor < d.end;
      return {
        at: d.at, name: label.split(' ')[0]!, current: chosen, sky: known && !until ? daySky(x, d) : null, until,
        hi: known ? formatDegrees(most(temps), false) : '–', lo: known ? formatDegrees(least(temps), false) : '',
        fall: fall ? { text: fall.text, color: hardest(x, d) ?? '' } : null, dry: known ? '0' : '',
      };
    }),
  };
}

/** The five tiles with bars, for the day of the time looked at. */
export function weatherTiles(x: DaysInput): Tile[] {
  const s = x.series, d = dayOf(x.cursor, x.now), days = daysFrom(x.now);
  const week = stepsIn(x, new Date(Math.min(days[0]!.start.getTime(), d.start.getTime())), days.at(-1)!.end), day = stepsIn(x, d.from, d.end);
  const freezing = levels(s);
  const over = (idx: readonly number[], v: readonly (number | null | undefined)[]) => idx.map((i) => v[i]).filter(finite);
  // Each bar's hours: the steps after its start, up to its end.
  const slots: { from: Date; to: Date; idx: number[] }[] = [];
  for (let t = d.start.getTime(); t < d.end.getTime(); t += BAR * H) slots.push({ from: new Date(t), to: new Date(t + BAR * H), idx: s.times.flatMap((q, i) => (q.getTime() > t && q.getTime() <= t + BAR * H ? [i] : [])) });
  const strip = (value: (k: number) => number | null, colour: (v: number) => string, lo: number, hi: number): Tile['strip'] =>
    slots.map((b, k) => { const v = value(k); return { size: v === null ? 0 : Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1))), color: v === null ? '' : colour(v), past: b.to <= x.now }; });
  const averages = (v: readonly (number | null)[]) => (k: number) => { const got = over(slots[k]!.idx, v); return got.length ? mean(got) : null; };
  const none = { value: '–', unit: '', note: 'No forecast' };
  const out: Tile[] = [];

  const temps = over(day, x.air.temp), feels = over(day, x.air.feels), warmth = over(week, x.air.temp);
  const lo = temps.length ? formatDegrees(least(temps), false) : '', hi = temps.length ? formatDegrees(most(temps), false) : '';
  out.push({
    layer: 'temperature', title: 'Temperature',
    ...(temps.length ? { value: lo === hi ? hi : `${lo} to ${hi}`, unit: '', note: feels.length ? `Feels ${formatDegrees(most(temps) >= WARM ? most(feels) : least(feels), false)}` : '' } : none),
    strip: strip(averages(x.air.temp), x.temperatureColour, warmth.length ? least(warmth) - 2.5 : 0, warmth.length ? most(warmth) + 0.5 : 1),
  });

  const falls = x.falls(d.from, d.end), fall = mainFall(falls), bins = x.fallBars(d.start, d.end, BAR)?.bins ?? [];
  const wettest = Math.max(LEAST.fall, ...(x.fallBars(days[0]!.start, days.at(-1)!.end, BAR)?.bins ?? []).map((b) => b.hi).filter(finite));
  const wet = (k: number) => { const b = bins.find((q) => q.start.getTime() === slots[k]!.from.getTime()); return b && finite(b.hi) ? b : null; };
  const starts = fall ? slots.find((b, k) => b.to > d.from && (wet(k)?.hi ?? 0) > 0) : undefined;
  const kind = fall?.kind === 'snow' ? 'Snow' : 'Rain';
  out.push({
    layer: 'precipitation', title: 'Rain and snow',
    ...(!temps.length ? none : fall ? { value: fall.value, unit: fall.unit, note: fall.other || (starts && starts.from > d.from ? `${kind} from ${hourName(starts.from)}` : kind) } : { value: '0', unit: unitLabel('rain'), note: `${falls.rainMm + falls.snowMm < PRECIP_CUTOFF ? 'Dry' : falls.snowMm > falls.rainMm ? 'A trace of snow' : 'A trace of rain'} ${reachOf(x, d).until}`.trim() }),
    strip: slots.map((b, k) => { const w = wet(k); return { size: w ? Math.min(1, w.hi / wettest) : 0, color: w && w.hi > 0 ? w.colorHi : '', past: b.to <= x.now }; }),
  });

  const blows = day.filter((i) => finite(x.wind.speed[i])), gusts = over(day, x.wind.gust);
  const top = blows.length ? blows.reduce((a, i) => (x.wind.speed[i]! > x.wind.speed[a]! ? i : a)) : -1;
  const from = top >= 0 && finite(x.wind.dir[top]) ? compass(x.wind.dir[top]!) : '';
  out.push({
    layer: 'wind', title: 'Wind',
    ...(top < 0 ? none : { value: formatSpeed(x.wind.speed[top]!, false), unit: unitLabel('speed'), note: [gusts.length ? `Gust ${formatSpeed(most(gusts), false)}` : '', from].filter(Boolean).join(', ') }),
    strip: strip(averages(x.wind.speed), x.windColour, 0, Math.max(LEAST.wind, ...over(week, x.wind.speed))),
  });

  const heights = over(day, freezing).map((z) => Math.max(0, z)), low = heights.length ? least(heights) : 0, high = heights.length ? most(heights) : 0;
  const whole = d.from <= d.start ? 'All day' : 'Stays';
  out.push({
    // The freezing level is on the Temperature layer.
    layer: 'temperature', title: 'Freezing level',
    ...(heights.length ? { value: round50(low), unit: unitLabel('elevation'), note: high === 0 ? 'Freezing down to sea level' : high < x.ground ? `${whole} below you` : low > x.ground ? `${whole} above you` : `Up to ${round50(high)} ${unitLabel('elevation')}` } : none),
    // The colours of a little above and a little below zero.
    strip: strip(averages(freezing.map((z) => (finite(z) ? Math.max(0, z) : null))), (z) => x.temperatureColour(z > x.ground ? 3 : -5), 0, Math.max(LEAST.freezing, ...over(week, freezing))),
  });

  const skies = day.flatMap((i) => { const v = skyAt(x, i); return v ? [{ ...v, up: isUp(x, s.times[i]!) }] : []; });
  const light = skies.filter((v) => v.up), cover = (light.length ? light : skies).map((v) => v.cover), inside = skies.length ? skies.filter((v) => v.inside).length / skies.length : 0;
  out.push({
    layer: 'clouds', title: 'Clouds',
    ...(cover.length ? { value: formatPercent(mean(cover) * 100).replace(/\s*%$/, ''), unit: '%', note: inside > 0.66 ? 'You are in cloud' : inside > 0.15 ? 'In cloud at times' : 'Not in cloud' } : none),
    strip: strip((k) => { const got = slots[k]!.idx.flatMap((i) => skyAt(x, i)?.cover ?? []); return got.length ? mean(got) : null; }, (v) => (v >= MOSTLY ? CLOUD_COLORS.high : CLOUD_COLORS.mid), 0, 1),
  });
  return out;
}

const round50 = (z: number) => formatElevationNumber(Math.round(z / 50) * 50);
const freeze = new WeakMap<PointSeries, (number | null)[]>();
function levels(s: PointSeries): (number | null)[] {
  let v = freeze.get(s);
  if (!v) { v = freezingLevels(s); freeze.set(s, v); }
  return v;
}
