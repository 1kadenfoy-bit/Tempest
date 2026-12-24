// Keeps the painted ground of the 3D map while pieces of it load (Maps section).
//
// With raised ground the map library paints the base map and the weather into a
// texture for each piece of ground, and lays those over the mountains. A piece
// is about 80 layers to paint, so it has to be kept from frame to frame. The
// library throws a piece's textures away whenever any tile of any source loads
// over it, also when that tile holds only labels, or nothing (the freezing line
// of a warm day, the route when no trip is open). While the map was moved that
// was several pieces in every frame (measured Dec 24 2026: 540 repaints in a
// four second pan, 60 of them needed).
//
// What the library does by itself is enough for a tile that is new: it compares
// the tiles under each piece every frame, and repaints the ones that differ. So
// here only a tile that loads again, with something painted on the ground
// before or after, lets the textures go.
//
// Memory. Those textures are most of what the map holds on the graphics chip,
// and a phone's browser reloads the page when it holds too much (Kaden, Dec 24
// 2026: "it crashes if I zoom in close"). The library makes them 2048 pixels
// wide for pieces twice as wide as a map tile, much of each off the screen, and
// one set more for each time a layer that is not painted on the ground (a name,
// say) stands between painted ones. Zoomed in close that was 24 of them, half a
// gigabyte. So the pieces are half as wide here, with textures to match (as
// sharp, a quarter of the memory each), and names stand over every line
// (overGround). The same view then takes about 60 MB.
import type { Map as MapLibreMap } from 'maplibre-gl';

/** The kinds of layer that are painted onto the ground. */
const PAINTED = new Set(['background', 'fill', 'line', 'raster', 'hillshade', 'color-relief']);

interface Tile { buckets?: Record<string, { layerIds?: string[] }> }
interface DataEvent { dataType?: string; sourceId?: string; tile?: object | null; source?: { type?: string } | null }
interface PieceId { overscaledZ: number; scaledTo(z: number): { key: string } }
type SourceZoom = (piece: PieceId, source: { minzoom: number; maxzoom: number }) => number | undefined;
type Listener = (e: DataEvent) => void;
/** The parts of the library this leans on; each is checked, and without them the library works as it always did. */
interface Inner {
  painter?: { renderToTexture?: { rttSize?: number } | null };
  terrain?: {
    meshSize?: number; qualityFactor?: number;
    tileManager?: { tileSize?: number; deltaZoom?: number; _getSourceZoom?: SourceZoom; findTileInCaches?(key: string): { dem?: unknown } | undefined };
  } | null;
  style?: { on(type: 'data', f: Listener): unknown; off(type: 'data', f: Listener): unknown; getLayer?(id: string): { type?: string } | undefined };
  _terrainDataCallback?: Listener;
}

/** Whether a loaded tile puts anything on the ground: pictures and heights always do, shapes only with a painted layer. */
export function paintsGround(tile: Tile, sourceType: string | undefined, typeOf: (layerId: string) => string | undefined): boolean {
  if (sourceType !== 'geojson' && sourceType !== 'vector') return true;
  return Object.values(tile.buckets ?? {}).some((b) => (b.layerIds ?? []).some((id) => PAINTED.has(typeOf(id) ?? '')));
}

/** Decides which loads let the painted ground go. One per map: it remembers what each tile held last time. */
export class DrapeKeeper {
  private readonly painted = new WeakMap<object, boolean>();

  constructor(private readonly typeOf: (layerId: string) => string | undefined, private readonly terrainSource: string) {}

  /** Whether the library should hear of this event. */
  passes(e: DataEvent): boolean {
    // A style change, or a source as a whole: the library's own business. So are the heights the ground is raised by.
    if (e.dataType === 'style' || !e.tile || e.sourceId === this.terrainSource) return true;
    // A picture laid over an area says nothing about its tiles.
    if (e.source?.type === 'image') return true;
    const before = this.painted.get(e.tile), now = paintsGround(e.tile, e.source?.type, this.typeOf);
    this.painted.set(e.tile, now);
    return before !== undefined && (before || now);
  }
}

/** Puts the keeper between the map's data and the raised ground; call it after each setTerrain that raises the ground. */
export function keepDrapes(map: MapLibreMap, keeper: DrapeKeeper): void {
  const inner = map as unknown as Inner;
  const { style, _terrainDataCallback: own } = inner;
  if (!style?.on || !style.off || typeof own !== 'function') return;
  const kept: Listener = (e) => { if (keeper.passes(e)) own(e); };
  style.off('data', own);
  style.on('data', kept);
  // The library takes this one off again when the ground is let go.
  inner._terrainDataCallback = kept;
}

/**
 * Halves the pieces the raised ground is painted in, and their textures with them. The heights stay as they were: each
 * piece reads them from two zooms out, or from nearer where those are not loaded (far ground, in pieces of many zooms).
 * Call it right after setTerrain, before anything is drawn.
 */
export function halveDrapes(map: MapLibreMap): void {
  const { terrain, painter } = map as unknown as Inner;
  const pieces = terrain?.tileManager, paint = painter?.renderToTexture;
  const own = pieces?._getSourceZoom;
  if (!terrain?.meshSize || !terrain.qualityFactor || !pieces?.tileSize || !pieces.findTileInCaches || !paint?.rttSize || typeof own !== 'function') return;
  pieces.tileSize /= 2;
  paint.rttSize = pieces.tileSize * terrain.qualityFactor;
  terrain.meshSize /= 2;
  pieces._getSourceZoom = (piece, source) => {
    const out = Math.min(piece.overscaledZ - 2, source.maxzoom);
    return out >= source.minzoom && pieces.findTileInCaches!(piece.scaledTo(out).key)?.dem ? out : own.call(pieces, piece, source);
  };
}

/** Where names and marks go: over the layer that the painted lines are put under, so none stands between two of them. */
export function overGround(map: MapLibreMap, lines: string | undefined): string | undefined {
  const order = map.getLayersOrder(), at = lines === undefined ? -1 : order.indexOf(lines);
  return at < 0 ? undefined : order[at + 1];
}

/** The kind of a layer on the map, by its id. */
export const layerTypes = (map: MapLibreMap) => (id: string): string | undefined => map.getLayer(id)?.type;
