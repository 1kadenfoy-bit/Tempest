// The glaciers of a base map piece, without those inside BC (app/map/osm-glaciers.ts).
import { VectorTile } from '@mapbox/vector-tile';
import { fromVectorTileJs, type VectorTileFeatureLike } from '@maplibre/vt-pbf';
import { PbfReader } from 'pbf';
import { featureInside } from '../../core/basemap/region';
import { BC } from '../../core/sources/areas';

export const OSM_GLACIERS_PROTOCOL = 'osm-glaciers';
/** From zoom 7, the land cover's last level, so the glaciers carry on as the land cover fades out by 8. */
export const OSM_GLACIERS_MINZOOM = 7;

export const EMPTY = () => new ArrayBuffer(0);

/** Only the glaciers of a piece, without those whose middle lies inside BC. */
export function glaciersOutsideBc(data: ArrayBuffer, z: number, x: number, y: number): ArrayBuffer {
  if (!data.byteLength) return data;
  const tile = new VectorTile(new PbfReader(new Uint8Array(data)));
  const layer = tile.layers.landuse;
  if (!layer) return EMPTY();
  const extent = layer.extent;
  const kept: VectorTileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.properties.kind !== 'glacier') continue;
    const rings = f.loadGeometry();
    const outer = rings[0];
    if (!outer?.length) continue;
    let sx = 0, sy = 0;
    for (const p of outer) { sx += p.x; sy += p.y; }
    if (featureInside(BC, z, x, y, sx / outer.length / extent, sy / outer.length / extent)) continue;
    kept.push({ type: f.type, properties: f.properties as Record<string, number | string | boolean>, id: f.id, extent, loadGeometry: () => rings });
  }
  if (!kept.length) return EMPTY();
  const out = fromVectorTileJs({ layers: { landuse: { version: 2, name: 'landuse', extent, length: kept.length, feature: (i) => kept[i]! } } });
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}
