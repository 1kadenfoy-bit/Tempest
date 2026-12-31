// The point details (Round 5 board, Dec 15 2026): the active layer's parts
// under the card, each on its own card, the last one saying where it comes
// from, and the layer's settings panel. Drawn when the sheet is
// pulled up and kept fresh while it is. Moved out of app/main.ts; it reads the
// shared state in app/state.ts.
import { sidesOnScreen } from '../map/source-border';
import { S, app, $ } from '../state';
import type { Card, DetailContext } from '../../layers/contract';
import { bandsAt } from '../../core/elevation/bands';
import { cardRange } from '../../core/time/window';
import { routeInUse } from '../../core/routes/weather';
import { formatRunAge, runTooOld } from '../../core/time/run-age';
import { formatDistance } from '../../core/units/format';
import { MODELS as REGISTRY, modelForMapModel, type ModelId } from '../../adapters/openmeteo-maps/models';
import { renderCard } from './cards';
import { wirePicker, wireSum } from './sum-picker';
import { swapParts } from './dom';
import { icons } from './icons';
import { closePanel, isOpenFrom, openPanel } from './panel';
import { openMethod } from './method';
import { mapSourceLine } from './map-source';
import { areaOf, placeNote, shownPlan } from '../weather/source-plan';
import { handOutside, shownBox } from '../data/forecast';
import { stopwatch } from '../../core/perf/stopwatch';

// Point details (v8 06/07, 15/16, 20/21): the subject, the layer's cards in the
// standard order, In view, and the footer with Layer settings.
let detailsFrame = 0;
const openExpandables = new Set<string>();
export function scheduleDetails() {
  if (detailsFrame || (S.sheet?.get() !== 'up' && !$('sheet').dataset.dragging)) return;
  detailsFrame = requestAnimationFrame(() => { detailsFrame = 0; renderDetails(); });
}
/** Cards whose X is the card's time window. */
const TIME_CHARTS = new Set<Card['kind']>(['cloud-heights', 'height-time', 'height-bars', 'elevation-time', 'sky']);
function renderDetailsUntimed() {
  const box = document.querySelector<HTMLElement>('.details');
  const t = S.cursor.time;
  const p = S.pin?.get();
  if (!box || !t || !p) return;
  const bands = bandsAt(p.lat, p.lng);
  const { start, end } = cardRange(t, S.scrubber.windowHours, S.scrubber.lookback);
  const ctx: DetailContext = { pin: app.pinData(), index: app.seriesIndex(), cursor: t, start, end, now: new Date(), bands, settings: app.settingsFor(S.active), binHours: S.scrubber.binHours };
  const nodes: HTMLElement[] = [];
  for (const c of S.active.details(ctx)) {
    const el = renderCard(c, bands, start, end);
    if (c.kind === 'expandable') {
      const d = el as HTMLDetailsElement;
      d.open = openExpandables.has(c.title);
      d.addEventListener('toggle', () => { if (d.open) openExpandables.add(c.title); else openExpandables.delete(c.title); });
    }
    // The feels-like model picker and what the activity row means (Kaden, Dec 20 2026).
    if (c.kind === 'sum') wireSum(el, c, S.active);
    // The direction of the clouds' side view (Kaden, Dec 25 2026).
    if (c.kind === 'cloud-side') wirePicker(el, c.picker, S.active);
    // A tile of the Summary opens its layer (Kaden, Dec 31 2026).
    if (c.kind === 'day-tiles') el.onclick = (e) => {
      const l = S.layers.find((x) => x.id === (e.target as HTMLElement).closest<HTMLElement>('[data-layer]')?.dataset.layer);
      if (l) app.setActive(l);
    };
    // Charts along time drag time like the main chart (Kaden, Dec 15 2026).
    if (TIME_CHARTS.has(c.kind)) S.scrubber.dragTime(el, undefined, c.kind === 'sky' ? () => c.hours : undefined);
    nodes.push(el);
  }
  // Along the route (Kaden, Dec 15 2026, Round 9): the layer's value against distance on the route in use.
  const route = routeInUse();
  const along = route && S.active.along ? S.active.along(ctx.pin, route, ctx.settings) : null;
  if (route && along) nodes.push(renderCard({ kind: 'along-route', chart: along, route }, bands, start, end));
  // The last card: one source line (model and grid, run and its age), the layer's own
  // short notes, then How it's calculated and Layer settings.
  const foot = document.createElement('div');
  foot.className = 'card details-footer';
  const title = document.createElement('span');
  title.className = 'card-title';
  title.textContent = 'Where it comes from';
  const lines = document.createElement('div');
  lines.className = 'footer-lines';
  // The pin's models and run (task 6: the best models at the pin). Where they differ from the map's, the card names them all.
  const pinSegs = S.pinTimeline.segments;
  const pinRun = pinSegs[0]?.run ?? S.run?.referenceTime;
  const runText = pinRun ? formatRunAge(pinRun, new Date()) + (S.usingSaved ? ' · saved' : '') : '';
  const label = (m: string) => REGISTRY[m as ModelId] ? `${REGISTRY[m as ModelId].label} ${formatDistance(REGISTRY[m as ModelId].gridKm)}` : m;
  const chain = [...new Set(pinSegs.map((x) => x.model))];
  const model = chain.length ? `${label(chain[0]!)}${chain.length > 1 ? ` · then ${chain.slice(1).map((m) => REGISTRY[m as ModelId]?.label ?? m).join(', ')}` : ''}`
    : S.run ? modelForMapModel(S.run.model)?.label ?? S.run.model : '';
  // A model without height data on temperature or wind (ECMWF IFS, picked by hand): said here too (Dec 5).
  const plainHere = !!S.active.profile && pinSegs.some((x) => REGISTRY[x.model as ModelId] && !REGISTRY[x.model as ModelId].profile);
  // A model picked by hand that does not reach the pin: no run is read there.
  const outside = !S.active.frames && !S.active.mapOnly && !S.active.ownData ? handOutside(S.active, p.lng, p.lat) : null;
  const modelLine = outside ? `Outside ${REGISTRY[outside].label} · it covers ${areaOf(outside).name}` : [model + (plainHere ? ' · no terrain detail' : ''), runText].filter(Boolean).join(' · ');
  // The map's models where it shows more than one (Auto at a border), or where a model picked by hand ends.
  const plan = shownPlan();
  const mapNote = plan ? placeNote(plan, shownBox(), S.active.id, sidesOnScreen()) : '';
  const extra = S.active.footer(ctx);
  // Radar is observed and an avalanche bulletin is issued: their own lines only (no model or run of the app's).
  // The Map layer: where the map comes from.
  const footLines = S.active.mapOnly ? [mapSourceLine()]
    : S.active.frames || S.active.ownData ? extra : [modelLine, ...extra, ...(mapNote ? [`On the map: ${mapNote}`] : [])];
  footLines.forEach((text, k) => {
    const l = document.createElement('span');
    l.textContent = text;
    if (k === 0 && pinRun && !S.active.frames && !S.active.ownData && !S.active.mapOnly) l.dataset.stale = String(runTooOld(pinRun, new Date(), REGISTRY[chain[0] as ModelId]?.runsPerDay ?? 4));
    lines.append(l);
  });
  const actions = document.createElement('div');
  actions.className = 'footer-actions';
  // How the layer's numbers are worked out, for layers that say (Kaden, Dec 13 2026).
  if (S.active.method?.length) {
    const how = document.createElement('button');
    how.className = 'link-button method-open';
    how.id = 'method-open';
    how.setAttribute('aria-haspopup', 'dialog');
    how.innerHTML = `${icons.info}<span>How it’s calculated</span>`;
    const layer = S.active;
    how.addEventListener('click', () => void openMethod(how, layer));
    actions.append(how);
  }
  const btn = document.createElement('button');
  btn.className = 'link-button';
  btn.id = 'layer-settings';
  btn.innerHTML = `${icons.options}<span>Layer settings</span>`;
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.addEventListener('click', () => openLayerSettings(btn));
  actions.append(btn);
  foot.append(title, lines, actions);
  nodes.push(foot);
  swapParts(box, nodes);
  document.body.dataset.details = 'ready';
}
/** The active layer's settings panel (v8 17-PrecipSettings, 22-TempSettings), remembered between sessions. */
export function openLayerSettings(origin: HTMLElement) {
  if (isOpenFrom(origin)) { closePanel(); return; }
  const layer = S.active;
  const values = app.settingsFor(layer);
  const body = document.createElement('div');
  body.className = 'panel-groups';
  const change = (key: string, v: string | boolean) => app.setLayerSetting(layer, key, v);
  for (const st of layer.settings) {
    if (st.kind === 'segmented') {
      const g = document.createElement('div');
      g.className = 'group';
      const title = document.createElement('span');
      title.className = 'group-title';
      title.textContent = st.title;
      const seg = document.createElement('div');
      seg.className = 'segmented';
      for (const o of st.options) {
        const b = document.createElement('button');
        b.textContent = o.label;
        b.setAttribute('aria-pressed', String(values[st.key] === o.value));
        b.addEventListener('click', () => {
          seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          change(st.key, o.value);
        });
        seg.append(b);
      }
      g.append(title, seg);
      body.append(g);
    } else {
      const row = document.createElement('button');
      row.className = 'switch-row';
      row.setAttribute('role', 'switch');
      row.setAttribute('aria-checked', String(values[st.key] === true));
      row.innerHTML = '<span class="switch-label"></span><span class="switch" aria-hidden="true"><span></span></span>';
      row.querySelector('.switch-label')!.textContent = st.title;
      row.addEventListener('click', () => {
        const next = row.getAttribute('aria-checked') !== 'true';
        row.setAttribute('aria-checked', String(next));
        change(st.key, next);
      });
      body.append(row);
    }
  }
  const note = document.createElement('p');
  note.className = 'panel-note';
  note.textContent = layer.settingsNote;
  body.append(note);
  openPanel({ origin, title: `${layer.title} settings`, caption: 'Remembered on this phone', body });
}

// Timed for the ?perf speed test (core/perf/stopwatch.ts); untimed for everyone else.
export const renderDetails = stopwatch.timed('Details: update', renderDetailsUntimed);
