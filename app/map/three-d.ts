// The map in 3D (Maps section): the ground raised at its true height, the lean
// that goes with each zoom, the gestures, the compass, and 3D buildings
// (docs/spikes/3d-terrain.md).
//
// The map is always in 3D. Over a whole region it lies nearly flat; coming
// closer it leans in, until it looks along the mountains with the sky behind
// them. Two fingers moving up or down lean it more or less, twisting turns it,
// and what a person chose stays while zooming.
//
// The ground is raised on the same Mapterhorn tiles the hillshade uses. The
// weather fills drape over it (render/grid-gl/terrain-drape.ts), as do the
// hillshade, contours and the snow or freezing line. 3D buildings raise the
// base map's building footprints by their stored heights.
//
// The round compass is there only while the map is turned or lies flat (Kaden,
// Dec 24 2026: "there should be less buttons on the main page"): it turns north
// up, and leans a flat map back in.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { DRAWN_FAR, LEANING } from '../../core/geo/leaning-view';
import type { Theme } from '../theme/tokens';
import { icons } from '../shell/icons';
import { DrapeKeeper, halveDrapes, keepDrapes, layerTypes } from './drape-keeper';
import { TERRAIN_3D_SOURCE } from './terrain';
import { FLAT_FROM } from './globe';
import { drawRoofImages, groundInView, roofPattern, roofSnow } from './roofs';
import { addWindowImages, wallPattern } from './windows';

export interface ThreeDState { terrain: boolean; buildings: boolean }

/** True height. The mountains here need no help, and the fills' heights stay honest to the eye. */
const EXAGGERATION = 1;
/**
 * The lean at each zoom, in degrees from straight down: none over a continent, a relief map over a region, along the
 * mountains close in. Leaning less from further out also keeps the far ground, and the memory it takes, in bounds.
 */
const LEANS: readonly [zoom: number, degrees: number][] = [[5, 0], [8, 38], [10, 56], [11.5, 71], [12, 74], [14, 70], [16, 60], [18, 68]];
/** How far past the lean of its zoom two fingers can take the map. */
const MOST_LEAN = 1.1;
/** The most the map leans at all: past it the ground is only a line under the sky. */
export const MAX_LEAN = 80;
/** How much of the scene a tall phone screen takes in, top to bottom, in degrees. The library's own 37 cuts off the horizon. */
const FIELD_OF_VIEW = 52;
/**
 * The ground is raised from this zoom. Further out a mountain is a few pixels tall, and each raised piece of ground
 * costs a picture of its own in memory. It is let go again a little further out, so a view on the edge does not flicker.
 */
const RAISED_FROM = 8;
const RAISED_UNTIL = 7.5;
/**
 * From this zoom buildings are raised (Kaden, Dec 22 2026: he never saw them, they began at zoom 14). The base map holds
 * the largest from zoom 11 and more with each zoom, most of them by 14.
 */
const BUILDINGS_MINZOOM = 11;
/**
 * Their true height from zoom 15; further out they are drawn taller, up to four times, so a tower is not a speck. They
 * rise out of the ground as the map comes closer, and never stand there all at once (Kaden, Dec 27 2026: "I'd like to
 * minimize popin").
 */
const HEIGHT_SCALE: readonly [zoom: number, times: number][] = [[BUILDINGS_MINZOOM, 0], [11.7, 3.8], [13, 2.5], [15, 1]];
const raised = (metres: unknown) => ['interpolate', ['linear'], ['zoom'], ...HEIGHT_SCALE.flatMap(([z, k]) => [z, ['*', k, metres]])] as never;
/** Footprints the source gives no height: about two storeys. */
const DEFAULT_HEIGHT_M = 6;
const BUILDINGS_LAYER = 'buildings-3d';
/** From this zoom the walls have windows (app/map/windows.ts) and the roofs are a layer of their own over them. */
const WINDOWS_FROM = 15;
const WALLS_LAYER = 'buildings-walls';
const ROOFS_LAYER = 'buildings-roofs';
/** Further out a snowy roof is plain white over the building's own colour; a dry one needs nothing. */
const FAR_ROOFS_LAYER = 'buildings-roofs-far';
const HEIGHT = ['coalesce', ['get', 'height'], DEFAULT_HEIGHT_M];
const BASE = ['coalesce', ['get', 'min_height'], 0];

/** The names browsers give a graphics driver that is really the processor. */
const NO_CHIP = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/** The graphics driver's name, or '' where the browser keeps it to itself. */
function graphicsName(): string {
  const g = document.createElement('canvas').getContext('webgl2');
  if (!g) return '';
  const unmasked = g.getExtension('WEBGL_debug_renderer_info');
  const name = String(g.getParameter(unmasked ? unmasked.UNMASKED_RENDERER_WEBGL : g.RENDERER) ?? '');
  g.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/**
 * Whether the map is in 3D here. On a machine without a graphics chip one leaning frame takes from a second to a
 * minute, so there the map stays flat and everything else works the same. `?3d` on the address draws it in 3D anyway.
 */
export function drawsIn3d(search: string, graphics: string): boolean {
  return new URLSearchParams(search).has('3d') || !NO_CHIP.test(graphics);
}
let graphics: string | null = null;
const ownGraphics = (): string => (graphics ??= graphicsName()); // asked for once
/** The answer for this device. */
export const threeDHere = (): boolean => drawsIn3d(location.search, ownGraphics());
/** Whether the processor does the drawing here, for want of a graphics chip. */
export const drawnByProcessor = (): boolean => NO_CHIP.test(ownGraphics());

/** The lean of a zoom, in degrees. */
export function leanAt(zoom: number): number {
  const next = LEANS.findIndex(([z]) => z >= zoom);
  if (next === 0) return LEANS[0]![1];
  if (next < 0) return LEANS.at(-1)![1];
  const [z0, a] = LEANS[next - 1]!, [z1, b] = LEANS[next]!;
  return a + ((b - a) * (zoom - z0)) / (z1 - z0);
}

/**
 * Keeps the lean while the map zooms. The map asks before each change of its camera: a change that leaves the lean as
 * it was keeps its share of the zoom's own lean, so the map tips up coming closer and lies down going away; a change
 * of the lean itself (two fingers, the compass, a view put back) becomes the new share.
 */
export class LeanKeeper {
  private share = 1;
  private asked = NaN;
  private given = NaN;

  next(zoom: number, asked: number): number {
    const same = (a: number) => Math.abs(asked - a) < 0.01;
    const own = leanAt(zoom);
    if (!same(this.asked) && !same(this.given) && own > 1) this.share = Math.min(MOST_LEAN, asked / own);
    this.asked = asked;
    this.given = Math.min(MAX_LEAN, own * this.share);
    return this.given;
  }
}

/** The library's camera, as handed to the app before each change: how far it draws can be set on it. */
interface Camera { zoom: number; pitch: number; cameraToCenterDistance?: number; overrideNearFarZ?(near: number, far: number): void; clearNearFarZOverride?(): void }

/**
 * Draws the ground far ahead (DRAWN_FAR), so ridge stands behind ridge into the haze. The
 * library ends the ground a little past the middle of the map when a card pushes that middle up the screen, as it
 * counts the horizon from the middle of the whole screen. Its own distance stays wherever this cannot be set.
 */
function drawFar(next: Camera, height: number): void {
  const middle = next.cameraToCenterDistance;
  if (!middle || !next.overrideNearFarZ || !next.clearNearFarZOverride) return;
  // The near limit is the library's own; the far one is a little past DRAWN_FAR, for valleys below the middle's height.
  if (next.pitch >= LEANING && next.zoom >= FLAT_FROM) next.overrideNearFarZ(height / 50, (DRAWN_FAR + 0.5) * middle);
  else next.clearNearFarZOverride();
}

interface VectorLayerMeta { id?: unknown; fields?: Record<string, unknown> }

/** The base map holds building footprints with heights (Protomaps `buildings` layer, `height` field). */
export function hasBuildingHeights(vectorLayers: unknown[] | undefined): boolean {
  return Boolean(vectorLayers?.some((l) => {
    const m = l as VectorLayerMeta | null;
    return m?.id === 'buildings' && typeof m.fields === 'object' && 'height' in m.fields;
  }));
}

const northUp = (map: MapLibreMap) => Math.abs(map.getBearing()) < 0.5;
const straightDown = (map: MapLibreMap) => map.getPitch() < 0.5;

/** Raised buildings: neutral (colour is for data), the taller the lighter, so a skyline reads against its streets. */
const BUILDINGS: Record<Theme, readonly [low: string, tall: string]> = { dark: ['#7A8389', '#AEB6BB'], light: ['#D6D4CD', '#F7F6F2'] };
/** The height at which a building is as light as they get (m). */
const TALL_M = 120;
const buildingColour = (theme: Theme) => ['interpolate', ['linear'], ['coalesce', ['get', 'height'], DEFAULT_HEIGHT_M], 0, BUILDINGS[theme][0], TALL_M, BUILDINGS[theme][1]] as never;

type Rgb = [number, number, number];
const rgbOf = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)) as Rgb;
/** The far roofs' colour with this much snow. */
const farRoof = (theme: Theme, snow: number, white: Rgb) => `rgb(${rgbOf(BUILDINGS[theme][0]).map((c, k) => Math.round(c + (white[k]! - c) * snow)).join(', ')})`;

export function setupThreeD(map: MapLibreMap, bar: HTMLElement, theme: () => Theme) {
  const compass = document.createElement('button');
  compass.className = 'thumb';
  compass.id = 'reset-view';
  compass.innerHTML = icons.compass;
  compass.hidden = true;
  bar.append(compass);
  compass.addEventListener('click', () => {
    if (!northUp(map)) map.easeTo({ bearing: 0, duration: 500 });
    else map.easeTo({ pitch: leanAt(map.getZoom()), duration: 700 });
  });
  const needle = compass.querySelector('svg')!;
  /** The library's own field of view, for the flat map. */
  const flatView = map.getVerticalFieldOfView();
  let state: ThreeDState = { terrain: false, buildings: false };
  const sync = () => {
    const words = northUp(map) ? 'Lean the map back' : 'Turn north up';
    if (compass.getAttribute('aria-label') !== words) compass.setAttribute('aria-label', words);
    // Far out the map lies flat of itself, with nothing to lean back to.
    compass.hidden = !state.terrain || (northUp(map) && !(straightDown(map) && leanAt(map.getZoom()) > 1));
    needle.style.transform = `rotate(${-map.getBearing()}deg)`;
    document.body.dataset.tilted = String(!(northUp(map) && straightDown(map)));
  };
  map.on('move', sync);

  const keeper = new DrapeKeeper(layerTypes(map), TERRAIN_3D_SOURCE);
  /** Raises the ground, or lets it go, for the zoom the map is at. */
  const raise = () => {
    const from = map.getTerrain() ? RAISED_UNTIL : RAISED_FROM;
    const want = state.terrain && map.getZoom() >= from && Boolean(map.getSource(TERRAIN_3D_SOURCE));
    if (want === Boolean(map.getTerrain())) return;
    map.setTerrain(want ? { source: TERRAIN_3D_SOURCE, exaggeration: EXAGGERATION } : null);
    if (want) { halveDrapes(map); keepDrapes(map, keeper); }
  };
  map.on('moveend', raise);

  const gestures = (on: boolean) => {
    for (const h of [map.touchPitch, map.dragRotate]) if (on) h.enable(); else h.disable();
    if (on) map.touchZoomRotate.enableRotation(); else map.touchZoomRotate.disableRotation();
  };

  /** How much snow lies on the roofs now, and its colour. */
  let snow = 0;
  let white: Record<Theme, Rgb> = { light: [255, 255, 255], dark: [255, 255, 255] };
  /** The far roofs are first built where there is snow. From then on they are only left undrawn without it: taking them out would build every piece again. */
  let farBuilt = false;
  const farRoofs = (t: Theme) => {
    if (!map.getLayer(FAR_ROOFS_LAYER)) return;
    farBuilt ||= snow > 0;
    map.setPaintProperty(FAR_ROOFS_LAYER, 'fill-extrusion-color', farRoof(t, snow, white[t]));
    map.setPaintProperty(FAR_ROOFS_LAYER, 'fill-extrusion-opacity', snow > 0 ? 1 : 0);
    map.setLayoutProperty(FAR_ROOFS_LAYER, 'visibility', state.buildings && farBuilt ? 'visible' : 'none');
  };

  const buildings = (on: boolean) => {
    if (on && !map.getLayer(BUILDINGS_LAYER)) {
      // Over every line on the ground and under the labels. Lines on both sides of the buildings would be painted onto
      // the ground in two rounds, each with its own texture for every piece of it.
      const layers = map.getStyle().layers;
      const lastLine = layers.map((l) => l.type).lastIndexOf('line');
      const firstLabel = layers.slice(lastLine + 1).find((l) => l.type === 'symbol')?.id;
      addWindowImages(map);
      drawRoofImages(map, snow, white);
      const shape = { type: 'fill-extrusion', source: 'protomaps', 'source-layer': 'buildings' } as const;
      map.addLayer({
        ...shape, id: BUILDINGS_LAYER, minzoom: BUILDINGS_MINZOOM, maxzoom: WINDOWS_FROM,
        paint: { 'fill-extrusion-color': buildingColour(theme()), 'fill-extrusion-height': raised(HEIGHT), 'fill-extrusion-base': raised(BASE), 'fill-extrusion-opacity': 1 },
      }, firstLabel);
      map.addLayer({
        ...shape, id: FAR_ROOFS_LAYER, minzoom: BUILDINGS_MINZOOM, maxzoom: WINDOWS_FROM, layout: { visibility: 'none' },
        paint: { 'fill-extrusion-color': farRoof(theme(), snow, white[theme()]), 'fill-extrusion-height': raised(HEIGHT), 'fill-extrusion-base': raised(HEIGHT), 'fill-extrusion-opacity': 0 },
      }, firstLabel);
      map.addLayer({
        ...shape, id: WALLS_LAYER, minzoom: WINDOWS_FROM,
        paint: { 'fill-extrusion-pattern': wallPattern(HEIGHT, theme()), 'fill-extrusion-height': HEIGHT as never, 'fill-extrusion-base': BASE as never },
      }, firstLabel);
      map.addLayer({
        ...shape, id: ROOFS_LAYER, minzoom: WINDOWS_FROM,
        paint: { 'fill-extrusion-pattern': roofPattern(HEIGHT, theme()), 'fill-extrusion-height': HEIGHT as never, 'fill-extrusion-base': HEIGHT as never },
      }, firstLabel);
    }
    for (const id of [BUILDINGS_LAYER, WALLS_LAYER, ROOFS_LAYER]) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    farRoofs(theme());
  };

  return {
    /** Draw the map this way: `terrain` false is the flat map of a machine without a graphics chip, and the speed check's comparison. */
    apply(next: ThreeDState) {
      const was = state.terrain;
      state = { ...next };
      if (next.terrain !== was) {
        gestures(next.terrain);
        // The lean first, so the ground rises into the view it is seen from.
        const leans = new LeanKeeper();
        map.setTransformCameraUpdate(next.terrain ? (camera) => {
          const pitch = leans.next(camera.zoom, camera.pitch);
          drawFar(camera, map.getCanvas().clientHeight);
          return { pitch };
        } : null);
        map.setVerticalFieldOfView(next.terrain ? FIELD_OF_VIEW : flatView);
        map.jumpTo(next.terrain ? { pitch: leanAt(map.getZoom()) } : { pitch: 0, bearing: 0 });
      }
      raise();
      buildings(next.buildings);
      document.body.dataset.terrain3d = String(next.terrain);
      sync();
    },
    /** Whether the map is drawn in 3D now. */
    on: () => state.terrain,
    /** Recolour the raised buildings for a theme. */
    applyTheme(t: Theme) {
      if (map.getLayer(BUILDINGS_LAYER)) map.setPaintProperty(BUILDINGS_LAYER, 'fill-extrusion-color', buildingColour(t));
      if (map.getLayer(ROOFS_LAYER)) map.setPaintProperty(ROOFS_LAYER, 'fill-extrusion-pattern', roofPattern(HEIGHT, t));
      farRoofs(t);
      if (map.getLayer(WALLS_LAYER)) map.setPaintProperty(WALLS_LAYER, 'fill-extrusion-pattern', wallPattern(HEIGHT, t));
    },
    /** Snow on the roofs where the ground around them is white: `line` is the map's snow line (m, null for no snow), `edge` how softly it ends, `colours` the snow's. */
    snowOnRoofs(line: number | null, edge: number, colours: Record<Theme, string>) {
      if (!state.terrain || map.getZoom() < BUILDINGS_MINZOOM) return;
      const ground = groundInView(map);
      // Until the ground's heights are there the roofs stay as they are.
      if (line !== null && ground === null) return;
      const next = roofSnow(line, ground, edge);
      if (next === snow) return;
      snow = next;
      const rgb = (t: Theme) => colours[t].split(',').map(Number) as Rgb;
      white = { light: rgb('light'), dark: rgb('dark') };
      if (map.getLayer(ROOFS_LAYER)) drawRoofImages(map, snow, white);
      farRoofs(theme());
      document.body.dataset.roofSnow = String(snow);
    },
  };
}
