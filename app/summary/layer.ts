// The Summary layer (Kaden, Dec 15 2026, Rounds 7–9): everything at the pin
// in one card. Three big numbers (temperature, what falls in the next 24
// hours, wind), then one picture of the sky, temperature, freezing level, rain
// and snow, wind and avalanche danger on one time line (Kaden, Dec 24 2026:
// the first of five designs; app/summary/picture.ts), and the day's sun, UV and
// air. No map colours of its own.
//
// The numbers are other layers' own slots, so this lives with the app's parts
// (which hold every layer), not in layers/: a layer never imports another.
import type { Card, DetailContext, Hero, LayerSlots, MethodPart, PinData } from '../../layers/contract';
import { sunDay } from '../../core/sun/astro';
import { dayStart } from '../../core/time/window';
import { formatClock, formatHourOfDay, unitLabel } from '../../core/units/format';
import { pictureCard } from './picture';
import { summaryGround, summaryPin, summaryPlace, summaryStatus } from './wiring';

export const SUMMARY_ID = 'summary';

/** The three big numbers, in this order. */
const TRIO = ['temperature', 'precipitation', 'wind'] as const;
/** The other layers it reads. */
const ALSO = ['clouds', 'sun', 'avalanche', 'air-quality'] as const;

const R = String.raw;

/** "How it's calculated" for the Summary: nothing of its own beyond the 24-hour total; each section is its layer's. */
const SUMMARY_METHOD: readonly MethodPart[] = [
  {
    title: 'Precipitation, next 24 hours',
    equations: [R`P_{24} = \sum_{t = t_{0}}^{t_{0} + 23\,\text{h}} p_{t}`],
    terms: [
      { symbol: 'p_{t}', meaning: 'Each hour’s rain and melted snow at the pin, from the Precipitation layer' },
      { symbol: 't_{0}', meaning: 'The time shown on the time bar' },
    ],
    note: 'Where snow falls, the big number is the snow in centimetres (the Precipitation layer’s snow ratio); otherwise the rain in millimetres. Under it is the first hour with something in it.',
  },
  {
    title: 'The sky over each bar',
    equations: [R`C = 1 - \prod_{k} (1 - c_{k})`],
    terms: [
      { symbol: 'C', meaning: 'Share of the sky covered, in the bar’s middle hour' },
      { symbol: 'c_{k}', meaning: 'Cover of each cloud over the pin, from the model’s humidity by height, as the Clouds layer reads it' },
    ],
    note: 'A cloud beside the sun or the moon from 32% covered, a cloud alone from 88%. Where something falls, the bar shows that instead. Only the air up to about 4 km is read here, so thin high cloud is left out; the Clouds layer has it.',
  },
  {
    title: 'Everything else',
    equations: [R`x_{\text{Summary}} = x_{\text{layer}}`],
    terms: [{ symbol: 'x', meaning: 'Each big number and section: the same value, method and chart as its own layer' }],
    note: 'Open a layer’s own How it’s calculated for its equations.',
  },
];

export interface SummaryDeps {
  layers(): readonly LayerSlots[];
  settingsFor(l: LayerSlots): Record<string, string | boolean>;
}

/** "3 PM". */
const hourName = (t: Date) => { const h = Math.round(formatHourOfDay(t)) % 24; return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`; };

/** The first number in a phrase and what follows it ("37 cm · 2 mm" → 37, "cm"). */
function split(text: string): { value: string; unit: string } {
  const m = /^([−+-]?[\d.,]+)\s*([^·]*)/.exec(text);
  return m ? { value: m[1]!, unit: m[2]!.trim() } : { value: text, unit: '' };
}

export function summaryLayer(deps: SummaryDeps): LayerSlots {
  const byId = (id: string) => deps.layers().find((l) => l.id === id);
  const pinNow = (): { pin: PinData; i: number } => {
    const pin = summaryPin();
    const t = currentCursor();
    const i = pin.series && t ? pin.series.times.findIndex((x) => x.getTime() === t.getTime()) : -1;
    return { pin, i };
  };

  function heroOf(id: string, pin: PinData, i: number): Hero | null {
    const l = byId(id);
    if (!l) return null;
    return l.hero?.(pin, i, deps.settingsFor(l)) ?? null;
  }

  function trio(): Hero | null {
    const { pin, i } = pinNow();
    if (!pin.series || i < 0 || pin.ground === null) return null;
    const cells: NonNullable<Hero['trio']> = [];
    for (const id of TRIO) {
      const l = byId(id);
      if (!l) continue;
      if (id === 'precipitation') {
        // What falls in the next 24 hours, and when it starts (Kaden, Dec 24 2026; the freezing level has its own lane in the picture).
        const next = l.facts?.(pin, i, pin.series.times[0]!, pin.series.times[0]!, deps.settingsFor(l)).find((f) => f.label === 'Next 24 h')?.value ?? '–';
        const n = next === 'Dry' ? { value: '0', unit: 'mm' } : split(next);
        cells.push({ label: 'Next 24 h', value: n.value, unit: n.unit, chip: next === 'Dry' ? undefined : firstFall(pin, i) });
        continue;
      }
      const h = heroOf(id, pin, i);
      cells.push({ label: l.title, value: h?.value ?? '–', unit: h?.unit ?? '', chip: h?.chip });
    }
    return { value: '', unit: '', trio: cells };
  }

  /** What falls at step k, from the Precipitation layer's own words. */
  function fallsAt(pin: PinData, k: number): { form: 'rain' | 'mixed' | 'snow'; name: string; color: string } | null {
    const chip = heroOf('precipitation', pin, k)?.chip;
    const form = ({ Rain: 'rain', Mixed: 'mixed', Snow: 'snow' } as const)[chip?.text ?? ''];
    return chip && form ? { form, name: chip.text, color: chip.color } : null;
  }

  /** "Rain from 3 PM": the first hour of the next 24 with something in it. */
  function firstFall(pin: PinData, i: number): { text: string; color: string } | undefined {
    const times = pin.series!.times, until = times[i]!.getTime() + 24 * 3_600_000;
    for (let k = i; k < times.length && times[k]!.getTime() <= until; k++) {
      const f = fallsAt(pin, k);
      if (f) return { text: k === i ? `${f.name} now` : `${f.name} from ${hourName(times[k]!)}`, color: f.color };
    }
    return undefined;
  }

  /** The picture, or why there is none yet. */
  function picture(ctx: DetailContext): Card {
    const { pin, i } = pinNow(), place = summaryPlace(), t = byId('temperature')!;
    const status = summaryStatus(t);
    if (status || !pin.series || !place) return { kind: 'status', icon: 'info', text: status || 'Loading the pin’s forecast…' };
    const binHours = ctx.binHours ?? 3;
    const barsOf = (id: string) => { const l = byId(id); return l?.bars?.(pin, ctx.start, ctx.end, binHours, deps.settingsFor(l)) ?? null; };
    const avy = byId('avalanche'), danger = avy?.peek?.({ ...ctx, pin, index: i, settings: deps.settingsFor(avy) }) ?? null;
    return pictureCard({
      series: pin.series, lat: place.lat, lng: place.lng, ground: Math.max(0, pin.elevation ?? 0), modelGround: summaryGround(pin.series),
      start: ctx.start, end: ctx.end, cursor: ctx.cursor, now: ctx.now, binHours,
      temperature: barsOf('temperature'), precipitation: barsOf('precipitation'), wind: barsOf('wind'),
      fallsAt: (k) => fallsAt(pin, k)?.form ?? null,
      danger: danger?.kind === 'danger-table' ? danger : null,
      units: { temperature: unitLabel('temp'), precipitation: `${unitLabel('rain')} · ${unitLabel('snow')}`, wind: unitLabel('speed') },
    });
  }

  /** The day's sun, UV and air, under the picture. */
  function today(ctx: DetailContext): Card | null {
    const place = summaryPlace();
    if (!place) return null;
    const day = dayStart(ctx.cursor), { rise, set } = sunDay(day, place.lat, place.lng);
    const { pin, i } = pinNow(), uvLayer = byId('sun'), air = byId('air-quality');
    const uv = uvLayer?.bars?.(pin, day, new Date(day.getTime() + 24 * 3_600_000), 3, deps.settingsFor(uvLayer))?.bins.filter((b) => Number.isFinite(b.hi)) ?? [];
    const most = uv.length ? uv.reduce((a, b) => (b.hi > a.hi ? b : a)) : null;
    // "2 · Low risk": the number, and what ECCC calls it under it.
    const index = air?.facts?.(pin, i, ctx.start, ctx.end, deps.settingsFor(air)).find((f) => f.label === 'AQHI' || f.label === 'AQI');
    const [aqhi, risk] = (index?.value ?? '–').split(' · ');
    return {
      kind: 'stats', title: 'Sun and air', stats: [
        { label: 'Sunrise', value: rise ? formatClock(rise) : '–' },
        { label: 'Sunset', value: set ? formatClock(set) : '–' },
        { label: 'Top UV', value: most ? most.label || '0' : '–' },
        { label: index?.label ?? 'AQHI', value: aqhi ?? '–', sub: risk },
      ],
    };
  }

  return {
    id: SUMMARY_ID,
    title: 'Summary',
    // The layer menu's tile wears the Summary ring (tokens: data.layerChips.summary).
    swatches: [],
    pinNeeds: [],
    saveNeeds: [],
    combines: true,
    stationReading: 'any',
    ownData: true,
    chartLabel: 'The sky, temperature, freezing level, rain and snow, wind and avalanche danger on one time line.',
    legend: (doc) => doc.createElement('div'),
    readout: () => {
      const h = trio();
      if (!h?.trio) return { value: '…' };
      // The pin's label on the map: its three values.
      return { value: h.trio.map((x) => `${x.value}${x.unit === '°C' ? '°' : ` ${x.unit}`}`).join(' · ') };
    },
    hero: () => trio(),
    facts: () => [],
    peek: (ctx) => picture(ctx),
    summary: () => ({ kind: 'whole', lines: [], label: '' }),
    drawChart: (ctx) => ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height),
    details: (ctx) => [today(ctx)].filter((c): c is Card => Boolean(c)),
    inView: () => null,
    footer: () => [],
    settings: [],
    method: SUMMARY_METHOD,
    // Every number is its layer's own, so its sources are theirs.
    get methodSources() {
      return [...new Set([...TRIO, ...ALSO].flatMap((id) => byId(id)?.methodSources ?? []))];
    },
    settingsNote: 'The Summary shows temperature, precipitation, wind, the freezing level, the avalanche danger as issued, the sun and the air at the pin, each from its own layer. Their settings are the layers’ own.',
  };
}

/** The cursor's time, set by the app as for the other layers that read their own data. */
let cursorTime: Date | null = null;
export function setSummaryCursor(t: Date | null): void { cursorTime = t; }
const currentCursor = () => cursorTime;
