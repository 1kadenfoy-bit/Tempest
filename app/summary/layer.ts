// The Summary layer (Kaden, Dec 15 2026, Rounds 7–9): everything at the pin
// in one card, in place of the press-and-hold summary window. Three big
// numbers (temperature, precipitation with the freezing level under it, wind),
// then a section per layer drawn by that layer itself: its value now over its
// own bar chart (Avalanche: its danger table). No chart and no map colours of
// its own; the map is the grey base map with the pin.
//
// The sections are other layers' own slots, so this lives with the app's parts
// (which hold every layer), not in layers/: a layer never imports another.
import type { Card, DetailContext, Hero, LayerSlots, MethodPart, PinData, Readout } from '../../layers/contract';
import { summaryPin, summaryShownLayers, summaryStatus } from './wiring';

export const SUMMARY_ID = 'summary';

/** The three big numbers, in this order. */
const TRIO = ['temperature', 'precipitation', 'wind'] as const;
/** Card down: wind. Card up adds the rest, in the board's order. */
const PEEK = 'wind';
const SECTIONS = ['precipitation', 'sun', 'avalanche', 'air-quality'] as const;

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
    note: 'Where snow falls, the big number is the snow in centimetres (the Precipitation layer’s snow ratio); otherwise the rain in millimetres. The freezing level under it is the Temperature layer’s, at the time shown.',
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
    if (!pin.series || i < 0) return null;
    const cells: NonNullable<Hero['trio']> = [];
    for (const id of TRIO) {
      const l = byId(id);
      if (!l) continue;
      if (id === 'precipitation') {
        // What falls in the next 24 hours, with the freezing level under it (Kaden, Dec 15 2026, Round 9).
        const next = l.facts?.(pin, i, pin.series.times[0]!, pin.series.times[0]!, deps.settingsFor(l)).find((f) => f.label === 'Next 24 h')?.value ?? '–';
        const freezing = byId('temperature')?.facts?.(pin, i, pin.series.times[0]!, pin.series.times[0]!, {}).find((f) => f.label === 'Freezing level')?.value;
        const n = next === 'Dry' ? { value: '0', unit: 'mm' } : split(next);
        cells.push({ label: 'Precipitation', value: n.value, unit: n.unit, chip: freezing ? { text: `Freezing ${freezing}`, color: `var(--layer-${id})` } : undefined });
        continue;
      }
      const h = heroOf(id, pin, i);
      cells.push({ label: l.title, value: h?.value ?? '–', unit: h?.unit ?? '', chip: h?.chip });
    }
    return { value: '', unit: '', trio: cells };
  }

  /** One layer's section: its value now, over its own bars (or its own card down). */
  function section(id: string, ctx: DetailContext): Card | null {
    const l = byId(id);
    if (!l || !summaryShownLayers().includes(l)) return null;
    const { pin, i } = pinNow();
    const settings = deps.settingsFor(l);
    const status = summaryStatus(l);
    const r: Readout = status ? { value: '' } : l.readout(pin, i, settings);
    const value = [r.value, r.note].filter(Boolean).join(' · ');
    const base = { kind: 'layer-section' as const, layer: l.id, title: l.title, value, color: `var(--layer-${l.id})`, cursor: ctx.cursor };
    if (status) return { ...base, status };
    if (l.peek) return { ...base, card: l.peek({ ...ctx, pin, index: i, settings }) };
    const bin = Number(settings.bin) || 3;
    const bars = l.bars?.(pin, ctx.start, ctx.end, bin, settings) ?? null;
    return bars ? { ...base, bars } : { ...base, status: 'No chart for this window' };
  }

  return {
    id: SUMMARY_ID,
    title: 'Summary',
    // The layer menu's tile wears the Summary ring (tokens: data.layerChips.summary).
    swatches: [],
    pinNeeds: [],
    saveNeeds: [],
    combines: true,
    ownData: true,
    chartLabel: 'The Summary has no chart of its own: each layer’s section has its chart.',
    legend: (doc) => doc.createElement('div'),
    readout: () => {
      const h = trio();
      if (!h?.trio) return { value: '…' };
      // The pin's label on the map: its three values.
      return { value: h.trio.map((x) => `${x.value}${x.unit === '°C' ? '°' : ` ${x.unit}`}`).join(' · ') };
    },
    hero: () => trio(),
    facts: () => [],
    peek: (ctx) => section(PEEK, ctx),
    summary: () => ({ kind: 'whole', lines: [], label: '' }),
    drawChart: (ctx) => ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height),
    details: (ctx) => [
      ...SECTIONS.map((id) => section(id, ctx)).filter((c): c is Card => Boolean(c)),
      { kind: 'status', icon: 'info', text: 'Each section comes from its own layer’s source and run.' },
    ],
    inView: () => null,
    footer: () => [],
    settings: [],
    byHeight: true,
    method: SUMMARY_METHOD,
    // Every section is its layer's own numbers, so its sources are theirs.
    get methodSources() {
      return [...new Set([...TRIO, ...SECTIONS].flatMap((id) => byId(id)?.methodSources ?? []))];
    },
    settingsNote: 'The Summary shows temperature, precipitation and wind at the pin, then wind, precipitation, sun, avalanche and air quality, each from its own layer. Their settings are the layers’ own.',
  };
}

/** The cursor's time, set by the app as for the other layers that read their own data. */
let cursorTime: Date | null = null;
export function setSummaryCursor(t: Date | null): void { cursorTime = t; }
const currentCursor = () => cursorTime;
