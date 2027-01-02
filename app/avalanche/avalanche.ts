// The avalanche layer's map wiring and panels: forecast regions coloured by
// the issued danger for the cursor's day, Mountain Information Network
// reports as pins, the full forecast when a region is tapped and a report
// when its pin is tapped. Everything is shown as issued or as written; the app
// only chooses which issued day applies. The last answers are kept on the
// phone (app/data/kept-fetch.ts), so without signal the latest bulletin and
// reports still show, with their age.
//
// No v8 design exists for this layer: the panels reuse the grow panel, groups,
// rows and notes of the other panels.
//
// Each source is asked only where its declared area (Canada for Avalanche
// Canada, the US for the US centres through avalanche.org, app/avalanche/us.ts)
// reaches the screen (globe task 10): elsewhere nothing is asked, nothing is
// drawn and the plain map shows. The two sources' regions and bulletins are
// held side by side in one set (US region ids carry a "us-" prefix).
import './avalanche.css';
import { onScreen } from '../map/on-screen';
import type { Map as MapLibreMap } from 'maplibre-gl';
import {
  DANGER_COLOURS, archiveDates, avalancheData, firstForecastDay, localDate, avalanchePin, setAvalancheOutside, bulletinAt, mapValue, setAt, setAvalancheData, warningInEffect, regionContains,
  type BandChoice, type Bulletin, type BulletinSet, type FieldReport, type ForecastRegion,
} from '../../core/avalanche/danger';
import { formatDateTime, formatRelative, formatWhen } from '../../core/units/format';
import { areasUrl, parseAreas, parseProducts, productsUrl, source as forecastSource } from '../../adapters/avalanche-canada/forecasts';
import { parseSubmissions, photoAt, source as minSource, submissionsUrl } from '../../adapters/avalanche-canada/min';
import { mcrUrl, parseReports, source as mcrSource } from '../../adapters/avalanche-canada/mcr';
import { incidentsUrl, parseIncidents, source as incidentSource } from '../../adapters/avalanche-canada/incidents';
import { issuedHtml } from './html';
import { parseSpawAreas, spawAreasUrl, spawProductsUrl, spawTimes } from '../../adapters/avalanche-canada/spaw';
import { areaContains, boxOfBounds, touches, type Area, type Ring } from '../../core/sources/area';
import { setCoverageBorder } from '../map/source-border';
import { failureReason, fetchKept, fetchKeptBytes, keptAnswer } from '../data/kept-fetch';
import { savedOnlyActive } from '../data/connection';
import { closePanel, openPanel } from '../shell/panel';
import { colorToken, type Theme } from '../theme/tokens';
import { maplibregl } from '../map/maplibre';
import { anchorAt } from './dom';
import { el } from '../shell/dom';
import { parseTreeline, setTreeline, treeline, type TreelineFile } from '../../core/avalanche/treeline';
import { setupAtes } from './ates';
import { isUsRegion, setupUs } from './us';
import { SLOPES_FROM_ZOOM, setupSlopes } from './slopes';

/** Bulletins change once or twice a day: asking every 30 minutes is plenty, and polite. */
const FORECAST_TTL = 30 * 60_000;
const REPORTS_TTL = 10 * 60_000;

// A conditions report's pin (a guide's report): a neutral mountain with a flag, so it reads apart from a field report.
const MCR_GLYPH = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20 10 8l3.5 6 2-3L21 20z"/><path d="M10 8V3.5l4 1.5-4 1.5"/></svg>';
// The report pin: a neutral note mark (not a danger colour).
// A fatal incident's pin: a neutral circle with an exclamation mark, as Avalanche Canada marks them apart from reports.
const INCIDENT_GLYPH = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16.4v.1"/></svg>';
const PIN_GLYPH = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h7l3.5 3.5V20H7z"/><path d="M10 11h5M10 14.5h5"/></svg>';

/** The Special Public Avalanche Warning's outline and its name. */
const WARNING_LAYERS = ['avy-spaw-casing', 'avy-spaw-line', 'avy-spaw-label'];

export interface AvalancheOptions {
  theme(): Theme;
  settings(): Record<string, string | boolean>;
  /** New data arrived: the readout, chart and details should redraw. */
  onData(): void;
  /** The terrain ratings' legend line changed (areas loaded, zoom). */
  onLegend(): void;
  /** A tap on a region (the pin has moved there): its forecast fills the card. */
  onRegion(): void;
}

/**
 * The danger fill's opacity. Painted by height, the whole-region fill gives
 * way to the slopes from zoom 8; with terrain ratings on it fades from zoom 8
 * to 10, where the zones appear.
 */
const fillOpacity = (atesShown: boolean, slopes: boolean): unknown[] => {
  const at = (o: number) => ['match', ['coalesce', ['feature-state', 'value'], 'none'], 'none', 0, o];
  // Always the same kind of expression (by zoom): MapLibre 6.18 throws when a
  // paint property changes between a zoom expression and a plain one.
  if (slopes) return ['interpolate', ['linear'], ['zoom'], SLOPES_FROM_ZOOM - 0.5, at(0.42), SLOPES_FROM_ZOOM + 0.5, at(0)];
  return ['interpolate', ['linear'], ['zoom'], 8, at(0.42), 10, at(atesShown ? 0.12 : 0.42)];
};

const bandOf = (s: Record<string, string | boolean>): BandChoice => (s.band === 'alp' || s.band === 'tln' || s.band === 'btl' ? s.band : 'highest');
/** Painted by height (the default): each slope in its band's colour, the region's edge in its highest. */
const slopesOf = (s: Record<string, string | boolean>): boolean => !(s.band === 'alp' || s.band === 'tln' || s.band === 'btl' || s.band === 'highest');

/** The outline's colour lookup: the region's highest rating, as Avalanche Canada's map colours it. */
const edgeMatch = (none: string): unknown[] => ['match', ['coalesce', ['feature-state', 'edge'], 'none'], ...Object.entries(DANGER_COLOURS).flat(), none];

/** The colour lookup the map runs on the device: rating value → official colour. */
const colourMatch = (none: string): unknown[] => ['match', ['coalesce', ['feature-state', 'value'], 'none'], ...Object.entries(DANGER_COLOURS).flat(), none];

export function setupAvalanche(map: MapLibreMap, opts: AvalancheOptions) {
  let active = false;
  let cursor: Date | null = null;
  let loading: Promise<void> | null = null;
  let fetchedAt = 0;
  let reports: { days: number; at: number; list: FieldReport[] } | null = null;
  let reportsLoading = '';
  const markers = new Map<string, maplibregl.Marker>();
  let layersAdded = false;
  let regionIds: string[] = [];
  /** Terrain ratings (ATES): the layer's switch, shown only with the layer. */
  const atesOn = () => active && opts.settings().ates === true;
  const ates = setupAtes(map, { theme: opts.theme, shown: atesOn, onChange: opts.onLegend });
  const slopes = setupSlopes(map);

  /** "Saved data only" asks for no network at all; the kept copy is shown instead. */
  const online = () => !savedOnlyActive();
  /** Why the last ask failed, for the top bar (null when it worked). */
  let lastFailure: string | null = null;
  /** True while showing the copy kept on the phone (no fresh answer this time). */
  let showingKept = false;

  /** Avalanche Canada's regions, bulletins and archive, as last read. */
  let ca: { regions: ForecastRegion[]; bulletins: Map<string, Bulletin>; fetchedAt: Date; archive?: Map<string, BulletinSet> | undefined } | null = null;
  /** Avalanche Canada's Special Public Avalanche Warnings in effect, as last read. */
  let warned: { areas: ForecastRegion[]; issued: Date | null; expiry: Date | null } | null = null;
  /** The US centres' forecasts (avalanche.org). */
  const us = setupUs(() => { publish(); drawRegions(); opts.onData(); paint(); });

  /**
   * Both sources as the one set the layer reads. A past day's set holds
   * Avalanche Canada's archived regions for that day (or its current ones)
   * and the US zones with each one's forecast for that day, as issued then.
   */
  function publish(didFail = false): void {
    const u = us.data();
    if (!ca && !u.regions.length) { setAvalancheData(null, didFail); return; }
    const archive = new Map<string, BulletinSet>();
    for (const date of new Set([...(ca?.archive?.keys() ?? []), ...u.past.keys()])) {
      const base = ca?.archive?.get(date) ?? (ca ? { regions: ca.regions, bulletins: ca.bulletins } : { regions: [], bulletins: new Map<string, Bulletin>() });
      archive.set(date, { regions: [...base.regions, ...u.regions], bulletins: new Map([...base.bulletins, ...u.bulletins, ...(u.past.get(date) ?? [])]) });
    }
    const times = [ca?.fetchedAt, u.regions.length ? u.fetchedAt : null].filter((x): x is Date => !!x);
    setAvalancheData({
      regions: [...(ca?.regions ?? []), ...u.regions],
      bulletins: new Map([...(ca?.bulletins ?? []), ...u.bulletins]),
      fetchedAt: times.length ? new Date(Math.min(...times.map((x) => x.getTime()))) : new Date(),
      source: ca && u.regions.length ? `${forecastSource.publisher} and avalanche.org` : ca ? forecastSource.publisher : 'avalanche.org',
      archive: archive.size ? archive : undefined,
      ...(warned ? { warnings: warned } : {}),
    });
  }

  /** Bulletins from the copy kept on the phone, when the network gives none. */
  async function fromKept(): Promise<boolean> {
    const [a, p] = await Promise.all([keptAnswer('avalanche-areas'), keptAnswer('avalanche-products')]);
    if (!a || !p) return false;
    ca = { regions: parseAreas(a.json), bulletins: parseProducts(p.json), fetchedAt: new Date(Math.min(a.fetchedAt.getTime(), p.fetchedAt.getTime())) };
    publish();
    showingKept = true;
    drawRegions();
    return true;
  }

  async function loadForecasts(force = false): Promise<void> {
    if (!force && Date.now() - fetchedAt < FORECAST_TTL && ca && !showingKept) return;
    if (loading) return loading;
    loading = (async () => {
      try {
        if (!online()) {
          if (!ca && !(await fromKept())) publish(true);
          return;
        }
        const [a, p] = await Promise.all([fetchKept(areasUrl(), 'avalanche-areas'), fetchKept(productsUrl(), 'avalanche-products')]);
        ca = { regions: parseAreas(a.json), bulletins: parseProducts(p.json), fetchedAt: new Date(Math.min(a.fetchedAt.getTime(), p.fetchedAt.getTime())), archive: ca?.archive };
        publish();
        showingKept = a.kept || p.kept;
        lastFailure = showingKept ? 'no answer' : null;
        fetchedAt = Date.now();
        drawRegions();
        void loadHistory();
        void loadWarnings();
      } catch (err) {
        console.warn('no avalanche forecasts', err);
        lastFailure = failureReason(err);
        // Keep what was there, shown with its fetch time; ask again next time.
        if (!ca) publish(true);
      } finally {
        loading = null;
        document.body.dataset.avalanche = avalancheData() ? 'ready' : 'error';
        opts.onData();
        paint();
      }
    })();
    return loading;
  }

  /**
   * The past three days, as issued (Kaden, Dec 15 2026: history in the card,
   * drag the time back to see older bulletins; Dec 18: each day's whole
   * report and that day's own forecast areas). Avalanche Canada's archive
   * answers with the products, and the areas, valid at a time; each day is
   * asked at local noon. The days are the three before the current bulletins'
   * first day: in the evening, when the new bulletins start tomorrow, today is
   * one of them. Asked for with the forecast, as the table shows them with the
   * card down too (Kaden, Dec 24 2026: "Include the past 3 days as well");
   * kept on the phone and never asked again.
   */
  let historyFor = '';
  async function loadHistory(): Promise<void> {
    // Avalanche Canada's archive: only once its bulletins are held, and dated by them.
    if (!ca) return;
    const first = firstForecastDay({ ...ca, source: forecastSource.publisher });
    if (!first) return;
    const dates = archiveDates(first);
    const key = `${dates.join(',')}|${online()}`;
    if (historyFor === key || historyFor === `${dates.join(',')}|true`) return;
    historyFor = key;
    const answers = await Promise.all(dates.map(async (date) => {
      const asking = online();
      const at = new Date(`${date}T20:00:00Z`);
      const read = async (url: string, name: string) => {
        // A past bulletin never changes: once kept, it is read from the phone and never asked again.
        const got = await fetchKeptBytes(url, name, Infinity, asking);
        if (!got) throw new Error('not kept');
        return JSON.parse(new TextDecoder().decode(got.bytes)) as unknown;
      };
      try {
        const [areas, products] = await Promise.all([read(areasUrl('en', at), `avalanche-areas-${date}`), read(productsUrl('en', at), `avalanche-products-${date}`)]);
        return { date, set: { regions: parseAreas(areas), bulletins: parseProducts(products) } as BulletinSet };
      } catch (err) {
        if (asking) console.warn('no archived avalanche bulletins for', date, err);
        return { date, set: null };
      }
    }));
    if (!ca) return;
    const archive = new Map<string, BulletinSet>();
    for (const x of answers) if (x.set && x.set.regions.length) archive.set(x.date, x.set);
    ca = { ...ca, archive };
    publish();
    opts.onData();
    paint();
  }

  /** Mountain Conditions Reports (Dec 18, 2026): the service's whole recent list, kept as one answer, filtered by age here. */
  let conditions: { at: number; json: unknown } | null = null;
  let conditionsLoading = false;
  /** This season's fatal incidents (Dec 18, 2026), as Avalanche Canada's map shows them; not filtered by the reports' age. */
  let incidents: { at: number; list: FieldReport[] } | null = null;
  let incidentsLoading = false;
  /** When each list was last asked, answered or not: a list asked in vain waits as long as a fresh one before it is asked again. */
  const askedAt = { conditions: 0, incidents: 0 };
  const due = (which: keyof typeof askedAt) => !online() || Date.now() - askedAt[which] >= REPORTS_TTL;

  /**
   * Special Public Avalanche Warnings (Dec 18, 2026): the warned areas, drawn
   * with a labelled neutral outline, and the warning's issue and expiry. Asked with
   * the bulletins (one small answer; the warning too while one is in effect),
   * kept for use without signal.
   */
  async function loadWarnings(): Promise<void> {
    try {
      const a = online() ? await fetchKept(spawAreasUrl(), 'avalanche-spaw-areas') : await keptAnswer('avalanche-spaw-areas');
      if (!a) return;
      const areas: ForecastRegion[] = parseSpawAreas(a.json).map((x) => ({ id: x.id, geometry: x.geometry, bbox: bboxOf(x.geometry) }));
      // The warning itself (for its times) is asked only while an area is warned: most days none is.
      const p = !areas.length ? null : online() ? await fetchKept(spawProductsUrl(), 'avalanche-spaw-products') : await keptAnswer('avalanche-spaw-products');
      warned = { areas, ...spawTimes(p?.json) };
      publish();
      const src = map.getSource('avy-spaw') as maplibregl.GeoJSONSource | undefined;
      src?.setData({ type: 'FeatureCollection', features: areas.map((x) => ({ type: 'Feature' as const, properties: {}, geometry: x.geometry })) });
      (map.getSource('avy-spaw-names') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: areas.flatMap(edgeNames) });
      document.body.dataset.avalancheWarnings = String(areas.length);
      opts.onData();
      paint();
    } catch (err) {
      console.warn('no avalanche warnings', err);
    }
  }

  /** The report pins the settings ask for: field reports (MIN) and conditions reports (guides'), each with its own switch. */
  async function loadReports(): Promise<void> {
    const s = opts.settings();
    const minOn = s.reports !== false, mcrOn = s.mcr !== false, fatalOn = s.incidents !== false;
    if (!active || (!minOn && !mcrOn && !fatalOn)) { showMarkers([]); return; }
    const days = Number(s.age) || 7;
    const shown = () => {
      const now = opts.settings();
      if (!active) return;
      const d = Number(now.age) || 7;
      showMarkers([
        ...(now.reports !== false && reports?.days === d ? reports.list : []),
        ...(now.mcr !== false && conditions ? parseReports(conditions.json, d, new Date()) : []),
        ...(now.incidents !== false && incidents ? incidents.list : []),
      ]);
    };
    const jobs: Promise<void>[] = [];
    if (minOn && !(reports && reports.days === days && Date.now() - reports.at < REPORTS_TTL) && reportsLoading !== `${days}`) {
      reportsLoading = `${days}`;
      jobs.push((async () => {
        try {
          // Kept per age choice, so without signal the last list for that span shows.
          const name = `avalanche-reports-${days}`;
          const got = online() ? await fetchKept(submissionsUrl(days, new Date()), name) : await keptAnswer(name);
          if (got) reports = { days, at: got.kept ? 0 : Date.now(), list: parseSubmissions(got.json) };
        } catch (err) {
          console.warn('no field reports', err);
        } finally {
          reportsLoading = '';
        }
      })());
    }
    if (mcrOn && !(conditions && Date.now() - conditions.at < REPORTS_TTL) && !conditionsLoading && due('conditions')) {
      conditionsLoading = true;
      if (online()) askedAt.conditions = Date.now();
      jobs.push((async () => {
        try {
          const got = online() ? await fetchKept(mcrUrl(), 'avalanche-mcr') : await keptAnswer('avalanche-mcr');
          if (got) conditions = { at: got.kept ? 0 : Date.now(), json: got.json };
        } catch (err) {
          console.warn('no conditions reports', err);
        } finally {
          conditionsLoading = false;
        }
      })());
    }
    if (fatalOn && !(incidents && Date.now() - incidents.at < REPORTS_TTL) && !incidentsLoading && due('incidents')) {
      incidentsLoading = true;
      if (online()) askedAt.incidents = Date.now();
      jobs.push((async () => {
        try {
          const got = online() ? await fetchKept(incidentsUrl(), 'avalanche-incidents') : await keptAnswer('avalanche-incidents');
          if (got) incidents = { at: got.kept ? 0 : Date.now(), list: parseIncidents(got.json) };
        } catch (err) {
          console.warn('no fatal incidents', err);
        } finally {
          incidentsLoading = false;
        }
      })());
    }
    shown();
    if (jobs.length) { await Promise.all(jobs); shown(); }
  }

  function showMarkers(list: FieldReport[]) {
    const keep = new Set(list.map((r) => r.id));
    for (const [id, m] of markers) if (!keep.has(id)) { m.remove(); markers.delete(id); }
    for (const r of list) {
      if (markers.has(r.id)) continue;
      const mcr = r.kind === 'mcr', fatal = r.kind === 'incident';
      const b = el('button', mcr ? 'avy-report-pin avy-mcr-pin' : fatal ? 'avy-report-pin avy-incident-pin' : 'avy-report-pin');
      b.type = 'button';
      b.innerHTML = `<span class="avy-report-dot">${mcr ? MCR_GLYPH : fatal ? INCIDENT_GLYPH : PIN_GLYPH}</span>`;
      b.setAttribute('aria-label', `${mcr ? 'Conditions report' : fatal ? 'Fatal avalanche incident' : 'Field report'}: ${r.title || 'untitled'}, ${r.date}`);
      b.dataset.report = r.id;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const box = b.getBoundingClientRect();
        openReport(r, anchorAt(box.left + box.width / 2, box.top + box.height / 2));
      });
      const m = new maplibregl.Marker({ element: b, anchor: 'center' }).setLngLat([r.lon, r.lat]).addTo(map);
      markers.set(r.id, m);
    }
    document.body.dataset.avalancheReports = String(list.filter((r) => !r.kind || r.kind === 'min').length);
    document.body.dataset.avalancheIncidents = String(list.filter((r) => r.kind === 'incident').length);
    document.body.dataset.avalancheConditions = String(list.filter((r) => r.kind === 'mcr').length);
  }

  /** Which set the map's outlines are from: the current bulletins (''), or an archived day's date. */
  let drawnSet: string | null = null;
  /** The outlines of the set that applies at the cursor: a past day keeps its own forecast areas (Dec 18, 2026). */
  function drawRegions() {
    const d = avalancheData();
    const set = setAt(cursor, d);
    if (!d || !set || !layersAdded) return;
    const src = map.getSource('avy-regions') as maplibregl.GeoJSONSource | undefined;
    src?.setData({
      type: 'FeatureCollection',
      features: set.regions.map((r) => ({ type: 'Feature' as const, properties: { id: r.id, title: set.bulletins.get(r.id)?.title ?? '' }, geometry: r.geometry })),
    });
    regionIds = set.regions.map((r) => r.id);
    drawnSet = set.date ?? '';
    // The forecast regions' outer edge, for the labelled line where the forecasts end (Dec 5).
    regionsArea = {
      name: us.data().regions.length ? 'Avalanche forecast regions' : 'Avalanche Canada forecast regions',
      rings: d.regions.flatMap((r) => (r.geometry.type === 'Polygon' ? [r.geometry.coordinates[0]] : r.geometry.type === 'MultiPolygon' ? r.geometry.coordinates.map((p) => p[0]) : [])).filter((x): x is [number, number][] => !!x) as Ring[],
    };
  }
  /** The regions as one area: its edge is drawn over the map, never over or into the issued colours' meaning. */
  let regionsArea: Area | null = null;

  /**
   * A US zone's bulletin for the cursor's day: the one it holds, or, for a
   * day before it, the zone's own earlier forecast for that day, as issued
   * then. The US centres publish at different hours (morning for the day,
   * evening for the next), so their past days do not follow Avalanche
   * Canada's archive dates.
   */
  function usAt(id: string, b: Bulletin | undefined, t: Date): Bulletin | undefined {
    if (!b || !isUsRegion(id) || b.days.some((d) => d.date === localDate(t, b.timeZone))) return b;
    const date = localDate(t, b.timeZone);
    return us.data().past.get(date)?.get(id) ?? b;
  }

  /** The rating for the cursor's day goes on each region as a value; the map colours it on the device. */
  function paint() {
    const d = avalancheData();
    if (!layersAdded) return;
    const vis = active ? 'visible' : 'none';
    for (const id of ['avy-fill', 'avy-casing', 'avy-line']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
    // The warning only while it is in effect at the cursor's time.
    const warning = active && cursor && warningInEffect(cursor) ? 'visible' : 'none';
    for (const id of WARNING_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', warning);
    // With terrain ratings on, the danger colour fades as the zones come in, so
    // the zones read clearly; the region outlines keep their danger colour.
    const bySlope = slopesOf(opts.settings());
    if (map.getLayer('avy-fill')) map.setPaintProperty('avy-fill', 'fill-opacity', fillOpacity(atesOn(), bySlope) as never);
    const set = setAt(cursor, d);
    // The cursor crossed into (or out of) an archived day: that day's outlines.
    if (set && (set.date ?? '') !== drawnSet) drawRegions();
    const of = (id: string) => (cursor ? usAt(id, set?.bulletins.get(id), cursor) : set?.bulletins.get(id));
    slopes.set(set && cursor && active && bySlope ? { regions: set.regions, bulletinOf: of, cursor } : null, atesOn());
    if (!d || !set || !cursor || !active) return;
    // Where the forecasts end: a neutral dashed line on top, the regions' colours exactly as issued beneath it.
    if (regionsArea) {
      const both = us.data().regions.length > 0;
      const name = both ? (ca ? 'Avalanche forecasts' : 'US avalanche centres') : 'Avalanche Canada';
      setCoverageBorder(map, regionsArea, name, both ? `${name} end here` : 'Avalanche Canada ends here');
    }
    const band = bandOf(opts.settings());
    for (const id of regionIds) {
      const b = of(id);
      const value = mapValue(b, cursor, band), edge = mapValue(b, cursor, 'highest');
      // Only a value that changed: any call, even with the same values, makes the map paint the whole 3D ground again,
      // and this runs about twice a second while the map moves.
      const has = map.getFeatureState({ source: 'avy-regions', id });
      if (has?.value !== value || has?.edge !== edge) map.setFeatureState({ source: 'avy-regions', id }, { value, edge });
    }
    document.body.dataset.avalancheMap = 'ready';
  }

  function addLayers(fillBefore?: string, lineBefore?: string) {
    const t = opts.theme();
    map.addSource('avy-regions', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'id' });
    map.addLayer({
      id: 'avy-fill', type: 'fill', source: 'avy-regions', layout: { visibility: 'none' },
      paint: {
        'fill-color': colourMatch('rgba(0,0,0,0)') as never,
        'fill-opacity': fillOpacity(false, true) as never,
      },
    }, fillBefore);
    // The slopes by band, over the whole-region fill and under the hillshade.
    slopes.addLayer(fillBefore);
    // A neutral casing under each outline keeps every colour (white, black) readable on the map.
    map.addLayer({
      id: 'avy-casing', type: 'line', source: 'avy-regions', layout: { visibility: 'none', 'line-join': 'round' },
      paint: { 'line-color': colorToken('surface', t), 'line-width': 1.5, 'line-opacity': 0.9 },
    }, lineBefore);
    map.addLayer({
      id: 'avy-line', type: 'line', source: 'avy-regions', layout: { visibility: 'none', 'line-join': 'round' },
      paint: { 'line-color': edgeMatch(colorToken('ink-2', t)) as never, 'line-width': 3, 'line-offset': -2.2 },
    }, lineBefore);
    // Special Public Avalanche Warnings: a dark dashed line round each warned area, named along it. Never a danger
    // colour: Avalanche Canada's red read as a High rating on the regions' own outlines (Kaden, Jan 1 2027).
    map.addSource('avy-spaw', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'avy-spaw-casing', type: 'line', source: 'avy-spaw', layout: { visibility: 'none', 'line-join': 'round' }, paint: { 'line-color': colorToken('surface', t), 'line-width': 5 } }, lineBefore);
    map.addLayer({ id: 'avy-spaw-line', type: 'line', source: 'avy-spaw', layout: { visibility: 'none', 'line-join': 'round' }, paint: { 'line-color': colorToken('ink', t), 'line-width': 2.5, 'line-dasharray': [3, 1.5] } }, lineBefore);
    // Its name beside the line on the warned side, level so it reads on any bend; the map keeps the names apart.
    map.addSource('avy-spaw-names', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: 'avy-spaw-label', type: 'symbol', source: 'avy-spaw-names',
      layout: {
        visibility: 'none', 'text-field': 'Special avalanche warning', 'text-size': 12, 'text-font': ['Noto Sans Regular'],
        'text-anchor': ['get', 'anchor'] as never, 'text-offset': ['get', 'offset'] as never, 'text-padding': 40,
      },
      paint: { 'text-color': colorToken('ink', t), 'text-halo-color': colorToken('surface', t), 'text-halo-width': 2 },
    });
    layersAdded = true;
    ates.addLayers(lineBefore);
    drawRegions();
    paint();
  }

  function recolour(t: Theme) {
    if (!layersAdded) return;
    map.setPaintProperty('avy-casing', 'line-color', colorToken('surface', t));
    map.setPaintProperty('avy-line', 'line-color', edgeMatch(colorToken('ink-2', t)) as never);
    map.setPaintProperty('avy-spaw-casing', 'line-color', colorToken('surface', t));
    map.setPaintProperty('avy-spaw-line', 'line-color', colorToken('ink', t));
    map.setPaintProperty('avy-spaw-label', 'text-color', colorToken('ink', t));
    map.setPaintProperty('avy-spaw-label', 'text-halo-color', colorToken('surface', t));
    ates.recolour(t);
  }

  /** Whether Avalanche Canada's area reaches the screen or holds the pin: only then are its bulletins asked for. */
  function canadaHere(): boolean {
    const pin = avalanchePin();
    return touches(forecastSource.area, boxOfBounds(onScreen(map))) || (!!pin && areaContains(forecastSource.area, pin.lon, pin.lat));
  }
  /** Whether either source's area reaches the screen or holds the pin. */
  function forecastsHere(): boolean {
    const here = canadaHere() || us.here(boxOfBounds(onScreen(map)), avalanchePin());
    setAvalancheOutside(!here);
    return here;
  }
  /**
   * Where the trees stop in Avalanche Canada's areas and the US zones (public/avalanche/treeline.json,
   * kept with the app for use without signal): the bands' heights once loaded.
   */
  let treelineLoading = false;
  async function loadTreeline(): Promise<void> {
    if (treeline() || treelineLoading) return;
    treelineLoading = true;
    try {
      const res = await fetch(new URL('avalanche/treeline.json', document.baseURI));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setTreeline(parseTreeline((await res.json()) as TreelineFile));
      document.body.dataset.treeline = 'ready';
      opts.onData();
      paint();
    } catch (err) {
      // The typical treeline for each part of BC stands in; asked again next time.
      console.warn('no treeline file', err);
    } finally {
      treelineLoading = false;
    }
  }

  /** Each source asked where its area is on screen. */
  function loadAll(): void {
    if (!forecastsHere()) return;
    void loadTreeline();
    if (canadaHere()) void loadForecasts();
    void us.load(boxOfBounds(onScreen(map)), avalanchePin(), online());
  }

  /** The layer is on screen (or not), at this cursor time. */
  function update(isActive: boolean, t: Date | null) {
    const was = active;
    active = isActive;
    cursor = t;
    ates.sync();
    if (!active) {
      if (was) { showMarkers([]); paint(); }
      return;
    }
    // Asked only where Canada or the US is on screen.
    loadAll();
    if (touches(minSource.area, boxOfBounds(onScreen(map)))) void loadReports(); else showMarkers([]);
    paint();
  }

  /**
   * A tap on the map while the layer is on (the pin has moved there): the
   * region's forecast fills the card (Kaden, Dec 15 2026), in place of a
   * window over the map.
   */
  function tapped(point: { x: number; y: number }, lngLat: { lng: number; lat: number }) {
    if (!active) return;
    // Terrain ratings first: a tap on a zone, line, point or area opens that.
    if (ates.tapped(point, lngLat)) return;
    if (!bulletinAt(lngLat.lng, lngLat.lat, undefined, cursor)) return;
    opts.onRegion();
  }

  function section(title: string, ...body: Node[]): HTMLElement {
    const g = el('div', 'group avy-section');
    g.append(el('span', 'group-title', title), ...body);
    return g;
  }

  // ---- A field report -------------------------------------------------------

  /** A report's photo, full screen; swipe sideways (or the arrow keys) for the next or previous one (Kaden, Dec 18 2026). */
  function openPhoto(r: FieldReport, first: number) {
    if (!r.images[first]) return;
    let i = first;
    const box = el('div', 'avy-photo-view');
    box.setAttribute('role', 'dialog');
    const close = el('button', 'avy-photo-close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close photo');
    close.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    const pic = el('img', 'avy-photo-large');
    pic.crossOrigin = 'anonymous';
    pic.decoding = 'async';
    pic.draggable = false;
    const cap = el('span', 'avy-photo-caption');
    const show = (k: number) => {
      const img = r.images[k];
      if (!img) return;
      i = k;
      box.setAttribute('aria-label', `Photo ${i + 1} of ${r.images.length}`);
      // Sized for the phone's screen, not the 2000 px original.
      pic.src = photoAt(img.url, Math.min(1600, Math.round(window.innerWidth * (window.devicePixelRatio || 1))));
      pic.alt = `Photo ${i + 1} from “${r.title}”`;
      cap.textContent = `${i + 1} / ${r.images.length} · ${r.author ?? 'MIN user'}`;
    };
    show(first);
    box.append(pic, cap, close);
    const done = () => { box.remove(); document.removeEventListener('keydown', key, true); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); }
      if (e.key === 'ArrowRight') { e.stopPropagation(); show(Math.min(r.images.length - 1, i + 1)); }
      if (e.key === 'ArrowLeft') { e.stopPropagation(); show(Math.max(0, i - 1)); }
    };
    close.addEventListener('click', done);
    // A sideways swipe: the photo follows the finger, then the next (or previous) one comes in.
    let x0: number | null = null, moved = false;
    box.style.touchAction = 'pan-y';
    box.addEventListener('pointerdown', (e) => { if (e.target === close || close.contains(e.target as Node)) return; x0 = e.clientX; moved = false; });
    box.addEventListener('pointermove', (e) => {
      if (x0 === null) return;
      const dx = e.clientX - x0;
      if (Math.abs(dx) > 8) moved = true;
      pic.style.transform = `translateX(${dx}px)`;
    });
    const end = (e: PointerEvent) => {
      if (x0 === null) return;
      const dx = e.clientX - x0;
      x0 = null;
      pic.style.transform = '';
      if (dx < -40) show(Math.min(r.images.length - 1, i + 1));
      else if (dx > 40) show(Math.max(0, i - 1));
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', () => { x0 = null; pic.style.transform = ''; });
    // A tap on the dark around the photo closes it; the end of a swipe does not.
    box.addEventListener('click', (e) => { if (e.target === box && !moved) done(); moved = false; });
    document.addEventListener('keydown', key, true);
    document.body.append(box);
    close.focus();
  }

  function openReport(r: FieldReport, origin: HTMLElement) {
    const body = el('div', 'panel-groups avy-report');
    const meta = el('div', 'avy-times');
    const fatal = r.kind === 'incident';
    if (fatal) {
      const lost = r.fatalities ? `${r.fatalities} ${r.fatalities === 1 ? 'fatality' : 'fatalities'}` : '';
      meta.append(
        el('span', '', [r.date, r.time].filter(Boolean).join(', ')),
        el('span', '', [r.activities.join(', '), lost].filter(Boolean).join(' · ')),
      );
      if (r.region) meta.append(el('span', '', r.region));
    } else {
      meta.append(
        el('span', '', [r.date, r.author ? `by ${r.author}` : ''].filter(Boolean).join(' · ')),
        el('span', '', [r.region, r.activities.join(', ')].filter(Boolean).join(' · ')),
      );
    }
    if (r.credentials) meta.append(el('span', '', r.credentials));
    body.append(meta);
    if (r.html?.trim()) body.append(section(fatal ? 'Description' : 'Conditions', issuedHtml(r.html)));
    if (r.facts?.length) {
      const dl = el('dl', 'avy-facts');
      for (const f of r.facts) { const row = el('div'); row.append(el('dt', '', f.label), el('dd', '', f.value)); dl.append(row); }
      body.append(section('The avalanche', dl));
    }
    if (r.text.trim()) {
      const t = el('p', 'avy-observations', r.text);
      body.append(section('Observations', t));
    }
    if (r.images.length) {
      const grid = el('div', 'avy-photos');
      r.images.forEach((img, i) => {
        const b = el('button', 'avy-thumb');
        b.type = 'button';
        b.setAttribute('aria-label', `Open photo ${i + 1} of ${r.images.length}`);
        const pic = el('img');
        pic.loading = 'lazy';
        pic.decoding = 'async';
        pic.crossOrigin = 'anonymous';
        pic.src = photoAt(img.url, 320);
        pic.alt = '';
        if (img.width && img.height) { pic.width = 320; pic.height = Math.round((320 * img.height) / img.width); }
        pic.addEventListener('error', () => { b.dataset.failed = 'true'; b.textContent = 'Photo could not load'; }, { once: true });
        b.append(pic);
        b.addEventListener('click', () => openPhoto(r, i));
        grid.append(b);
      });
      body.append(section(`Photos · ${r.images.length}`, grid));
    }
    const link = el('a', 'link-row avy-link');
    link.href = r.link;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const mcr = r.kind === 'mcr';
    link.append(el('span', '', mcr ? 'Open this report on mountainconditions.ca' : fatal ? 'View the full report on avalanche.ca' : 'Open this report on avalanche.ca'));
    body.append(link, el('p', 'panel-note', fatal
      ? `${incidentSource.attribution}. Shown as written. Kept on the phone for use without signal.`
      : `${mcr ? mcrSource.attribution : minSource.attribution}. Shown as written; not checked by Avalanche Canada or Tempest. Kept on the phone for use without signal.`));
    openPanel({ origin, title: r.title || (mcr ? 'Conditions report' : 'Field report'), caption: mcr ? 'Mountain Conditions Report' : fatal ? 'Fatal avalanche incident · this season' : 'Mountain Information Network report', body, onClose: () => origin.remove() });
    document.body.dataset.avalanchePanel = 'report';
  }

  /** The top bar's line while the layer is on: the pin's bulletin and its age. */
  function ageLine(lon: number, lat: number): { text: string; stale: boolean } {
    const d = avalancheData();
    if (!d) {
      if (!forecastsHere()) return { text: 'Avalanche forecasts cover Canada and the US only', stale: false };
      if (loading || us.loading()) return { text: canadaHere() ? 'Loading Avalanche Canada…' : 'Loading the US avalanche centres…', stale: false };
      if (!online()) return { text: 'Saved data only is on · no avalanche copy kept yet', stale: true };
      if (!canadaHere()) return { text: `avalanche.org did not answer (${us.data().failure ?? 'not asked yet'}) · tap to retry`, stale: true };
      return { text: `Avalanche Canada did not answer (${lastFailure ?? 'not asked yet'}) · tap to retry`, stale: true };
    }
    // The copy kept on the phone: shown with when it was fetched, never hidden.
    const here = bulletinAt(lon, lat);
    const usHere = !!here && isUsRegion(here.region.id);
    const u = us.data();
    if (usHere && u.kept && u.fetchedAt) return { text: `avalanche.org · kept copy from ${formatWhen(u.fetchedAt, new Date())} · tap to retry`, stale: true };
    if (!usHere && showingKept && ca) return { text: `Avalanche Canada · kept copy from ${formatWhen(ca.fetchedAt, new Date())} · tap to retry`, stale: true };
    const b = here?.bulletin;
    const now = new Date();
    if (!b) return { text: `${d.source} · fetched ${formatWhen(d.fetchedAt, now)}`, stale: false };
    const expired = b.validUntil < now;
    return { text: `${b.owner} · issued ${b.issued > now ? `for ${formatDateTime(b.issued, b.timeZone)}` : formatRelative(b.issued, now)}${expired ? ' · expired' : ''}`, stale: expired };
  }

  /** Ask again now (a tap on the top bar's line after a failure). */
  const retry = () => { reports = null; us.retry(); if (canadaHere()) void loadForecasts(true); void us.load(boxOfBounds(onScreen(map)), avalanchePin(), online()); void loadReports(); ates.retry(); };
  const needsRetry = () => !avalancheData() || showingKept || us.data().kept;
  return { addLayers, update, /** The pin stands somewhere else: a US zone's full forecast is asked for the pin's own zone. */ pinMoved: () => { if (active) loadAll(); }, tapped, recolour, ageLine, retry, needsRetry, /** The past days again, where they did not come. */ history: () => { void loadHistory(); }, /** The bulletins only (the forecast summary window's strip), without showing the layer. */ load: () => { loadAll(); }, atesLegend: (doc: Document) => (atesOn() ? ates.legend(doc) : null), refresh: () => { loadAll(); if (touches(minSource.area, boxOfBounds(onScreen(map)))) void loadReports(); paint(); }, close: closePanel };
}

/** Where an area's name may stand along its outline, about every 0.1 degree, each with the anchor that puts it inside the area. */
function edgeNames(area: ForecastRegion) {
  const g = area.geometry, step = 0.08;
  const sides = [['left', step, 0], ['right', -step, 0], ['top', 0, -step], ['bottom', 0, step]] as const;
  const out: { type: 'Feature'; properties: { anchor: string; offset: [number, number] }; geometry: { type: 'Point'; coordinates: [number, number] } }[] = [];
  for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    let far = Infinity, last: number[] | null = null;
    for (const p of poly[0] ?? []) {
      if (last) far += Math.hypot(p[0]! - last[0]!, p[1]! - last[1]!);
      last = p;
      if (far < 0.1) continue;
      const side = sides.find(([, dx, dy]) => regionContains(area, p[0]! + dx, p[1]! + dy));
      if (!side) continue;
      out.push({ type: 'Feature', properties: { anchor: side[0], offset: [Math.sign(side[1]) * 0.6, -Math.sign(side[2]) * 0.6] }, geometry: { type: 'Point', coordinates: [p[0]!, p[1]!] } });
      far = 0;
    }
  }
  return out;
}

/** A polygon's bounding box, [west, south, east, north]. */
function bboxOf(g: ForecastRegion['geometry']): ForecastRegion['bbox'] {
  const pts = (g.type === 'Polygon' ? g.coordinates.flat() : g.coordinates.flat(2)) as number[][];
  const xs = pts.map((p) => p[0]!), ys = pts.map((p) => p[1]!);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
