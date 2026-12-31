// The alert badge and the alerts panel. The public weather alerts for the pin
// from its country's weather service (Environment Canada; the US National
// Weather Service), shown exactly as issued: the service's words and its full
// message, its colour level and legend colour where it has them, its issue and
// expiry times, and a link to its page. Never re-scored, recoloured or
// summarised. Not a layer.
//
// Where no service reaches (globe task 10) nothing is asked, and the panel says
// so instead of "none in force" (no answer is not "all clear"). Our outlines of
// the countries are good to about 20 km, so a pin near a border asks both sides'
// services: each answers for its own ground only.
//
// Online only, asked on open and when the pin settles somewhere new; one
// answer per place is kept for five minutes. Without signal (or with "Saved
// data only") nothing is asked: the last answer for the place stays, with its
// age; with no answer at all the button is a plain bell.
import { currentAlerts, isFresh, placeFor, textPieces, type IssuedAlert } from '../../core/alerts/alerts';
import { savedOnlyActive } from '../data/connection';
import { formatCursorTime, placeTimeZone, formatRelative, formatWhen } from '../../core/units/format';
import * as eccc from '../../adapters/eccc-alerts/alerts';
import * as nws from '../../adapters/nws-alerts/alerts';
import { areaContains, type Area } from '../../core/sources/area';

const svg = (size: number) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17" r="0.6" fill="currentColor"/></svg>`;
const TRIANGLE = svg(24);

/** A country's weather service: a new country's joins this list. */
interface Service {
  id: string;
  publisher: string;
  area: Area;
  /** The alerts at a point; null where the service says the point is not in its country. */
  fetch: (lat: number, lon: number) => Promise<IssuedAlert[] | null>;
  /** The service's own colour for an alert, where it gives one. */
  colour: (a: IssuedAlert) => string | null;
  readOn: string;
}
const SERVICES: readonly Service[] = [
  { id: eccc.source.id, publisher: eccc.source.publisher, area: eccc.source.area, fetch: eccc.fetchAlerts, colour: eccc.officialColour, readOn: 'Read on weather.gc.ca' },
  { id: nws.source.id, publisher: nws.source.publisher, area: nws.source.area, fetch: nws.fetchAlerts, colour: () => null, readOn: 'Read on weather.gov' },
];
const COUNTRIES = 'Canada and the US';

type Found = IssuedAlert & { from: Service };
/** `by`: the services that answered for the place. `missing`: those that could not be reached. */
interface Answer { alerts: Found[]; by: Service[]; missing: Service[]; fetchedAt: Date }

const DEBOUNCE_MS = 600;
const answers = new Map<string, Answer>();
let place: ReturnType<typeof placeFor> | null = null;
let timer = 0;
let badge: HTMLButtonElement | null = null;

function setupBadge(): HTMLButtonElement | null {
  if (badge) return badge;
  badge = document.getElementById('alert-badge') as HTMLButtonElement | null;
  if (!badge) return null;
  badge.querySelector('.alert-icon')!.innerHTML = TRIANGLE;
  // The bell opens the Notification Centre (app/notify/centre.ts), which draws the alerts through renderAlertsSection.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  window.addEventListener('online', () => void refresh());
  return badge;
}

/** The pin is at a new place: show its alerts, asking once it settles. */
export function alertsAt(lat: number, lon: number): void {
  if (!setupBadge()) return;
  place = placeFor(lat, lon);
  render();
  clearTimeout(timer);
  timer = window.setTimeout(() => void refresh(), DEBOUNCE_MS);
}

/** How far past our outline of a country its service is still asked (degrees of latitude, about 22 km). */
const BORDER = 0.2;
/** The services whose country the place is in, or close to. */
function servicesAt(p: ReturnType<typeof placeFor> | null): Service[] {
  if (!p) return [];
  const wide = BORDER / Math.max(0.2, Math.cos((p.lat * Math.PI) / 180)), steps = [-1, 0, 1];
  return SERVICES.filter((s) => steps.some((i) => steps.some((j) => areaContains(s.area, p.lon + i * wide, p.lat + j * BORDER))));
}
const covered = (p: ReturnType<typeof placeFor> | null): boolean => servicesAt(p).length > 0;
const named = (list: readonly Service[]): string => list.map((s) => s.publisher).join(' and ');

async function refresh(): Promise<void> {
  const p = place;
  if (!p) return;
  if (!covered(p)) { render(); return; }
  const had = answers.get(p.key);
  if (had && !had.missing.length && isFresh(had.fetchedAt, new Date())) { render(); return; }
  if (!navigator.onLine || savedOnlyActive()) { render(); return; }
  const asked = servicesAt(p), got = await Promise.allSettled(asked.map((s) => s.fetch(p.lat, p.lon)));
  const by: Service[] = [], missing: Service[] = [], alerts: Found[] = [];
  got.forEach((g, i) => {
    const from = asked[i]!;
    if (g.status === 'rejected') missing.push(from);
    else if (g.value) { by.push(from); alerts.push(...g.value.map((a) => ({ ...a, from }))); }
  });
  // Nobody answered: the last answer stays, shown with its age; asked again next time.
  if (missing.length && !by.length) { if (had) had.missing = missing; }
  else answers.set(p.key, { alerts, by, missing, fetchedAt: new Date() });
  if (place?.key === p.key) render();
}

function shown(now = new Date()): { list: Found[]; answer: Answer } | null {
  const answer = place ? answers.get(place.key) : undefined;
  return answer ? { list: currentAlerts(answer.alerts, now), answer } : null;
}
/** Outside every service's country: by our outlines, or because each one asked said the place is not its own. */
const isOutside = (): boolean => {
  if (!place) return false;
  const a = answers.get(place.key);
  return a ? !a.by.length && !a.missing.length : !covered(place);
};

function render(): void {
  if (!badge) return;
  const s = shown();
  const n = s?.list.length ?? 0;
  // At the left of the layer pill: a warning triangle with how many alerts are in force, else a bell for the app's own news.
  badge.dataset.count = String(n);
  badge.querySelector('.alert-count')!.textContent = n ? String(n) : '';
  const outside = isOutside();
  badge.setAttribute('aria-label', outside ? 'Weather alerts: not covered at the pin'
    : n ? `${n} weather ${n === 1 ? 'alert' : 'alerts'} at the pin` : 'Weather alerts: none at the pin');
  // For tests: 'pending' until there is an answer for the place; 'outside' where no service's alerts reach.
  document.body.dataset.alerts = outside ? 'outside' : s ? String(n) : 'pending';
  for (const draw of [...sections]) draw();
}

/** "Fetched 9:41 PM", with its age once it is an hour old. */
function fetchedText(a: Answer, now: Date): string {
  const age = now.getTime() - a.fetchedAt.getTime() >= 3_600_000 ? ` · ${formatRelative(a.fetchedAt, now)}` : '';
  return `fetched ${formatWhen(a.fetchedAt, now)}${age}`;
}

function row(a: Found): HTMLElement {
  const r = document.createElement('article');
  r.className = 'alert-row';
  r.dataset.type = a.type;
  const colour = a.from.colour(a);
  r.innerHTML = `
    <span class="alert-swatch" aria-hidden="true"></span>
    <div class="alert-text">
      <span class="alert-title"></span>
      <span class="alert-level"></span>
      <span class="alert-area"></span>
      <span class="alert-times"></span>
      <p class="alert-message"></p>
      <a class="alert-link" target="_blank" rel="noopener noreferrer"></a>
    </div>`;
  // The service's legend colour for this alert; without one, no colour at all.
  const swatch = r.querySelector<HTMLElement>('.alert-swatch')!;
  if (colour) swatch.style.background = colour;
  else swatch.dataset.none = 'true';
  r.querySelector('.alert-title')!.textContent = a.title;
  r.querySelector('.alert-level')!.textContent = [a.colour ? `${a.colour} ${a.type}` : a.type, a.status && a.status !== 'issued' ? a.status : ''].filter(Boolean).join(' · ');
  r.querySelector('.alert-area')!.textContent = a.area;
  r.querySelector('.alert-times')!.textContent = `Issued ${formatCursorTime(a.issued, placeTimeZone())} · Expires ${formatCursorTime(a.expires, placeTimeZone())}`;
  const message = r.querySelector<HTMLElement>('.alert-message')!;
  message.hidden = !a.text;
  message.append(...textPieces(a.text).map(({ text, href }) => {
    if (!href) return text;
    const link = document.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = text;
    return link;
  }));
  const link = r.querySelector<HTMLAnchorElement>('.alert-link')!;
  link.href = a.link;
  link.textContent = a.from.readOn;
  return r;
}

const checking = (): string => `Checking the ${named(servicesAt(place))}…`.replace('the Environment', 'Environment');

/** What a row that opens the alerts says: how many alerts are in force at the pin, or why none are known. */
export function alertsSummary(): { count: number; text: string } {
  if (isOutside()) return { count: 0, text: `Alerts cover ${COUNTRIES} only` };
  const s = shown();
  if (!s) return { count: 0, text: !navigator.onLine || savedOnlyActive() ? 'Alerts need a connection' : checking() };
  const n = s.list.length;
  return { count: n, text: n ? `${n} weather ${n === 1 ? 'alert' : 'alerts'} at the pin` : s.answer.missing.length ? 'Not all weather alerts could be checked' : 'No weather alerts at the pin' };
}

/** Panels showing the alerts section right now, each redrawn when the answer changes. */
const sections = new Set<() => void>();

/**
 * The weather alerts section of the Notification Centre, shown exactly as the weather service issues them: its words,
 * its colour level, issue and expiry times, its link, and the age of the answer. Never re-scored,
 * recoloured or summarised. Returns a function that stops it following changes (call it when the panel closes).
 */
export function renderAlertsSection(container: HTMLElement): () => void {
  const draw = () => {
    const now = new Date();
    const s = shown(now);
    const list = document.createElement('div');
    list.className = 'group alert-list';
    if (s) for (const a of s.list) list.append(row(a));
    const outside = isOutside();
    if (outside) {
      const none = document.createElement('p');
      none.className = 'alert-none';
      none.textContent = `Weather alerts here cover ${COUNTRIES} only. None are checked for this place.`;
      list.append(none);
    } else if (!s?.list.length) {
      const none = document.createElement('p');
      none.className = 'alert-none';
      none.textContent = s ? (s.answer.missing.length ? 'No alerts found, but not every weather service answered.' : 'No alerts in force at the pin.')
        : !navigator.onLine || savedOnlyActive() ? 'Alerts need a connection. None checked for this place yet.'
        : checking();
      list.append(none);
    }
    const foot = document.createElement('p');
    foot.className = 'panel-note alert-source';
    const { by = [], missing = [] } = s?.answer ?? {};
    foot.textContent = named(by.length ? by : servicesAt(place));
    if (s && !outside) foot.textContent += ` · ${fetchedText(s.answer, now)}`;
    if (missing.length) foot.textContent += `. Could not reach ${named(missing)} just now${missing.some((m) => by.includes(m)) ? '; this is the last answer' : ''}.`;
    container.replaceChildren(list, foot);
  };
  draw();
  sections.add(draw);
  return () => { sections.delete(draw); };
}
