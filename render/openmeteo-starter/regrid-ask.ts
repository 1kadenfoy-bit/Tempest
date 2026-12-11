// What the page and the regrid worker (regrid-worker.ts) say to each other,
// and the worker's side as a plain function the unit tests reach.
import { regridMany, type NativeBox } from './index';

export interface RegridAsk {
  id: number;
  box: NativeBox;
  variables: string[];
  bbox: [number, number, number, number];
  nx: number;
  ny: number;
  mean: boolean;
  missing: number;
}

export interface RegridAnswer { id: number; values: Record<string, Float32Array>; error?: string }

export function answerRegrid(ask: RegridAsk): RegridAnswer {
  try {
    return { id: ask.id, values: regridMany(ask.box, ask.variables, ask.bbox, ask.nx, ask.ny, ask.mean, ask.missing) };
  } catch (err) {
    return { id: ask.id, values: {}, error: String(err) };
  }
}
