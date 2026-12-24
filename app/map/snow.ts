// Snow on the ground (Maps section): the mountains drawn white above the day's
// snow line, so the map looks the way the mountains do on the day being looked at.
//
// The line is the app's own estimate. The models give one snow depth for each
// of their cells (HRDPS 2.5 km for its two days; GFS 13 km after that and
// elsewhere), which smooths peaks and valleys together, while snow here mostly
// follows height. So the height that best splits the cells with snow from those
// without, over the country around the middle of the screen, is drawn as the
// line (core/sun/correction.ts, the same line the Sun layer counts with), with a
// soft edge. It is a picture of the ground, not a reading: nothing else in the
// app is worked out from it.
//
// Drawn in 3D only: it covers the whole screen once more, which a machine
// without a graphics chip has no time for.
import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl';
import { S } from '../state';
import { snowLine } from '../../core/sun/correction';
import { dayKey } from '../../core/sun/state';
import type { GridRequest } from '../../core/geo/grid-request';
import type { Theme } from '../theme/tokens';
import { savedOnlyActive } from '../data/connection';
import { heightsOn, snowDepths } from '../weather/snow-depth';
import { elevationMosaic } from './elevation';
import { L } from './layer-ids';
import { threeDHere } from './three-d';

/** Snow in daylight, and as it looks on the dark map. */
export const SNOW: Record<Theme, string> = { light: '244, 248, 251', dark: '206, 219, 230' };
/** How white full snow is: a little ground still shows through. */
const FULL = 0.9;
/** The line's soft edge, in metres either side: patches below it, bare ground above it. */
const EDGE_M = 250;
/** Lines closer together than this are the same line: a small pan does not redraw the ground. */
const STEP_M = 25;
/** Cells to a side of the box the line is worked out over, and the ground each stands for. */
const CELLS = 24;
const CELL_KM = 2.5;
/** Fades in over a zoom: further out one line cannot stand for coast and interior at once. */
const FROM_ZOOM = 7;
const FULL_ZOOM = 8;
const SETTLE_MS = 300;

/** The box around the middle of the screen, wider from further out, moved in steps so small pans ask for nothing new. */
function around(lng: number, lat: number, zoom: number): GridRequest {
  const half = zoom >= 10 ? 0.25 : zoom >= 9 ? 0.5 : 1;
  const step = half * 0.4;
  const y = Math.round(lat / step) * step, x = Math.round(lng / step) * step;
  const wide = half / Math.cos((y * Math.PI) / 180);
  return { bbox: [x - wide, y - half, x + wide, y + half], nx: CELLS, ny: CELLS, key: `snow|${half}|${x.toFixed(2)},${y.toFixed(2)}`, shift: 0, spacing: (2 * half) / CELLS };
}

/** White above the line, clear below it: a colour for each height, as the map's height-coloured layer takes it. */
export function snowRamp(line: number, theme: Theme): ExpressionSpecification {
  const white = (a: number) => `rgba(${SNOW[theme]}, ${a})`;
  // Snow all the way down: the same white at every height.
  const at = Number.isFinite(line) ? line : -10_000;
  return ['interpolate', ['linear'], ['elevation'], at - EDGE_M, white(0), at + EDGE_M, white(FULL)] as ExpressionSpecification;
}

class GroundSnow {
  private map: MapLibreMap | null = null;
  /** Wanted on the map: the Map options switch is on, and the ground is not the satellite picture. */
  private wanted = true;
  /** The line now drawn (m; −Infinity: white all the way down), or null for no snow. */
  private line: number | null = null;
  private seq = 0;
  private timer = 0;

  /** The line the map shows now (m; −Infinity: snow all the way down), or null for no snow. */
  now(): number | null { return this.wanted ? this.line : null; }

  /** Adds the layer over the ground's colours and under its cliffs, water, shading and weather. */
  attach(map: MapLibreMap): void {
    if (!threeDHere()) return;
    this.map = map;
    map.addLayer({
      id: L.snow, type: 'color-relief', source: 'terrain-dem', minzoom: FROM_ZOOM, layout: { visibility: 'none' },
      paint: { 'color-relief-color': snowRamp(0, S.settings.theme()), 'color-relief-opacity': ['interpolate', ['linear'], ['zoom'], FROM_ZOOM, 0, FULL_ZOOM, 1] },
    }, L.cliffs);
    const later = () => { clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.update(), SETTLE_MS); };
    map.on('moveend', later);
    let day = '';
    S.cursor.subscribe(() => { const d = S.cursor.time ? dayKey(S.cursor.time) : ''; if (d !== day) { day = d; later(); } });
    later();
  }

  /** Shows or hides the snow (the map's settings, app/map/map-settings.ts). */
  setShown(on: boolean): void {
    const back = on && !this.wanted;
    this.wanted = on;
    this.draw();
    // The view may have moved while it was hidden.
    if (back) void this.update();
  }

  /** The line for the view and the day, then the ground redrawn if it moved. */
  private async update(): Promise<void> {
    const map = this.map;
    if (!map || !this.wanted || map.getZoom() < FROM_ZOOM || !navigator.onLine || savedOnlyActive()) return;
    const mine = ++this.seq;
    const c = map.getCenter();
    const req = around(c.lng, c.lat, map.getZoom());
    const [snow, ground] = await Promise.all([snowDepths(S.cursor.time ?? new Date(), req), elevationMosaic(req.bbox, Math.min(10, map.getZoom())).catch(() => null)]);
    if (mine !== this.seq) return;
    const line = snow && ground ? snowLine(heightsOn(ground, req, CELL_KM), snow.depths) : null;
    const next = line === null || line === Infinity ? null : Number.isFinite(line) ? Math.round(line / STEP_M) * STEP_M : line;
    if (next === this.line) return;
    this.line = next;
    this.draw();
  }

  /** The line as drawn (m; −Infinity: white all the way down), or null while no snow is. */
  get shownLine(): number | null { return this.wanted ? this.line : null; }

  /** Draws the line as it stands: after a change of it, of the theme, or of the switch. */
  draw(): void {
    const map = this.map;
    if (!map?.getLayer(L.snow)) return;
    const on = this.wanted && this.line !== null;
    if (on) map.setPaintProperty(L.snow, 'color-relief-color', snowRamp(this.line!, S.settings.theme()));
    map.setLayoutProperty(L.snow, 'visibility', on ? 'visible' : 'none');
    document.body.dataset.snowLine = on ? String(this.line) : '';
  }
}

export const groundSnow = new GroundSnow();
