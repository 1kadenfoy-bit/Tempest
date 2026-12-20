// The feels-like card (Kaden, Dec 20, 2026): the picked model's feels-like
// as Air + Wind + Humidity + Sky, the model picker beside the card's title,
// and for IREQ and HSDA a Standing / Walking / Active row: the clothing each
// needs in the cold, the sweat each loses in the heat.
import { rampColor } from '../../core/color/ramp';
import { ACTIVITIES, FEELS_MODELS, MODEL_INFO, OUTFITS, cloFor, feelsParts, heatFor, outfitFor, type Activity, type FeelsInput, type FeelsModel } from '../../core/temperature/feels/models';
import { formatDegrees, formatTemp, tempValue } from '../../core/units/format';
import type { Card, Setting } from '../contract';
import { temperatureRamp } from './fill';

export const FEELS_KEY = 'feels';

export const feelsSetting: Setting = {
  key: FEELS_KEY, title: 'FEELS-LIKE MODEL', kind: 'segmented', default: 'simple',
  options: FEELS_MODELS.map((m) => ({ value: m, label: MODEL_INFO[m].label })),
};

export function feelsModelOf(settings: Record<string, string | boolean>): FeelsModel {
  const m = settings[FEELS_KEY];
  return typeof m === 'string' && (FEELS_MODELS as readonly string[]).includes(m) ? (m as FeelsModel) : 'simple';
}

const ramp = temperatureRamp();
const rgba = (c: number) => { const [r, g, b] = rampColor(ramp, c); return `rgba(${r},${g},${b},1)`; };
const MINUS = '−';

/**
 * Whole-degree parts that add up to the rounded total: each part rounded, and
 * what rounding loses or gains given to the largest part.
 */
export function roundedParts(total: number, air: number, parts: (number | null)[]): (number | null)[] {
  const scale = tempValue(1) - tempValue(0);
  const want = Math.round(tempValue(total)) - Math.round(tempValue(air));
  const raw = parts.map((p) => (p === null ? null : p * scale));
  const out = raw.map((p) => (p === null ? null : Math.round(p)));
  const off = want - out.reduce<number>((a, p) => a + (p ?? 0), 0);
  if (off !== 0) {
    let big = -1;
    raw.forEach((p, k) => { if (p !== null && (big < 0 || Math.abs(p) > Math.abs(raw[big]!))) big = k; });
    if (big >= 0) out[big] = out[big]! + off;
  }
  return out;
}
const signed = (n: number | null) => (n === null ? '–' : n === 0 ? '0°' : `${n > 0 ? '+' : MINUS}${Math.abs(n)}°`);

const picker = (model: FeelsModel) => ({
  key: FEELS_KEY,
  title: 'Feels-like model',
  value: model,
  label: MODEL_INFO[model].label,
  options: FEELS_MODELS.map((m) => ({ value: m, label: MODEL_INFO[m].label, note: `${MODEL_INFO[m].about} · ${MODEL_INFO[m].range}` })),
  note: 'Feels like = Air + Wind + Humidity + Sky for every model. IREQ and HSDA also show Standing, Walking and Active.',
});

const OTHER: Record<FeelsModel, string> = {
  simple: '',
  utci: '',
  ireq: 'Pick HSDA or UTCI for warmer air.',
  hsda: 'Pick IREQ or UTCI for the cold.',
};

const clo = (x: number) => (Math.max(0, x)).toFixed(1);

function activityRow(model: FeelsModel, x: FeelsInput): Extract<Card, { kind: 'sum' }>['activity'] {
  const acts = Object.keys(ACTIVITIES) as Activity[];
  if (model === 'ireq') {
    return {
      cells: acts.map((a) => { const c = cloFor(x, a); return { label: ACTIVITIES[a].label, value: clo(c), unit: 'clo', note: outfitFor(c) }; }),
      foot: 'Clothing for comfort',
      info: {
        label: 'What is clo?', title: 'What is clo?', caption: 'Clothing warmth',
        rows: OUTFITS.map((o) => ({ label: o.text, value: `${o.clo.toFixed(1)} clo` })),
        note: 'Clo measures how well clothing keeps warmth in: 1 clo is a business suit. Measured on heated manikins (Nomoto and others). IREQ assumes the outer layer stops the wind.',
      },
    };
  }
  if (model === 'hsda') {
    return {
      cells: acts.map((a) => {
        const h = heatFor(x, a);
        return { label: ACTIVITIES[a].label, value: h.sweat.toFixed(1), unit: 'L/h', note: h.core >= 38 ? `sweat · core ${tempValue(h.core).toFixed(1)}°` : 'sweat' };
      }),
      foot: 'Sweat in shorts and a t-shirt',
      info: {
        label: 'About sweat', title: 'About sweat', caption: 'HSDA, US Army',
        rows: [
          { label: 'Under 0.5 L/h', value: 'Drink as you go' },
          { label: '0.5 to 1 L/h', value: 'About a litre an hour' },
          { label: 'Core over 38.5°', value: 'Slow down, find shade' },
        ],
        note: 'Sweat an hour and where the core temperature levels off, for a person used to the heat, in shorts and a t-shirt, from the US Army’s Heat Strain Decision Aid (USARIEM).',
      },
    };
  }
  return undefined;
}

/** The FEELS LIKE card at one step. */
export function feelsCard(model: FeelsModel, x: FeelsInput | null): Card | null {
  if (!x) return null;
  const parts = feelsParts(model, x);
  if (!parts) {
    const info = MODEL_INFO[model];
    return {
      kind: 'sum', title: 'FEELS LIKE', picker: picker(model),
      message: `${info.label} works ${info.range === '10° and below' ? 'at 10 °C and colder' : 'from 10 to 50 °C'}. It is ${formatTemp(x.t)} here. ${OTHER[model]}`,
    };
  }
  const [w, h, s] = roundedParts(parts.total, parts.air, [parts.wind, parts.humidity, parts.sky]);
  return {
    kind: 'sum', title: 'FEELS LIKE', picker: picker(model),
    total: { label: 'Feels like', text: formatDegrees(parts.total, false), color: rgba(parts.total) },
    base: { label: 'Air', text: formatDegrees(parts.air, false), color: rgba(parts.air) },
    factors: [{ label: 'Wind', text: signed(w!) }, { label: 'Humidity', text: signed(h!) }, { label: 'Sky', text: signed(s ?? null) }],
    activity: activityRow(model, x),
  };
}
