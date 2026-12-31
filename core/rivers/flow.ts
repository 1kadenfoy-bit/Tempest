// The flow of a river where no gauge stands (Kaden, Dec 27 2026: "you can
// estimate its flow along that river based on the gauge"), worked out from the
// gauges down and up the same water and, with the least say, those nearby.
// Three ways are tried, and each counts by how far off it tends to be:
//
// - between gauges: what comes in between the gauges above and the one below is
//   shared out by how much water the land there yields. With no gauge above on
//   this branch, this is the branch left over at a fork: the gauge below less
//   those on the other branches;
// - along the river: the flow of the gauge below, or of those above, by how much
//   more or less water usually comes from the land here;
// - from nearby: what the gauges nearest in distance and size carry for their land.
//
// Pure. How far off each is was fitted to real gauges, each hidden in turn
// (tools/rivers/hide.mjs).
import type { RiverGauge } from './gauges';

/** What a piece of river is joined to; gauges by their number. */
export interface Joined {
  /** The flow its land would usually yield (m³/s, a year's mean). */
  mean: number;
  /** The first gauge down the river, and how far along it (km). */
  below: { index: number; km: number } | null;
  /** The first gauge up each branch. */
  above: readonly { index: number; km: number }[];
  /** The first gauges up the other branches that reach the gauge below. */
  beside: readonly number[];
  /** How many times wider the likely range is here than where the ways were fitted: dams and farms take the water of dry country. */
  wide?: number | undefined;
}
export type FlowWay = 'between' | 'fork' | 'along' | 'nearby';
export interface FlowEstimate {
  flow: number;
  /** Eight times in ten the real flow is between these. */
  lo: number;
  hi: number;
  /** The way with the most say. */
  way: FlowWay;
}

/** How far off a way is, as a spread of the flow's logarithm. */
export const FIT = { nearby: 0.87, along: 0.25, perLog: 0.42, far: 0.0001, gauge: 0.035, split: 0.12, share: 1.1, least: 0.06, wide: 1.28 };

/** The flow at a piece of river, from the gauges' flows (m³/s) at one time; null with nothing to tell by. */
export function flowEstimate(r: Joined, near: readonly { index: number; share: number }[], gauges: readonly Pick<RiverGauge, 'mean'>[], flows: readonly number[], fit = FIT): FlowEstimate | null {
  const known = (i: number) => Number.isFinite(flows[i]) && flows[i]! >= 0 && gauges[i]!.mean! > 0, mean = (i: number) => gauges[i]!.mean!;
  const ways: { way: FlowWay; log: number; off: number }[] = [];
  if (!(r.mean > 0)) return null;
  const add = (way: FlowWay, flow: number, off: number) => { if (flow > 0) ways.push({ way, log: Math.log(flow), off: Math.max(fit.least, off) }); };
  const along = (part: number, km: number) => fit.along + fit.perLog * Math.abs(Math.log(part)) + fit.far * km;

  const above = r.above.filter((g) => known(g.index)), sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
  const inFlow = sum(above.map((g) => flows[g.index]!)), inMean = sum(above.map((g) => mean(g.index)));
  const below = r.below && known(r.below.index) && mean(r.below.index) > r.mean * 0.8 ? r.below : null;
  if (above.length) { const part = Math.min(1, inMean / r.mean); add('along', (inFlow * r.mean) / inMean, along(part, sum(above.map((g) => (g.km * mean(g.index)) / inMean)))); }
  if (below) {
    const q = flows[below.index]!, whole = mean(below.index);
    add('along', (q * r.mean) / whole, along(Math.min(1, r.mean / whole), below.km));
    const others = r.beside.filter(known), feeds = sum(others.map((i) => flows[i]!)) + inFlow, usual = sum(others.map(mean)) + inMean;
    if (others.length || above.length) {
      const between = q - feeds, land = whole - usual, share = Math.min(1, (r.mean - inMean) / land);
      if (between > 0 && land > 0 && share > 0) {
        const flow = inFlow + between * share;
        add(above.length ? 'between' : 'fork', flow, Math.hypot(fit.gauge * Math.hypot(q, feeds) * share, fit.gauge * inFlow, (fit.split + fit.share * Math.abs(Math.log(share))) * between * share) / flow);
      }
    }
  }
  const by = near.filter((g) => known(g.index) && flows[g.index]! > 0), shares = sum(by.map((g) => g.share));
  if (shares) add('nearby', r.mean * Math.exp(sum(by.map((g) => g.share * Math.log(flows[g.index]! / mean(g.index)))) / shares), fit.nearby);
  if (!ways.length) return null;
  const say = ways.map((w) => 1 / w.off ** 2), whole = sum(say), log = sum(ways.map((w, k) => w.log * say[k]!)) / whole;
  // Ways that disagree say the estimate is less sure than each claims.
  const apart = sum(ways.map((w, k) => say[k]! * (w.log - log) ** 2)) / whole, off = Math.sqrt(1 / whole + apart) * fit.wide * (r.wide ?? 1);
  return { flow: Math.exp(log), lo: Math.exp(log - off), hi: Math.exp(log + off), way: ways.reduce((a, b) => (b.off < a.off ? b : a)).way };
}
