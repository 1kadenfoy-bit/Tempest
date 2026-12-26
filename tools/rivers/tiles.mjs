// Writes lines and points as a Mapbox vector tile (build tool only). Features
// carry numbers and words as they are; `kind` is the format's own (1 points, 2 lines).
import { PbfWriter } from 'pbf';

const zigzag = (n) => (n << 1) ^ (n >> 31);

function commands(kind, parts) {
  const out = [];
  let cx = 0, cy = 0;
  const step = (p) => { out.push(zigzag(p.x - cx), zigzag(p.y - cy)); cx = p.x; cy = p.y; };
  for (const part of parts) {
    if (kind === 2 && part.length < 2) continue;
    out.push(1 | (1 << 3));
    step(part[0]);
    if (kind === 1) continue;
    out.push(2 | ((part.length - 1) << 3));
    for (const p of part.slice(1)) step(p);
  }
  return out;
}

export function encodeTile(layers, extent) {
  const w = new PbfWriter();
  for (const { name, kind, features } of layers) {
    const keys = new Map(), values = new Map();
    const index = (map, v) => { if (!map.has(v)) map.set(v, map.size); return map.get(v); };
    const encoded = features.map((f) => ({ tags: Object.entries(f.props).flatMap(([k, v]) => [index(keys, k), index(values, v)]), geom: commands(kind, f.parts) })).filter((f) => f.geom.length);
    w.writeMessage(3, (_, layer) => {
      layer.writeVarintField(15, 2);
      layer.writeStringField(1, name);
      for (const f of encoded) layer.writeMessage(2, (__, p) => { p.writePackedVarint(2, f.tags); p.writeVarintField(3, kind); p.writePackedVarint(4, f.geom); }, null);
      for (const k of keys.keys()) layer.writeStringField(3, k);
      for (const v of values.keys()) layer.writeMessage(4, (__, p) => { if (typeof v === 'number') p.writeVarintField(5, v); else p.writeStringField(1, v); }, null);
      layer.writeVarintField(5, extent);
    }, null);
  }
  return w.finish();
}
