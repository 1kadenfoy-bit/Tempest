import Point from '@mapbox/point-geometry';
import { VectorTile } from '@mapbox/vector-tile';
import { fromVectorTileJs, type VectorTileFeatureLike } from '@maplibre/vt-pbf';
import { PbfReader } from 'pbf';
import { describe, expect, it } from 'vitest';
import { glaciersOutsideBc } from './glacier-filter';
import { hostedKey } from './hosted-map';

const Z = 7;
const EXTENT = 4096;
const n = 2 ** Z;
const tx = (lon: number) => ((lon + 180) / 360) * n;
const ty = (lat: number) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n; };
// The zoom-7 piece over the Rockies' divide: BC's Selkirks and Alberta's icefields.
const X = Math.floor(tx(-117)), Y = Math.floor(ty(52));

function square(lon: number, lat: number, kind: string): VectorTileFeatureLike {
  const cx = (tx(lon) - X) * EXTENT, cy = (ty(lat) - Y) * EXTENT;
  const ring = [[-20, -20], [20, -20], [20, 20], [-20, 20], [-20, -20]].map(([dx, dy]) => new Point(Math.round(cx + dx!), Math.round(cy + dy!)));
  return { type: 3, properties: { kind }, id: undefined, extent: EXTENT, loadGeometry: () => [ring] };
}

function tileWith(features: VectorTileFeatureLike[]): ArrayBuffer {
  const b = fromVectorTileJs({ layers: { landuse: { version: 2, name: 'landuse', extent: EXTENT, length: features.length, feature: (i) => features[i]! } } });
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

const kinds = (data: ArrayBuffer): string[] => {
  if (!data.byteLength) return [];
  const l = new VectorTile(new PbfReader(new Uint8Array(data))).layers.landuse;
  return l ? Array.from({ length: l.length }, (_, i) => String(l.feature(i).properties.kind)) : [];
};

describe('glaciers outside BC', () => {
  it('keeps the glaciers outside BC and drops those inside, and everything that is not a glacier', () => {
    const data = tileWith([square(-117.8, 51.6, 'glacier'), square(-116.4, 51.65, 'glacier'), square(-116.0, 51.3, 'wood')]);
    expect(kinds(glaciersOutsideBc(data, Z, X, Y))).toEqual(['glacier']);
  });
  it('gives nothing when every glacier is in BC', () => {
    expect(glaciersOutsideBc(tileWith([square(-117.8, 51.6, 'glacier')]), Z, X, Y).byteLength).toBe(0);
  });
});

describe('the hosted map key', () => {
  it('is used when the build has one', () => {
    expect(hostedKey('', 'k')).toBe('k');
  });
  it('is not used without one, or when the address asks for our own files', () => {
    expect(hostedKey('', undefined)).toBeNull();
    expect(hostedKey('?basemap=own', 'k')).toBeNull();
  });
});
