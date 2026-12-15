// The avalanche layer: forecast regions coloured by the danger rating for the
// cursor's day, as issued. Fills its template slots from what the app holds
// (core/avalanche); never sees a provider. Ratings, words and colours are the
// issuer's: nothing here re-scores, recolours or summarises them. There is no
// v8 design for this layer; it is built from the template's existing parts.
import {
  BANDS, BAND_NAMES, DANGER_COLOURS, LEVELS, avalancheData, inkOn, avalancheFailed, avalancheOutside, avalanchePin, bulletinAt, dayAt, localDate, ratingLabel, shownAt, titleParts,
  type BandChoice, type DangerValue, type Rating,
} from '../../core/avalanche/danger';
import { formatDateTime, formatIssuedWeekday, formatWhen } from '../../core/units/format';
import type { Card, DetailContext, Hero, LayerSlots, Readout, Setting, WindowSummary } from '../contract';

export const id = 'avalanche';
export const title = 'Avalanche';

/** The layer's settings (plainest form): which band colours the map, field reports and their age. */
export const SETTINGS: Setting[] = [
  {
    key: 'band', title: 'MAP COLOUR FROM', kind: 'segmented', default: 'highest',
    options: [{ value: 'highest', label: 'Highest' }, { value: 'alp', label: 'Alpine' }, { value: 'tln', label: 'Treeline' }, { value: 'btl', label: 'Below' }],
  },
  { key: 'reports', title: 'Field reports (Mountain Information Network)', kind: 'toggle', default: true },
  {
    key: 'age', title: 'REPORTS FROM THE LAST', kind: 'segmented', default: '7',
    options: [{ value: '7', label: '7 days' }, { value: '14', label: '14 days' }, { value: '30', label: '30 days' }],
  },
  // Avalanche Canada's ATES areas (also the round button beside the map while this layer is shown).
  { key: 'ates', title: 'Terrain complexity (ATES)', kind: 'toggle', default: false },
];

export const bandChoice = (s: Record<string, string | boolean>): BandChoice => {
  const v = s.band;
  return v === 'alp' || v === 'tln' || v === 'btl' ? v : 'highest';
};

/** The legend: the scale's five levels in their colours, then the seasonal and empty states. */
export function legend(doc: Document): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend legend-danger';
  el.setAttribute('aria-label', 'Avalanche danger: 1 Low, 2 Moderate, 3 Considerable, 4 High, 5 Extreme; Early season or Spring; No rating; no forecast');
  const item = (value: DangerValue | 'none', text: string, name: string) => {
    const s = doc.createElement('span');
    s.className = 'legend-item';
    s.title = name;
    const sw = doc.createElement('span');
    sw.className = 'danger-swatch';
    if (value === 'none') sw.dataset.none = 'true';
    else sw.style.background = DANGER_COLOURS[value];
    const t = doc.createElement('span');
    t.textContent = text;
    s.append(sw, t);
    return s;
  };
  const levels = (Object.keys(LEVELS) as DangerValue[]).map((v) => item(v, String(LEVELS[v]), v));
  el.append(...levels, item('earlyseason', 'Early season', 'Early season or Spring'), item('norating', 'No rating', 'No rating'), item('none', 'None', 'No forecast'));
  return el;
}

const at = () => {
  const p = avalanchePin();
  return p ? bulletinAt(p.lon, p.lat) : null;
};

/** The readout at the pin: the region's rating for the cursor's day, with the band it comes from. */
export function readout(t: Date | null, s: Record<string, string | boolean>): Readout {
  const data = avalancheData();
  if (!data) return { value: avalancheOutside() ? 'No avalanche forecast here' : avalancheFailed() ? 'Avalanche Canada unavailable' : '…' };
  const here = at();
  if (!here) return { value: 'No avalanche forecast here' };
  if (!here.bulletin || !t) return { value: 'No forecast', note: 'for this region' };
  const shown = shownAt(here.bulletin, t, bandChoice(s));
  if (!shown) return { value: 'No forecast', note: 'for this day' };
  // A band named only when the rating belongs to one (a seasonal bulletin covers all three).
  return { value: ratingLabel(shown.rating), note: shown.band ? BAND_NAMES[shown.band] : undefined };
}

/** Day blocks across the window: three rows (alpine on top), each day in its issued colour; days with no forecast left empty. */
export function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, start: Date, end: Date): void {
  ctx.clearRect(0, 0, w, h);
  const css = (n: string) => getComputedStyle(ctx.canvas).getPropertyValue(n).trim();
  const here = at();
  const b = here?.bulletin ?? null;
  const span = end.getTime() - start.getTime();
  const x = (t: number) => ((t - start.getTime()) / span) * w;
  const top = 4, gap = 2;
  const rowH = (h - top - gap * 2) / 3;
  let drawn = 0;
  if (b) {
    // Walk the window hour by hour; each run of hours on one issued day is one block.
    const H = 3_600_000;
    let from = start.getTime();
    let key = '';
    const flush = (until: number) => {
      if (!key) return;
      const d = dayAt(b, new Date(from));
      if (d.kind === 'none') return;
      for (const [k, band] of BANDS.entries()) {
        const r: Rating = d.kind === 'day' ? d.day.ratings[band] : d.rating;
        ctx.fillStyle = DANGER_COLOURS[r.value];
        ctx.fillRect(x(from) + 1, top + k * (rowH + gap), Math.max(1, x(until) - x(from) - 2), rowH);
      }
      drawn++;
    };
    for (let t = start.getTime(); t <= end.getTime(); t += H) {
      const k = localDate(new Date(t), b.timeZone);
      if (k !== key) { flush(t); key = k; from = t; }
    }
    flush(end.getTime());
  }
  ctx.font = '400 11px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  if (!drawn) {
    ctx.fillStyle = css('--ink-2');
    ctx.font = '400 12px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(!avalancheData() ? (avalancheOutside() ? 'No avalanche forecast here' : 'Loading the avalanche forecast…') : here ? 'No forecast for these days' : 'No avalanche forecast at the pin', w / 4, h / 2);
    return;
  }
  // Band names at the left edge, on a small plate so they read on any colour.
  ctx.textAlign = 'left';
  for (const [k, band] of BANDS.entries()) {
    const text = band === 'alp' ? 'ALP' : band === 'tln' ? 'TL' : 'BTL';
    const y = top + k * (rowH + gap) + rowH / 2;
    const tw = ctx.measureText(text).width + 8;
    ctx.fillStyle = css('--sheet');
    ctx.beginPath(); ctx.roundRect(4, y - 7, tw, 14, 3); ctx.fill();
    ctx.fillStyle = css('--ink-2');
    ctx.fillText(text, 8, y);
  }
}

/** Summary: the region and what applies at the cursor. */
export function summary(cursor: Date, s: Record<string, string | boolean>): WindowSummary {
  const data = avalancheData();
  if (!data) return { kind: 'whole', lines: [avalancheFailed() ? 'Avalanche Canada could not be reached' : '…'], label: '' };
  const here = at();
  if (!here) return { kind: 'whole', lines: ['No avalanche forecast at the pin'], label: 'Avalanche Canada' };
  const b = here.bulletin;
  if (!b) return { kind: 'whole', lines: ['No forecast for this region'], label: 'Avalanche Canada' };
  const shown = shownAt(b, cursor, bandChoice(s));
  return {
    kind: 'whole',
    lines: [shown ? ratingLabel(shown.rating) : 'No forecast for this day', `Issued ${formatDateTime(b.issued, b.timeZone)}`],
    label: b.owner,
  };
}

/** The rating's name as issued, without the number it starts with ("1 - Low" is shown as 1 and Low). */
const plainName = (r: Rating) => r.display.replace(/^\d\s*[-–]\s*/, '');

/** The danger table: a row per band, the bulletin's days as columns, the cursor's day outlined. Colours and words as issued. */
function dangerTable(b: NonNullable<ReturnType<typeof bulletinAt>>['bulletin'], current: string | null): Card | null {
  if (!b || !b.days.length) return null;
  const cell = (r: Rating) => {
    const n = LEVELS[r.value];
    return { text: n === undefined ? '–' : String(n), name: plainName(r), color: DANGER_COLOURS[r.value], ink: inkOn(r.value) };
  };
  return {
    kind: 'danger-table', title: 'DANGER BY ELEVATION', meta: 'as issued',
    days: b.days.map((x, k) => ({ label: x.label.slice(0, 3), current: current === null ? k === 0 : x.label === current })),
    rows: BANDS.map((k) => ({ band: BAND_NAMES[k], cells: b.days.map((x) => cell(x.ratings[k])) })),
  };
}

/** The card's big number: the rating shown for the cursor's day, its name in the chip. */
export function hero(t: Date | null, s: Record<string, string | boolean>): Hero | null {
  const here = at();
  if (!here?.bulletin || !t) return null;
  const shown = shownAt(here.bulletin, t, bandChoice(s));
  if (!shown) return null;
  const n = LEVELS[shown.rating.value];
  return { value: n === undefined ? '–' : String(n), unit: shown.band ? BAND_NAMES[shown.band] : '', chip: { text: plainName(shown.rating), color: DANGER_COLOURS[shown.rating.value] } };
}

/** The details cards: the danger table, issue and validity, problems, a pointer to the full forecast. */
export function details(ctx: DetailContext): Card[] {
  const data = avalancheData();
  if (!data && avalancheOutside()) return [{ kind: 'status', icon: 'info', text: 'No avalanche forecast here', note: 'Avalanche Canada forecasts the mountain regions of Canada.' }];
  if (!data) return [{ kind: 'status', icon: 'info', text: avalancheFailed() ? 'Avalanche Canada could not be reached' : 'Loading the avalanche forecast…' }];
  const here = at();
  if (!here) return [{ kind: 'status', icon: 'info', text: 'No avalanche forecast at the pin', note: 'Avalanche Canada and its partners forecast the mountain regions outlined on the map.' }];
  const b = here.bulletin;
  if (!b) return [{ kind: 'status', icon: 'info', text: 'No forecast for this region' }];
  const d = dayAt(b, ctx.cursor);
  const cards: Card[] = [];
  if (d.kind === 'none') {
    cards.push({ kind: 'status', icon: 'info', text: `No rating for ${formatIssuedWeekday(localDate(ctx.cursor, b.timeZone))}`, note: `${b.owner}’s bulletin for ${titleParts(b.title).short} covers ${b.days.map((x) => x.label).join(', ')}.` });
  }
  // Round 5 (Kaden, Dec 14–15 2026): Avalanche Canada's danger table, the bulletin's days as columns.
  const table = dangerTable(b, d.kind === 'day' ? d.day.label : null);
  if (table) cards.push(table);
  cards.push({ kind: 'status', icon: 'info', text: `Issued ${formatDateTime(b.issued, b.timeZone)} · valid until ${formatDateTime(b.validUntil, b.timeZone)}`, note: `${b.owner}${b.forecaster && b.forecaster !== b.owner ? ` · ${b.forecaster}` : ''}` });
  if (b.problems.length) cards.push({ kind: 'status', icon: 'snowflake', text: `Avalanche problems: ${b.problems.map((p) => p.name).join(', ')}` });
  cards.push({ kind: 'status', icon: 'info', text: 'Tap the region on the map for the full forecast', note: 'Highlights, problems and summaries as issued, with a link to avalanche.ca' });
  return cards;
}

export function footer(): string[] {
  const data = avalancheData();
  if (!data) return [];
  return [`${data.source} · fetched ${formatWhen(data.fetchedAt, new Date())}`];
}

export function settingsNote(): string {
  return 'Ratings, words and colours are Avalanche Canada’s, as issued. "Highest" colours each region by the highest of its three bands, as Avalanche Canada’s own map does. Bands are not set heights: each region’s treeline differs, so the pin’s band is not guessed. Online only. Terrain complexity shows Avalanche Canada’s ATES areas as published: simple (green), challenging (blue) and complex (black) terrain, access routes and points of interest, from zoom 10; an area seen once is kept on the phone. Ratings describe the terrain, not the day’s danger.';
}

export const avalanche: LayerSlots = {
  id,
  ownData: true,
  title,
  swatches: (['low', 'moderate', 'considerable', 'high', 'extreme'] as DangerValue[]).map((v) => DANGER_COLOURS[v]),
  pinNeeds: [],
  // Online only until Avalanche Canada's terms on keeping bulletins are confirmed.
  saveNeeds: [],
  chartLabel: 'Avalanche danger for each issued day across the window: alpine, treeline and below treeline.',
  legend,
  readout: (_pin, _i, s) => readout(currentCursor(), s),
  hero: (_pin, _i, s) => hero(currentCursor(), s),
  summary: (_pin, _start, cursor, _end, s) => summary(cursor, s),
  drawChart: (ctx, w, h, _pin, start, end) => drawChart(ctx, w, h, start, end),
  details,
  inView: () => null,
  footer: () => footer(),
  settings: SETTINGS,
  get settingsNote() { return settingsNote(); },
};

/** The cursor's time, set by the app (the layer needs no weather series, so it does not wait for one). */
let cursorTime: Date | null = null;
export function setAvalancheCursor(t: Date | null): void { cursorTime = t; }
const currentCursor = () => cursorTime;

