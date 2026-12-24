// 3D trees (Maps section), a trial on one mountain (Kaden, Dec 24 2026: "How
// hard would it be to make actual trees?"): around The Black Tusk, close in,
// each tree stands on the ground where the satellites saw it, as tall as they
// measured it (public/trees, tools/build-trees.mjs). The forest thins toward
// the treeline, opens at lava flows and avalanche paths, and stops at the
// lakes because the real one does: nothing is placed by guess.
//
// This file fetches the trees near the view and gives them their colours: the
// map's own greens, the day's snow above the snow line, the sun's side and the
// night. The drawing is render/effects/tree-layer.ts.
//
// Under a weather layer, and with a hike on the map, the trees are see-through,
// so the weather's colours and the trail read through the forest.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { S } from '../state';
import { readTreeTile, shareAt, TYPICAL_M } from '../../core/trees/trees';
import { mercX, mercY } from '../../core/geo/mercator';
import { TreeLayer, type TreeLook } from '../../render/effects/tree-layer';
import { mapAlone } from './map-layer';
import { mapSettings } from './map-settings';
import { groundSnow, SNOW } from './snow';
import { mapSun } from './sun';
import { terrainColour } from './terrain-colours';
import { crownsUnderTrees } from './trees';
import { TERRAIN_3D_SOURCE } from './terrain';
import { threeDHere } from './three-d';

/** The light with the sun switch off: from the north-west, as on the hills (app/map/look.ts). */
const PLAIN_LIGHT = { azimuth: 335, altitude: 45 };
/** How solid the trees are: alone on the map, under a weather layer, and with a hike's line to see. */
const ALONE = 1, UNDER_WEATHER = 0.75, WITH_HIKE = 0.45;
const SETTLE_MS = 150;

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

function lookNow(): TreeLook {
  const theme = S.settings.theme(), sun = mapSun.light();
  const from = sun && sun.altitude > 0 ? sun : PLAIN_LIGHT;
  const a = (from.azimuth * Math.PI) / 180, h = (Math.max(12, from.altitude) * Math.PI) / 180;
  return {
    forest: rgb(terrainColour('forest', theme)), treeline: rgb(terrainColour('treeline', theme)),
    snow: SNOW[theme].split(',').map((v) => Number(v) / 255) as [number, number, number],
    snowLine: groundSnow.shownLine,
    // East and south, as map positions run.
    light: [Math.sin(a) * Math.cos(h), -Math.cos(a) * Math.cos(h), Math.sin(h)],
    night: sun ? rgb(sun.wash.colour) : [0, 0, 0], nightShare: sun?.wash.strength ?? 0,
    solid: document.body.dataset.route ? WITH_HIKE : mapAlone() ? ALONE : UNDER_WEATHER,
  };
}

/** Adds the trees to the map, under the labels. */
export function setupTrees3d(map: MapLibreMap, beforeId: string | undefined): void {
  // A machine without a graphics chip keeps the flat map, and the ground's own pattern of crowns.
  if (!threeDHere()) return;
  let index: { zoom: number; tiles: string[] } | null = null;
  let layer: TreeLayer | null = null;
  let asked = false;
  const have = new Set<string>();
  let said = '';
  let standing = false;

  const colours = () => {
    if (!layer) return;
    const look = lookNow(), key = JSON.stringify(look);
    if (key === said) return;
    said = key;
    layer.setLook(look);
  };

  const crowns = () => {
    const now = (layer?.drawn ?? 0) > 0;
    if (now !== standing) crownsUnderTrees(map, standing = now);
  };

  const file = (name: string) => fetch(new URL(`trees/${name}`, document.baseURI)).then((r) => { if (!r.ok) throw new Error(`trees ${r.status}`); return r; });

  /** The tiles near enough to show a tree from here. */
  const load = () => {
    if (!index || !layer) return;
    const c = map.getCenter(), n = 2 ** index.zoom, x = mercX(c.lng) * n, y = mercY(c.lat) * n;
    const metres = (40_075_016.686 * Math.cos((c.lat * Math.PI) / 180)) / n;
    const points = map.getCanvas().clientHeight / 2 / Math.tan((map.getVerticalFieldOfView() * Math.PI) / 360);
    // The camera stands this far from the middle at most.
    const back = points * ((metres * n) / (512 * 2 ** map.getZoom()));
    for (const name of index.tiles) {
      if (have.has(name)) continue;
      const [tx, ty] = name.split('_').map(Number) as [number, number];
      const off = Math.hypot(Math.max(tx - x, 0, x - tx - 1), Math.max(ty - y, 0, y - ty - 1)) * metres;
      if (shareAt((TYPICAL_M * points) / Math.max(back - off, off - back, back / 2)) === 0) continue;
      have.add(name);
      file(`${name}.bin`).then((r) => r.arrayBuffer()).then((b) => layer!.add(tx, ty, readTreeTile(b)), () => have.delete(name));
    }
  };

  const update = () => {
    const on = mapSettings.get().trees3d;
    layer?.setVisible(on);
    if (!on) crowns();
    // Nothing is fetched until the map is close enough to show a tree.
    if (!on || map.getZoom() < 12.5) return;
    if (!asked) {
      asked = true;
      void file('index.json').then((r) => r.json()).then((list: { zoom: number; tiles: string[] }) => {
        index = list;
        layer = new TreeLayer(list.zoom);
        map.addLayer(layer, map.getLayer(beforeId ?? '') ? beforeId : undefined);
        (window as unknown as { tempestTrees: TreeLayer }).tempestTrees = layer;
        update();
      }).catch(() => { asked = false; });
    }
    colours();
    load();
    crowns();
  };

  let timer = 0;
  const soon = () => { if (!timer) timer = window.setTimeout(() => { timer = 0; update(); }, SETTLE_MS); };
  for (const e of ['move', 'styledata', 'idle'] as const) map.on(e, soon);
  map.on('sourcedata', (e) => { if (e.sourceId === TERRAIN_3D_SOURCE && e.tile) layer?.groundChanged(); });
  mapSettings.onChange(soon);
  S.cursor.subscribe(soon);
  update();
}
