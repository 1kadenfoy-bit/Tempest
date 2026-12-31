// Every river from the gauges near it. A piece of river has no reading of its
// own: how high it stands is the mean of its five gauges' places in their own
// records, each by its share (tools/rivers/lib.mjs). A gauge the forecast does
// not cover is carried ahead by what the nearest ones it covers do.
import { distanceKm } from '../stations/stations';
import type { Joined } from './flow';
import { changeAt, HOUR, lineAt, placeOf, type GaugeLine, type RiverGauge } from './gauges';

/** A piece of river: the land it drains (km²), its gauges, by number, with their shares, and in BC the gauges down and up its own water. */
export interface Reach { area: number; gauges: readonly { index: number; share: number }[]; joined?: Joined | undefined }

const COMPANIONS = 4;
/** For each gauge with a record, the forecast gauges nearest to it, by number: those of its own province, as a forecast for BC says nothing of Ontario. */
export function companions(gauges: readonly RiverGauge[]): number[][] {
  const covered = new Map<string | undefined, number[]>();
  gauges.forEach((g, i) => { if (g.fc && g.pct) covered.set(g.prov, [...(covered.get(g.prov) ?? []), i]); });
  return gauges.map((g, i) => (g.pct ? (covered.get(g.prov) ?? []).filter((k) => k !== i).map((k) => ({ k, km: distanceKm(g, gauges[k]!) })).sort((a, b) => a.km - b.km).slice(0, COMPANIONS).map((x) => x.k) : []));
}

const mean = (v: readonly number[]): number => { const k = v.filter(Number.isFinite); return k.length ? k.reduce((a, b) => a + b, 0) / k.length : NaN; };

/** Each gauge's place in its record at a time (ms); NaN without a record, or with nothing near to tell by. */
export function placesAt(gauges: readonly RiverGauge[], lines: readonly GaugeLine[], near: readonly number[][], t: number): number[] {
  const own = (i: number, when: number) => { const q = lineAt(lines[i], 'flow', when); return gauges[i]!.pct && Number.isFinite(q) ? placeOf(gauges[i]!.pct!, q) : NaN; };
  return gauges.map((g, i) => {
    if (!g.pct) return NaN;
    const p = own(i, t);
    if (Number.isFinite(p)) return p;
    const end = (lines[i]?.end ?? NaN) * HOUR, last = own(i, end);
    const moved = t > end && Number.isFinite(last) ? mean(near[i]!.map((k) => own(k, t) - own(k, end))) : NaN;
    return Number.isFinite(moved) ? Math.min(10, Math.max(0, last + moved)) : mean(near[i]!.map((k) => own(k, t)));
  });
}
/** Each gauge's flow at a time (m³/s). One the forecast does not cover is carried ahead by how much the nearest ones it covers rise or fall. */
export function flowsAt(gauges: readonly RiverGauge[], lines: readonly GaugeLine[], near: readonly number[][], t: number): number[] {
  return gauges.map((_, i) => {
    const line = lines[i];
    if (!line) return NaN;
    const q = lineAt(line, 'flow', t), end = line.end * HOUR;
    if (Number.isFinite(q) || !(t > end)) return q;
    return lineAt(line, 'flow', end) * Math.exp(mean(near[i]!.map((k) => { const then = lineAt(lines[k], 'flow', end), next = lineAt(lines[k], 'flow', t); return then > 0 && next > 0 ? Math.log(next / then) : NaN; })));
  });
}
/** Each gauge's change of flow over the next day (%); its neighbours' where it has no forecast. */
export function changesAt(gauges: readonly RiverGauge[], lines: readonly GaugeLine[], near: readonly number[][], t: number): number[] {
  return gauges.map((g, i) => {
    if (!g.pct) return NaN;
    const v = changeAt(lines[i], t);
    return Number.isFinite(v) ? v : mean(near[i]!.map((k) => changeAt(lines[k], t)));
  });
}
/** A piece of river's value from its gauges'; NaN with none of them known. */
export function reachValue(r: Reach, values: readonly number[]): number {
  let sum = 0, share = 0;
  for (const g of r.gauges) { const v = values[g.index]!; if (Number.isFinite(v)) { sum += v * g.share; share += g.share; } }
  return share ? sum / share : NaN;
}
