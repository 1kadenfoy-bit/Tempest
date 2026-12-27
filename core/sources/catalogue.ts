// The source catalogue and the picker (docs/03-architecture.md, "The
// resolver"; Data rule 4). Every source declares what it gives, where, when,
// how sharp it is and whether it may be stored offline, next to its licence
// and attribution. The picker reads only these declarations: for a kind, a
// place or box and a time it returns the best sources. Pure logic, no UI, no
// provider: the declarations live with each adapter, the list in
// app/data/catalogue.ts.
import { areaContains, coverage, touches, type Area, type Box } from './area';

/**
 * What a source gives. Models (and air-quality models) are alternatives: the
 * picker returns the finest and hands over in time. Every other kind is
 * one of a kind: the picker returns every source with data for the place.
 */
export type SourceKind =
  | 'model'
  | 'air-model'
  | 'uv-model'
  | 'observed-precipitation'
  | 'snow-analysis'
  | 'tide-stations'
  | 'sea-model'
  | 'wave-model'
  | 'river-gauges'
  | 'river-forecast'
  | 'river-lines'
  | 'tide-gauges'
  | 'radar'
  | 'stations'
  | 'cameras'
  | 'avalanche'
  | 'avalanche-terrain'
  | 'avalanche-warnings'
  | 'field-reports'
  | 'alerts'
  | 'air-index'
  | 'fires'
  | 'places'
  | 'forecast-service'
  | 'terrain'
  | 'terrain-zones'
  | 'satellite'
  | 'basemap';

/** Kinds whose sources stand in for each other (the finest wins). */
export const ALTERNATIVE_KINDS: readonly SourceKind[] = ['model', 'air-model'];

/** When a source has data. */
export interface SourceTime {
  /**
   * forecast: runs ahead of each run; observed: looks back from now;
   * issued: bulletins or alerts valid until they expire; live: what is
   * there now; fixed: does not change with time.
   */
  kind: 'forecast' | 'observed' | 'issued' | 'live' | 'fixed';
  /** Forecast: hours ahead of each run. */
  reachHours?: number;
  /** Observed: hours back from now. */
  pastHours?: number;
  /** The time between steps, in minutes. */
  stepMinutes?: number;
  /** New runs, issues or updates a day. */
  perDay?: number;
}

/** One source, as the picker and the credits read it. */
export interface SourceEntry {
  id: string;
  name: string;
  kind: SourceKind;
  /** The vocabulary names it gives (core/vocabulary.ts), or plain names for what has none ("danger ratings"). */
  variables: readonly string[];
  area: Area;
  time: SourceTime;
  /** How sharp: grid spacing in km; null for points and shapes (stations, bulletins). */
  gridKm: number | null;
  /** May be kept on the phone for use without signal. */
  offline: boolean;
  licence: string;
  attribution: string;
  link: string;
}

/**
 * A chain of models that hand over to each other, finest first (HRDPS, then
 * RDPS, then GDPS). `world`: the chain everywhere no regional chain covers,
 * and the last fallback after every chain.
 */
export interface ModelChain {
  id: string;
  name: string;
  models: readonly string[];
  /** Where two chains' models are equally sharp, the lower number goes first (Canada's first). */
  priority: number;
  world?: boolean;
}

export interface Catalogue {
  sources: readonly SourceEntry[];
  chains: readonly ModelChain[];
}

/** A place or a box on the map. */
export type Where = { lon: number; lat: number } | { box: Box };

export interface PickRequest {
  kind: SourceKind;
  where: Where;
  /** The time to show. Without it, every time the sources cover. */
  time?: Date;
  /** Now (the page's clock); needed with `time`. */
  now?: Date;
  /** Variables the source must give (a layer's needs). */
  needs?: readonly string[];
  /**
   * The share of a box a model must hold to lead (task 6: "a sliver at the
   * edge may be left out"). One-of-a-kind sources need only some of it.
   */
  minCover?: number;
  /**
   * The model that led last time (task 6: "it keeps its choice while that
   * model still holds the screen"). Its chain stays first while that model
   * still holds KEEP_COVER of the box (a newcomer needs `minCover`), unless a
   * sharper class of model (a kilometre-scale model over a coarser one; a
   * finer coarse one) or a chain that goes first (Canada's) holds it.
   */
  keep?: string;
}

/** Models at least this sharp are compared by region first (Canada's first, then the order of the chains). */
export const KM_SCALE = 4;
export const MIN_COVER = 0.9;
/** The share of a box the model that led last time must still hold to keep the lead (task 6: no flicker at an edge). */
export const KEEP_COVER = 0.75;

function share(area: Area, where: Where): number {
  return 'box' in where ? coverage(area, where.box) : areaContains(area, where.lon, where.lat) ? 1 : 0;
}

function hasAny(area: Area, where: Where): boolean {
  return 'box' in where ? touches(area, where.box) : areaContains(area, where.lon, where.lat);
}

const carries = (s: SourceEntry, needs: readonly string[] = []) => needs.every((v) => s.variables.includes(v));

/** The last time a source can serve, read from now. */
export function reachEnd(s: SourceEntry, now: Date): Date | null {
  const t = s.time;
  if (t.kind === 'forecast' && t.reachHours !== undefined) return new Date(now.getTime() + t.reachHours * 3_600_000);
  if (t.kind === 'observed' || t.kind === 'live') return now;
  return null;
}

/** Whether a source can have data at `time` (as far as its declaration says). */
export function servesAt(s: SourceEntry, time: Date, now: Date): boolean {
  const t = s.time;
  if (t.kind === 'forecast') return time.getTime() <= (reachEnd(s, now)?.getTime() ?? Infinity);
  if (t.kind === 'observed') return time <= now && (t.pastHours === undefined || time.getTime() >= now.getTime() - t.pastHours * 3_600_000);
  if (t.kind === 'live') return Math.abs(time.getTime() - now.getTime()) <= 3_600_000;
  return true;
}

/**
 * The models for a place or box, in the order they hand over: the chosen
 * chain's models that cover it, then the world model as the last fallback.
 *
 * Which chain: each regional chain whose regional (not whole-Earth) models
 * cover the place is a candidate, led by its finest such model. Kilometre-
 * scale leads (HRDPS, HRRR, ICON-D2) beat coarser ones; among those, the
 * chain's priority decides (Canada's first: in the northern US HRDPS leads,
 * not HRRR). Among coarser leads the finer wins, then the priority (RDPS's
 * grid reaches over the pole into northern Europe, where ICON-EU's 7 km
 * beats its 10 km). With no candidate, the world chain.
 *
 * With a time, models whose reach ends before it are left out, so the first
 * model returned is the one that serves that time. With `keep`, the chain
 * led by that model stays first while it still holds the box (task 6).
 */
export function pickModels(cat: Catalogue, req: Omit<PickRequest, 'kind'> & { kind?: 'model' | 'air-model' }): SourceEntry[] {
  const kind = req.kind ?? 'model';
  const byId = new Map(cat.sources.filter((s) => s.kind === kind).map((s) => [s.id, s]));
  const minCover = req.minCover ?? MIN_COVER;
  const usable = (id: string, least = minCover) => {
    const s = byId.get(id);
    return s && carries(s, req.needs) && share(s.area, req.where) >= least ? s : null;
  };
  const membersOf = (c: ModelChain, least = minCover) => c.models.map((id) => usable(id, least)).filter((s): s is SourceEntry => !!s);
  const candidate = (c: ModelChain, least = minCover) => {
    const members = membersOf(c, least);
    const lead = members.find((s) => !s.area.world);
    return lead ? { chain: c, lead, members: members.slice(members.indexOf(lead)) } : null;
  };
  const candidates = cat.chains.filter((c) => !c.world).map((c) => candidate(c)).filter((x): x is NonNullable<typeof x> => !!x);
  const tier = (s: SourceEntry) => ((s.gridKm ?? Infinity) <= KM_SCALE ? 0 : 1);
  const km = (s: SourceEntry) => s.gridKm ?? Infinity;
  candidates.sort((a, b) => tier(a.lead) - tier(b.lead) || (tier(a.lead) === 0
    ? a.chain.priority - b.chain.priority || km(a.lead) - km(b.lead)
    : km(a.lead) - km(b.lead) || a.chain.priority - b.chain.priority));
  // The model that led last time keeps the lead while it still holds most of
  // the box (KEEP_COVER: a newcomer needs minCover), unless a sharper class of
  // model, or a chain that goes first (Canada's), now holds it.
  const keptChain = req.keep ? cat.chains.find((c) => !c.world && c.models.includes(req.keep!)) : undefined;
  const kept = keptChain ? candidate(keptChain, Math.min(minCover, KEEP_COVER)) : null;
  const best = candidates[0];
  const sharper = (a: SourceEntry, b: SourceEntry) => tier(a) < tier(b) || (tier(a) === 1 && tier(b) === 1 && km(a) < km(b));
  const keep = kept && kept.lead.id === req.keep && (!best || (!sharper(best.lead, kept.lead) && best.chain.priority >= kept.chain.priority));
  const lead = keep ? kept : best;
  const world = cat.chains.filter((c) => c.world).flatMap((c) => membersOf(c));
  const chosen = lead?.members ?? [];
  const order = [...chosen, ...world.filter((w) => !chosen.includes(w))];
  const { time, now } = req;
  return time && now ? order.filter((s) => servesAt(s, time, now)) : order;
}

/**
 * The stretches of time each model of a chain serves, from now: each takes
 * over where the one before ends (the declared reach; the app's time line
 * uses the real runs, core/time/timeline.ts).
 */
export function handOvers(chain: readonly SourceEntry[], now: Date): { id: string; from: Date; until: Date }[] {
  const out: { id: string; from: Date; until: Date }[] = [];
  let from = now;
  for (const s of chain) {
    const until = reachEnd(s, now);
    if (!until || until <= from) continue;
    out.push({ id: s.id, from, until });
    from = until;
  }
  return out;
}

/** Every source of a one-of-a-kind kind with data for the place (and time) asked about, in catalogue order. */
export function pickAll(cat: Catalogue, req: PickRequest): SourceEntry[] {
  const { time, now } = req;
  return cat.sources.filter((s) =>
    s.kind === req.kind
    && carries(s, req.needs)
    && hasAny(s.area, req.where)
    && (!time || !now || servesAt(s, time, now)));
}

/** The best sources for a kind, a place or box and a time: models in hand-over order, anything else every source there. */
export function pick(cat: Catalogue, req: PickRequest): SourceEntry[] {
  if (ALTERNATIVE_KINDS.includes(req.kind)) return pickModels(cat, { ...req, kind: req.kind as 'model' | 'air-model' });
  return pickAll(cat, req);
}
