// Less work in each frame of a moving map (Maps section).
//
// Before each frame the map library works out, for each source, which map
// pieces cover the view, and with raised ground it looks up the heights of
// every piece it considers. The app has about 25 sources, and half of them
// usually hold nothing: the open hike, the freezing line on a cold day, the
// areas saved for offline. In a moving 3D map this was half of the page's own
// work in a frame (measured Dec 24 2026).
//
// A source that holds nothing has no pieces here until it gets something. The
// heights of a piece are looked up once a frame, for all sources together.
import type { Map as MapLibreMap } from 'maplibre-gl';

interface Source { type?: string; loaded?(): boolean; _data?: { geojson?: unknown; updateable?: Map<unknown, unknown> } }
interface Pieces { used?: boolean; getSource?(): Source | undefined }
interface PieceId { key: string }
interface Ground { getMinMaxElevation?(piece: PieceId): unknown }
/** The parts of the library this leans on; each is checked, and without them the library works as it always did. */
interface Inner {
  terrain?: Ground | null;
  style?: { tileManagers?: Record<string, Pieces>; _updateSources?(...view: unknown[]): void };
}

/** Whether a source is loaded and has nothing to show: shapes in an empty collection. */
export function holdsNothing(source: Source | undefined): boolean {
  if (source?.type !== 'geojson' || !source._data || !source.loaded?.()) return false;
  const { geojson, updateable } = source._data;
  if (updateable) return updateable.size === 0;
  const features = (geojson as { features?: unknown } | undefined)?.features;
  return Array.isArray(features) && features.length === 0;
}

/** Runs `work` with each piece's lowest and highest ground looked up once. */
function withHeightsOnce(ground: Ground | null | undefined, work: () => void): void {
  const own = ground?.getMinMaxElevation;
  if (!ground || typeof own !== 'function') { work(); return; }
  const had = Object.hasOwn(ground, 'getMinMaxElevation'), known = new Map<string, unknown>();
  ground.getMinMaxElevation = (piece) => {
    let heights = known.get(piece.key);
    if (!heights) known.set(piece.key, heights = own.call(ground, piece));
    return heights;
  };
  try { work(); } finally {
    if (had) ground.getMinMaxElevation = own;
    else delete ground.getMinMaxElevation;
  }
}

/** Call it once, on the new map. */
export function lightFrames(map: MapLibreMap): void {
  const inner = map as unknown as Inner, { style } = inner;
  const own = style?._updateSources;
  if (!style || typeof own !== 'function') return;
  style._updateSources = (...view) => {
    // The library drops the pieces of a source no layer uses: for this one step, an empty source is one of those.
    const resting = Object.values(style.tileManagers ?? {}).filter((p) => p.used && holdsNothing(p.getSource?.()));
    for (const p of resting) p.used = false;
    try { withHeightsOnce(inner.terrain, () => own.apply(style, view)); } finally {
      for (const p of resting) p.used = true;
    }
  };
}
