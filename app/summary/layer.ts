// The Summary layer (Kaden, Dec 15 2026): everything at the pin in one card.
// Seven days to choose from, then what each layer says about the one chosen
// (Kaden, Dec 31 2026: "Days, then layers"; the numbers are worked out in
// app/summary/days.ts). No map colours of its own.
//
// The numbers are other layers' own, so this lives with the app's parts (which
// hold every layer), not in layers/: a layer never imports another.
import type { Card, DetailContext, LayerSlots, MethodPart, PinData } from '../../layers/contract';
import { sunDay } from '../../core/sun/astro';
import { waveState } from '../../core/waves/state';
import { riversState } from '../../core/rivers/state';
import { snowState } from '../../core/snow/state';
import { formatClock, formatDayLabel, formatDegrees, formatSpeed, unitLabel } from '../../core/units/format';
import { fallsAtPin } from '../../layers/precipitation';
import { color as temperatureColour, pinValues } from '../../layers/temperature';
import { color as windColour, pinWind } from '../../layers/wind';
import { depthOver } from '../../layers/snow';
import { tideBetween } from '../../layers/tide';
import { dayOf, daysCard, mainFall, weatherTiles, type DaysInput, type TilesCard } from './days';
import { summaryGround, summaryPin, summaryPlace, summaryStatus } from './wiring';

export const SUMMARY_ID = 'summary';

/** The layers it reads. */
const READS = ['temperature', 'precipitation', 'wind', 'clouds', 'sun', 'avalanche', 'air-quality', 'snow', 'tide', 'waves', 'rivers'] as const;

const R = String.raw;

/** "How it's calculated" for the Summary: a day's highest, lowest and total; each hour's value is its layer's. */
const SUMMARY_METHOD: readonly MethodPart[] = [
  {
    title: 'A day’s numbers',
    equations: [R`P = \sum_{t \in \text{day}} p_{t}`, R`T_{\text{hi}} = \max_{t \in \text{day}} T_{t}`],
    terms: [
      { symbol: 'p_{t}', meaning: 'Each hour’s rain and melted snow at the pin, from the Precipitation layer' },
      { symbol: 'T_{t}', meaning: 'Each hour’s temperature at the pin’s height, from the Temperature layer; the lowest is taken the same way' },
    ],
    note: 'Today counts from the hour it is now to midnight. Snow or rain is shown, whichever is more water. The wind is the day’s strongest hour, with its strongest gust. The freezing level is the day’s lowest. The feels-like is the day’s lowest, or its highest on a day of 20 °C or more.',
  },
  {
    title: 'The sky over a day',
    equations: [R`C = 1 - \prod_{k} (1 - c_{k})`],
    terms: [
      { symbol: 'C', meaning: 'Share of the sky covered in an hour; the day’s is the average of its light hours' },
      { symbol: 'c_{k}', meaning: 'Cover of each cloud over the pin, from the model’s humidity by height, as the Clouds layer reads it' },
    ],
    note: 'A cloud beside the sun from 32% covered, a cloud alone from 88%. Where something falls while it is light, the day shows that instead. Only the air up to about 4 km is read here, so thin high cloud is left out; the Clouds layer has it.',
  },
  {
    title: 'The bars',
    equations: [R`x_{\text{Summary}} = x_{\text{layer}}`],
    terms: [{ symbol: 'x', meaning: 'Each bar is three hours of the layer’s own values, in its own colours; hours gone by are pale' }],
    note: 'Open a layer’s own How it’s calculated for its equations.',
  },
];

export interface SummaryDeps {
  layers(): readonly LayerSlots[];
  settingsFor(l: LayerSlots): Record<string, string | boolean>;
}

const H = 3_600_000;

export function summaryLayer(deps: SummaryDeps): LayerSlots {
  const byId = (id: string) => deps.layers().find((l) => l.id === id);
  const settingsOf = (id: string) => { const l = byId(id); return l ? deps.settingsFor(l) : {}; };
  /** The step of the time looked at; −1 where the pin's forecast has none. */
  const stepNow = (pin: PinData, t: Date | null) => (pin.series && t ? pin.series.times.findIndex((x) => x.getTime() === t.getTime()) : -1);

  /** What the days are made from; null while it is still coming. */
  function input(cursor: Date, now: Date): DaysInput | null {
    const pin = summaryPin(), place = summaryPlace(), series = pin.series;
    const air = pinValues(pin, settingsOf('temperature')), wind = pinWind(pin), rain = byId('precipitation');
    if (!series || !place || !air || !wind || pin.ground === null) return null;
    return {
      series, lat: place.lat, lng: place.lng, ground: Math.max(0, pin.elevation ?? 0), modelGround: summaryGround(series), now, cursor, air, wind,
      falls: (from, to) => fallsAtPin(pin, from, to, settingsOf('precipitation')),
      fallBars: (from, to, hours) => rain?.bars?.(pin, from, to, hours, settingsOf('precipitation')) ?? null,
      temperatureColour, windColour,
    };
  }

  /** The days, or why there are none yet. */
  function days(ctx: DetailContext): Card {
    const status = summaryStatus(byId('temperature')!), x = input(ctx.cursor, ctx.now);
    return status || !x ? { kind: 'status', icon: 'info', text: status || 'Loading the pin’s forecast…' } : daysCard(x);
  }

  /** The day's sun, air, and the snow, tide, waves and river where the pin has them. */
  function small(ctx: DetailContext): TilesCard['small'] {
    const place = summaryPlace(), pin = summaryPin(), day = dayOf(ctx.cursor, ctx.now), out: TilesCard['small'] = [];
    if (!place) return out;
    const { rise, set } = sunDay(day.start, place.lat, place.lng), short = (t: Date) => formatClock(t).replace(/\s*[AP]M$/i, '');
    const highest = (id: string, hours: number) => (byId(id)?.bars?.(pin, day.start, day.end, hours, settingsOf(id))?.bins ?? []).filter((b) => Number.isFinite(b.hi) && b.end > day.from).reduce<{ hi: number; label: string } | null>((a, b) => (a && a.hi >= b.hi ? a : b), null);
    const uv = highest('sun', 3);
    out.push({ layer: 'sun', title: uv ? `Sun, top UV ${uv.label || '0'}` : 'Sun', value: rise && set ? `${short(rise)} to ${short(set)}` : '–' });
    const index = byId('air-quality')?.facts?.(pin, -1, day.start, day.end, settingsOf('air-quality')).find((f) => f.label === 'AQHI' || f.label === 'AQI');
    out.push({ layer: 'air-quality', title: 'Air quality', value: index && index.value !== '–' ? index.value.replace(' · ', ', ') : ctx.cursor > ctx.now ? 'Not forecast yet' : 'No reading' });
    const near = (p: { lat: number; lon: number } | null | undefined) => Boolean(p && Math.abs(p.lat - place.lat) < 1e-4 && Math.abs(p.lon - place.lng) < 1e-4);
    const depth = near(snowState().pin) ? depthOver(pin, day.from, day.end) : null;
    // Under half a centimetre there is no snow to speak of.
    if (depth && depth.cm >= 0.5) out.push({ layer: 'snow', title: 'Snow depth', value: `${depth.depth} ${depth.unit}, ${depth.change}` });
    const tide = tideBetween(day.start, day.end);
    if (tide) out.push({ layer: 'tide', title: 'Tide', value: `${tide.low} to ${tide.high} ${tide.unit}` });
    const wave = ['sea', 'inlet', 'lake'].includes(waveState().water ?? '') ? highest('waves', 3) : null;
    if (wave) out.push({ layer: 'waves', title: 'Waves', value: wave.label === '0' ? 'Almost flat' : `Up to ${wave.label} ${unitLabel('elevation')}` });
    const river = riversState(), gauge = near(river.pin) && river.pin?.gauge != null ? byId('rivers')?.hero?.(pin, -1, settingsOf('rivers')) : null;
    if (gauge && gauge.value !== '–') out.push({ layer: 'rivers', title: 'River', value: `${gauge.value} ${gauge.unit}` });
    return out;
  }

  /** The avalanche danger for the day, as issued; in words where there is none. */
  function danger(ctx: DetailContext): TilesCard['danger'] {
    const avy = byId('avalanche'), day = dayOf(ctx.cursor, ctx.now), midday = new Date(day.start.getTime() + 12 * H);
    const of = { ...ctx, cursor: midday, settings: settingsOf('avalanche') }, table = avy?.peek?.(of) ?? null, none = { layer: 'avalanche', bands: [] };
    if (table?.kind !== 'danger-table') { const said = avy?.details(of)[0]; return { ...none, note: said?.kind === 'status' ? said.text : 'No forecast here' }; }
    const k = table.days.findIndex((d) => d.from && d.from <= midday && midday.getTime() < d.from.getTime() + 24 * H);
    if (k < 0) return { ...none, note: `${midday > ctx.now ? 'Not issued yet' : 'No rating'} for ${formatDayLabel(midday, ctx.now).split(' ')[0]}` };
    return { ...none, bands: table.rows.map((r) => { const c = r.cells[k]!; return { band: r.band, text: c.text === '–' ? c.name : `${c.text} ${c.name}`, color: c.color, ink: c.ink }; }), note: table.note ?? '' };
  }

  return {
    id: SUMMARY_ID,
    title: 'Summary',
    menu: { group: 'overview', place: 2 },
    // The layer menu's tile wears the Summary ring (tokens: data.layerChips.summary).
    swatches: [],
    pinNeeds: [],
    saveNeeds: [],
    combines: true,
    stationReading: 'any',
    ownData: true,
    picksModel: true,
    daily: 'date',
    chartLabel: 'Seven days: the sky, the highest and lowest temperature, and the rain or snow of each.',
    legend: (doc) => doc.createElement('div'),
    // The pin's label on the map: the temperature, what falls in the next 24 hours, and the wind.
    readout: () => {
      const pin = summaryPin(), t = currentCursor(), i = stepNow(pin, t);
      const air = pinValues(pin, settingsOf('temperature')), wind = pinWind(pin);
      if (!t || i < 0 || !air || !wind || pin.ground === null) return { value: '…' };
      const fall = mainFall(fallsAtPin(pin, t, new Date(t.getTime() + 24 * H), settingsOf('precipitation')));
      return { value: `${formatDegrees(air.temp[i]!, false)} · ${fall?.text ?? `0 ${unitLabel('rain')}`} · ${formatSpeed(wind.speed[i]!)}` };
    },
    hero: () => null,
    facts: () => [],
    peek: days,
    summary: () => ({ kind: 'whole', lines: [], label: '' }),
    drawChart: (ctx) => ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height),
    details: (ctx) => {
      const x = summaryStatus(byId('temperature')!) ? null : input(ctx.cursor, ctx.now);
      return x ? [{ kind: 'day-tiles', tiles: weatherTiles(x), small: small(ctx), danger: danger(ctx) }] : [];
    },
    inView: () => null,
    footer: () => [],
    settings: [],
    method: SUMMARY_METHOD,
    // Every number is its layer's own, so its sources are theirs.
    get methodSources() {
      return [...new Set(READS.flatMap((id) => byId(id)?.methodSources ?? []))];
    },
    settingsNote: 'The Summary shows a day at the pin, each number from its own layer: temperature, rain and snow, wind, freezing level, clouds, sun, air, and the avalanche danger as issued. Snow depth, tides, waves and rivers join where the pin has them. Their settings are the layers’ own.',
  };
}

/** The cursor's time, set by the app as for the other layers that read their own data. */
let cursorTime: Date | null = null;
export function setSummaryCursor(t: Date | null): void { cursorTime = t; }
const currentCursor = () => cursorTime;
