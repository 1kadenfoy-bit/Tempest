// What stands on the ground in 3D (Maps section): trees, and close by bushes,
// grass, flowers, ferns, rocks and hay bales, each landscape's own.
//
// It began as a trial on one mountain (Kaden, Dec 24 2026: "How hard would it
// be to make actual trees?"): around The Black Tusk each tree stands where the
// satellites saw it, as tall as they measured it (public/trees,
// tools/build-trees.mjs). Everywhere else in Canada the land cover map says
// what grows where, and the app places the plants (app/map/landscape.ts,
// core/landscape/plants.ts), clear of roads, houses and water.
//
// This file fetches what is near the view, lets go of what is not, and gives
// it its colours: the season's, the day's snow above the snow line, the sun's
// side and the night. The drawing is render/effects/tree-layer.ts.
//
// Under a weather layer, and with a hike on the map, it is all see-through, so
// the weather's colours and the trail read through the forest.
import { siteFile } from '../data/site-files';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { S } from '../state';
import { readTreeTile, type TreeTile } from '../../core/trees/trees';
import { DRAWN_FAR } from '../../core/geo/leaning-view';
import { mercX, mercY } from '../../core/geo/mercator';
import { MOUNTAINS, readRegions, regionAt, type RegionGrid } from '../../core/landscape/regions';
import { CLOUDS } from '../../render/effects/cloud-volume-layer';
import { FAR_ZOOM, FURTHEST_ZOOM, NEAR_ZOOM, SMALL_ZOOM, TreeLayer, type TreeLook } from '../../render/effects/tree-layer';
import { plantsOver, regionsUrl } from './landscape';
import { kindLooks, rgb } from './landscape-colours';
import { hazeNow } from './atmosphere';
import { mapAlone } from './map-layer';
import { mapSettings } from './map-settings';
import { mapTheme } from './map-theme';
import { lookNow, onSeason } from './season';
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
/** Nothing is fetched from further out than this zoom: no tree would show. */
const FROM_ZOOM = 10.5;

/**
 * The four sets of pieces placed by the land cover: how far from the camera each reaches (m), the most plants to a
 * square, the part of them placed at all, and how many pieces are kept once out of sight.
 */
const SETS = [
  { zoom: SMALL_ZOOM, reach: 1300, most: Infinity, part: 1, keep: 16 },
  { zoom: NEAR_ZOOM, reach: 3500, most: Infinity, part: 1, keep: 16 },
  { zoom: FAR_ZOOM, reach: 14_000, most: 6000, part: 1, keep: 12 },
  { zoom: FURTHEST_ZOOM, reach: 29_000, most: Infinity, part: 0.03, keep: 6 },
] as const;
/** The trees of the survey give way to the land cover's from here (m). */
const SURVEY_REACH = 14_000;
/** The ground is drawn this many times as far as the map's middle (app/map/three-d.ts), and pieces are fetched a little past it, for the next step back. */
const GROUND_ENDS = (DRAWN_FAR + 0.5) * 1.4;
/** Pieces asked for at once. */
const AT_ONCE = 3;
/** How far to either side of the view's middle pieces are fetched (degrees), so a small turn finds them there. */
const ASIDE = 45;
/** A piece that failed is asked for again after this. */
const AGAIN_MS = 30_000;

let regions: RegionGrid | null = null;

function treeLook(map: MapLibreMap): TreeLook {
  const theme = mapTheme(), sun = mapSun.light(), c = map.getCenter().wrap();
  const from = sun && sun.altitude > 0 ? sun : PLAIN_LIGHT;
  const a = (from.azimuth * Math.PI) / 180, h = (Math.max(12, from.altitude) * Math.PI) / 180;
  const region = (regions && regionAt(regions, c.lng, c.lat)) || MOUNTAINS, haze = hazeNow();
  return {
    kinds: kindLooks(theme, region, lookNow(region)), treeline: rgb(terrainColour('treeline', theme)),
    snow: SNOW[theme].split(',').map((v) => Number(v) / 255) as [number, number, number],
    snowLine: groundSnow.now(),
    // East and south, as map positions run.
    light: [Math.sin(a) * Math.cos(h), -Math.cos(a) * Math.cos(h), Math.sin(h)],
    night: sun ? rgb(sun.wash.colour) : [0, 0, 0], nightShare: sun?.wash.strength ?? 0,
    haze: { near: rgb(haze.near), far: rgb(haze.far), from: haze.from, farFrom: haze.farFrom },
    solid: document.body.dataset.route ? WITH_HIKE : mapAlone() ? ALONE : UNDER_WEATHER,
  };
}

interface Wanted { key: string; zoom: number; x: number; y: number; away: number; get: () => Promise<TreeTile> }

/** Adds them to the map, under the labels. */
export function setupTrees3d(map: MapLibreMap, beforeId: string | undefined): void {
  // A machine without a graphics chip keeps the flat map, and the ground's own pattern of crowns.
  if (!threeDHere()) return;
  /** The tiles the survey covers: its trees stand there, and none are placed. */
  let surveyed: Set<string> | null = null;
  let layer: TreeLayer | null = null;
  let asked = false;
  /** What is held or on its way, and what failed and when. */
  const have = new Map<string, Wanted>(), failed = new Map<string, number>();
  let queue: Wanted[] = [];
  let busy = 0;
  let said = '';
  let standing = false;

  const colours = () => {
    if (!layer) return;
    const look = treeLook(map), key = JSON.stringify(look);
    if (key === said) return;
    said = key;
    layer.setLook(look);
  };

  const crowns = () => {
    const now = (layer?.drawn ?? 0) > 0;
    if (now !== standing) crownsUnderTrees(map, standing = now);
  };

  const file = (name: string) => fetch(siteFile(`trees/${name}`)).then((r) => { if (!r.ok) throw new Error(`trees ${r.status}`); return r; });

  /**
   * The pieces near enough to show something from here. Those that fill the most of the view come first, so the whole
   * country has its trees within a few pieces and then its finer ones, from the nearest on.
   */
  const wanted = (): Wanted[] => {
    const c = map.getCenter().wrap(), cx = mercX(c.lng), cy = mercY(c.lat), earth = 40_075_016.686 * Math.cos((c.lat * Math.PI) / 180);
    const points = map.getCanvas().clientHeight / 2 / Math.tan((map.getVerticalFieldOfView() * Math.PI) / 360);
    // The camera: this far from the map's middle, behind it and above it.
    const back = (points * earth) / (512 * 2 ** map.getZoom()), lean = (map.getPitch() * Math.PI) / 180, facing = (map.getBearing() * Math.PI) / 180;
    const ex = cx - (Math.sin(facing) * Math.sin(lean) * back) / earth, ey = cy + (Math.cos(facing) * Math.sin(lean) * back) / earth, up = Math.cos(lean) * back;
    const seasons = regions && lookNow(regionAt(regions, c.lng, c.lat) || MOUNTAINS).season;
    const out: Wanted[] = [];
    const look = (zoom: number, reach: number, give: (x: number, y: number, away: number) => void) => {
      const n = 2 ** zoom, side = earth / n, r = Math.ceil(reach / side), tx = Math.floor(ex * n), ty = Math.floor(ey * n);
      for (let y = ty - r; y <= ty + r; y++) for (let x = tx - r; x <= tx + r; x++) {
        const dx = Math.max(x - ex * n, 0, ex * n - x - 1) * side, dy = Math.max(y - ey * n, 0, ey * n - y - 1) * side, away = Math.hypot(dx, dy, up);
        if (away > reach || y < 0 || y >= n) continue;
        // Behind the camera or far to its side; a piece it stands on or beside always reaches into view.
        const mx = (x + 0.5) / n - ex, my = (y + 0.5) / n - ey, turn = Math.atan2(mx, -my) - facing;
        const off = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * (180 / Math.PI), wide = (Math.atan2(side * 0.7, Math.hypot(mx, my) * earth) * 180) / Math.PI;
        if (lean > 0.35 && Math.hypot(dx, dy) > side / 2 && off - wide > ASIDE) continue;
        give(x, y, away);
      }
    };
    if (surveyed) {
      look(NEAR_ZOOM, SURVEY_REACH, (x, y, away) => {
        if (!surveyed!.has(`${x}_${y}`)) return;
        out.push({ key: `${NEAR_ZOOM}/${x}/${y}`, zoom: NEAR_ZOOM, x, y, away, get: () => file(`${x}_${y}.bin`).then((r) => r.arrayBuffer()).then(readTreeTile) });
      });
    }
    if (seasons) for (const { zoom, reach, most, part } of SETS) look(zoom, zoom === FURTHEST_ZOOM ? Math.min(reach, GROUND_ENDS * back) : reach, (x, y, away) => {
      if (zoom === NEAR_ZOOM && surveyed?.has(`${x}_${y}`)) return;
      const small = zoom === SMALL_ZOOM;
      out.push({ key: `${zoom}/${x}/${y}${small ? `/${seasons}` : ''}`, zoom, x, y, away, get: () => plantsOver(zoom, x, y, { small, season: seasons, most, part, clear: zoom >= NEAR_ZOOM }) });
    });
    return out.sort((a, b) => a.away * 2 ** a.zoom - b.away * 2 ** b.zoom);
  };

  const next = () => {
    while (busy < AT_ONCE && queue.length) {
      const w = queue.shift()!;
      if (have.has(w.key)) continue;
      have.set(w.key, w);
      busy++;
      w.get().then((tile) => {
        // Another season's plants of the same piece make way.
        for (const [k, o] of have) if (k !== w.key && o.zoom === w.zoom && o.x === w.x && o.y === w.y) have.delete(k);
        layer!.add(w.zoom, w.x, w.y, tile);
        failed.delete(w.key);
      }, () => { have.delete(w.key); failed.set(w.key, Date.now()); }).finally(() => { busy--; next(); });
    }
  };

  const load = () => {
    if (!layer) return;
    const now = Date.now(), list = wanted(), keys = new Set(list.map((w) => w.key));
    queue = list.filter((w) => !have.has(w.key) && now - (failed.get(w.key) ?? 0) > AGAIN_MS);
    next();
    // The pieces longest out of sight are let go, past a few kept for the way back.
    for (const { zoom, keep } of SETS) {
      const idle = [...have.values()].filter((w) => w.zoom === zoom && !keys.has(w.key));
      for (const w of idle.slice(0, Math.max(0, idle.length - keep))) { have.delete(w.key); layer.remove(w.zoom, w.x, w.y); }
    }
    for (const w of list) if (have.has(w.key)) { const h = have.get(w.key)!; have.delete(w.key); have.set(w.key, h); }
  };

  const update = () => {
    const on = mapSettings.get().trees3d;
    layer?.setVisible(on);
    if (!on) crowns();
    if (!on || map.getZoom() < FROM_ZOOM) return;
    if (!asked) {
      asked = true;
      void Promise.all([
        file('index.json').then((r) => r.json()).then((l: { tiles: string[] }) => { surveyed = new Set(l.tiles); }),
        fetch(regionsUrl()).then((r) => { if (!r.ok) throw new Error(`landscapes ${r.status}`); return r.arrayBuffer(); }).then((b) => { regions = readRegions(b); }),
      ]).then(() => {
        layer = new TreeLayer();
        // Under the clouds, which leave the trees nearer than themselves in front.
        map.addLayer(layer, [CLOUDS, beforeId].find((id) => id && map.getLayer(id)));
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
  onSeason(soon);
  S.cursor.subscribe(soon);
  update();
}
