// Reading untyped JSON from a source without trusting its shape: a missing or
// wrong-typed value becomes empty, never an error.

export type Obj = Record<string, unknown>;
export const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** A date from a string; null when it is not one. */
export const date = (v: unknown) => {
  const d = new Date(str(v));
  return Number.isNaN(d.getTime()) ? null : d;
};
/**
 * A web address a source sent, unchanged; empty when it is not one. A link
 * from outside must never hold anything that runs in the app ("javascript:…").
 */
export const webLink = (v: unknown): string => {
  const s = str(v).trim();
  try { return ['https:', 'http:'].includes(new URL(s).protocol) ? s : ''; } catch { return ''; }
};
