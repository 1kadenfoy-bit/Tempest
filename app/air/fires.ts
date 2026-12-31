// The Air quality layer's fires: the fire locations of each service
// (fire-services.ts), asked where its part of the world is on screen, as
// neutral marks (a flame on a plate, the same for every fire: no service's
// own status colours were found published, so the status is given in words), their mapped perimeters as thin outlines, and a panel with the fire
// as issued when a mark is tapped. Which fires show follows the time cursor:
// the fires whose issued dates say they were burning that day, and from the
// present hour on every fire not declared out (core/air/fires.ts).
//
// Kept on the phone (app/data/kept-fetch.ts): the latest lists, so without
// signal the fires still show, with the time they were fetched.
import type { Map as MapLibreMap, GeoJSONSource } from 'maplibre-gl';
import { placeDate, burningAt, fireTitle, type Fire, type FirePerimeter } from '../../core/air/fires';
import { formatHectares, formatIssuedWeekday, formatWhen } from '../../core/units/format';
import { centreName } from '../../adapters/bc-wildfire/fires';
import { areaContains, touches, type Box } from '../../core/sources/area';
import { fetchKept, keptAnswer, failureReason } from '../data/kept-fetch';
import { FIRE_SERVICES, type FireService } from './fire-services';
import { openPanel } from '../shell/panel';
import { colorToken, type Theme } from '../theme/tokens';
import { anchorAt } from '../avalanche/dom';
import { el } from '../shell/dom';

/** The services refresh every 5 to 15 minutes; asking every 30 is polite. */
const TTL = 30 * 60_000;
/** Perimeters are asked for the largest fires only, so the address stays short. */
const MAX_PERIMETERS = 120;

const FLAME = 'M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1.2-3.6 2.4-4.6.2 1.6.9 2.6 2 3.1-.5-3.3.2-5.9.6-8.5z';

export interface FiresOptions {
  theme(): Theme;
  online(): boolean;
  onData(): void;
}

/** What is held of one service. */
interface Held {
  service: FireService;
  list: Fire[];
  perimeters: FirePerimeter[];
  fetchedAt: Date | null;
  kept: boolean;
  at: number;
  loading: Promise<void> | null;
  failure: string | null;
}

const dateText = (d: string | null) => {
  if (!d) return '';
  const t = new Date(`${d}T12:00:00Z`);
  return Number.isNaN(t.getTime()) ? d : new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(t);
};

export function setupFires(map: MapLibreMap, opts: FiresOptions) {
  const all: Held[] = FIRE_SERVICES.map((service) => ({ service, list: [], perimeters: [], fetchedAt: null, kept: false, at: 0, loading: null, failure: null }));
  /** The service of the place the pin is in. */
  let mine: Held | null = null;
  let added = false;
  let shown = false;
  let showPerimeters = true;
  let cursor: Date | null = null;

  /** The flame plate, drawn on the device in the theme's ink and surface. */
  function image(t: Theme): ImageData {
    const s = 2, size = 26 * s;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    g.beginPath(); g.arc(size / 2, size / 2, size / 2 - s, 0, Math.PI * 2);
    g.fillStyle = colorToken('surface', t); g.fill();
    g.lineWidth = 1.5 * s; g.strokeStyle = colorToken('ink', t); g.stroke();
    g.translate(size / 2 - 12 * 0.75 * s, size / 2 - 12.5 * 0.75 * s);
    g.scale(0.75 * s, 0.75 * s);
    g.fillStyle = colorToken('ink', t);
    g.fill(new Path2D(FLAME));
    return g.getImageData(0, 0, size, size);
  }

  function addLayers(before?: string) {
    const t = opts.theme();
    map.addImage('air-fire', image(t), { pixelRatio: 2 });
    map.addSource('air-perimeters', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'air-perimeters-fill', type: 'fill', source: 'air-perimeters', layout: { visibility: 'none' }, paint: { 'fill-color': colorToken('ink', t), 'fill-opacity': 0.08 } }, before);
    map.addLayer({ id: 'air-perimeters-line', type: 'line', source: 'air-perimeters', layout: { visibility: 'none', 'line-join': 'round' }, paint: { 'line-color': colorToken('ink', t), 'line-width': 1.4, 'line-opacity': 0.85 } }, before);
    map.addSource('air-fires', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: 'air-fires', type: 'symbol', source: 'air-fires',
      layout: {
        visibility: 'none', 'icon-image': 'air-fire', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
        // A fire of note (BC Wildfire's own flag) a little larger.
        'icon-size': ['case', ['get', 'note'], 1.25, 0.9],
        'symbol-sort-key': ['case', ['get', 'note'], 1, 0],
      },
    });
    added = true;
    draw();
  }

  function recolour(t: Theme) {
    if (!added) return;
    map.updateImage('air-fire', image(t));
    map.setPaintProperty('air-perimeters-fill', 'fill-color', colorToken('ink', t));
    map.setPaintProperty('air-perimeters-line', 'line-color', colorToken('ink', t));
  }

  /** The fires to show at the cursor's time (ids), or all fetched when there is no cursor. */
  const visible = (): Fire[] => all.flatMap((h) => h.list).filter((f) => !cursor || burningAt(f, cursor, new Date()));

  function draw() {
    if (!added) return;
    const vis = shown ? 'visible' : 'none';
    map.setLayoutProperty('air-fires', 'visibility', vis);
    map.setLayoutProperty('air-perimeters-fill', 'visibility', shown && showPerimeters ? 'visible' : 'none');
    map.setLayoutProperty('air-perimeters-line', 'visibility', shown && showPerimeters ? 'visible' : 'none');
    if (!shown) return;
    const fires = visible();
    (map.getSource('air-fires') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: fires.map((f) => ({ type: 'Feature' as const, properties: { id: f.id, note: f.ofNote }, geometry: { type: 'Point' as const, coordinates: [f.lon, f.lat] } })),
    });
    const ids = new Set(fires.map((f) => f.id));
    (map.getSource('air-perimeters') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection', features: all.flatMap((h) => h.perimeters).filter((p) => ids.has(p.properties.fire)) as never[],
    });
    document.body.dataset.airFires = String(fires.length);
  }

  async function loadPerimeters(h: Held) {
    const big = [...h.list].filter((f) => (f.sizeHa ?? 0) >= 1).sort((a, b) => (b.sizeHa ?? 0) - (a.sizeHa ?? 0)).slice(0, MAX_PERIMETERS).map((f) => f.id), name = `${h.service.id}-fire-perimeters`;
    if (!big.length) { h.perimeters = []; return; }
    try {
      const got = opts.online() ? await fetchKept(h.service.perimetersUrl(big), name) : await keptAnswer(name);
      if (got) h.perimeters = h.service.parsePerimeters(got.json);
    } catch (err) {
      console.warn('no fire perimeters', err);
    }
  }

  function load(h: Held, force = false): Promise<void> {
    if (!force && Date.now() - h.at < TTL && h.fetchedAt) return Promise.resolve();
    return (h.loading ??= (async () => {
      try {
        const name = `${h.service.id}-fires`, got = opts.online() ? await fetchKept(h.service.pointsUrl(new Date()), name) : await keptAnswer(name);
        if (got) {
          h.list = h.service.parsePoints(got.json);
          h.fetchedAt = got.fetchedAt;
          h.kept = got.kept;
          h.failure = got.kept ? 'no answer' : null;
          h.at = got.kept ? 0 : Date.now();
          await loadPerimeters(h);
        } else if (!h.fetchedAt) {
          h.failure = 'saved data only';
        }
      } catch (err) {
        console.warn('no wildfires', err);
        h.failure = failureReason(err);
      } finally {
        h.loading = null;
        document.body.dataset.airFiresLoaded = all.some((x) => x.fetchedAt) ? 'ready' : 'error';
        opts.onData();
        draw();
      }
    })());
  }

  let seen: Held[] = [];
  /** Shown (layer on and the switch on), at this cursor time. A service is asked only where its area reaches the screen (globe task 10). */
  function update(isShown: boolean, perim: boolean, t: Date | null, screen: Box, pin: { lon: number; lat: number } | null) {
    const changed = isShown !== shown || perim !== showPerimeters || t?.getTime() !== cursor?.getTime();
    shown = isShown;
    showPerimeters = perim;
    cursor = t;
    mine = (pin && all.find((h) => areaContains(h.service.area, pin.lon, pin.lat))) || null;
    seen = all.filter((h) => touches(h.service.area, screen));
    if (shown) for (const h of seen) void load(h);
    if (changed) draw();
  }

  /** A tap on the map: a fire mark opens its panel. True when one was hit. */
  function tapped(point: { x: number; y: number }): boolean {
    if (!shown || !added) return false;
    const hit = map.queryRenderedFeatures([[point.x - 10, point.y - 10], [point.x + 10, point.y + 10]], { layers: ['air-fires'] })[0];
    const h = hit && all.find((x) => x.list.some((f) => f.id === hit.properties?.id)), f = h?.list.find((x) => x.id === hit?.properties?.id);
    if (!h || !f) return false;
    const r = map.getContainer().getBoundingClientRect();
    open(h, f, anchorAt(r.left + point.x, r.top + point.y));
    return true;
  }

  function open({ service, perimeters, fetchedAt, kept }: Held, f: Fire, origin: HTMLElement) {
    const now = new Date();
    const body = el('div', 'panel-groups air-fire');
    // Shown as burning on a past day, but declared out since: say so, so the status words are not misread.
    if (cursor && f.out && f.out > placeDate(cursor)) {
      body.append(el('p', 'avy-flag', `By its issued dates this fire was burning on ${formatIssuedWeekday(placeDate(cursor))} ${dateText(placeDate(cursor)).replace(/, \d{4}$/, '')}, the day under the time cursor. It has since been declared out; the status below is the latest issued.`));
    }
    const facts: [string, string][] = [
      ['Status (latest)', f.status || '–'],
      ['Fire number', f.id],
      ['Size', f.sizeHa === null ? '–' : formatHectares(f.sizeHa)],
      ['Discovered', dateText(f.ignition) || '–'],
    ];
    if (f.out) facts.push(['Declared out', dateText(f.out)]);
    if (f.cause) facts.push(['Cause', f.cause]);
    if (f.centre !== null) facts.push(['Fire centre', centreName(f.centre)]);
    if (f.response) facts.push(['Response', f.response]);
    if (f.type && f.type !== 'Fire') facts.push(['Type', f.type]);
    if (f.ofNote) facts.push(['Wildfire of note', 'Yes']);
    const per = perimeters.find((p) => p.properties.fire === f.id);
    if (per) facts.push(['Perimeter', `${per.properties.ha === null ? '' : `${formatHectares(per.properties.ha)}, `}mapped ${dateText(per.properties.mapped)}${per.properties.how ? ` (${per.properties.how})` : ''}`]);
    const dl = el('dl', 'avy-facts');
    for (const [k, v] of facts) dl.append(el('dt', '', k), el('dd', '', v));
    const g = el('div', 'group');
    g.append(el('span', 'group-title', `As issued by ${service.name}`), dl);
    body.append(g);
    {
      const link = el('a', 'link-row avy-link');
      link.href = f.url || service.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.append(el('span', '', f.url ? `Open this fire on ${service.name}’s map` : `Open the maps of ${service.name}`));
      body.append(link);
    }
    body.append(el('p', 'panel-note', `${service.attribution}. ${service.terms} Fetched ${fetchedAt ? formatWhen(fetchedAt, now) : '–'}${kept ? ' (the copy kept on the phone)' : ''}.`));
    openPanel({ origin, title: fireTitle(f), caption: `Wildfire ${f.id} · as issued`, body, onClose: () => origin.remove() });
    document.body.dataset.airPanel = f.id;
  }

  return {
    addLayers, recolour, update, tapped,
    /** Every fire held, with when the pin's own service was fetched; null until it has answered. */
    held: () => (mine?.fetchedAt ? { list: all.flatMap((h) => h.list), fetchedAt: mine.fetchedAt, kept: mine.kept } : null),
    /** Who lists the fires where the pin is. */
    from: () => mine?.service.name ?? null,
    retry: () => { for (const h of seen) void load(h, true); },
    get failure() { return mine?.failure ?? null; },
  };
}
