// The 0 °C and snow lines, worked out off the main thread (linesOfModel in
// app/map/freezing-line.ts), so the map keeps moving meanwhile. The page sends
// the terrain only when it changed; its heights are kept here.
import { lineHeights, linesOfModel, type LineHeights } from '../map/freezing-line';
import { setUnitSystem } from '../../core/units/format';
import type { SteadyAnswer, SteadyAsk } from './steady-lines';

let kept: { key: string; hts: LineHeights } | null = null;

self.onmessage = (e: MessageEvent<SteadyAsk>) => {
  const { seq, mosaicKey, mosaic, maxSize, kinds, packs, units } = e.data;
  setUnitSystem(units);
  if (mosaic) kept = { key: mosaicKey, hts: lineHeights(mosaic, maxSize) };
  const hts = kept?.key === mosaicKey ? kept.hts : null;
  const answer: SteadyAnswer = { seq, lines: hts ? packs.map((p) => linesOfModel(p, hts, kinds)) : null };
  (self as unknown as Worker).postMessage(answer);
};
