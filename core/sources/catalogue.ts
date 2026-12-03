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
  | 'observed-precipitation'
  | 'radar'
  | 'stations'
  | 'avalanche'
  | 'avalanche-terrain'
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
}

/** Models at least this sharp are compared by region first (Canada's first, then the order of the chains). */
export const KM_SCALE = 4;
export const MIN_COVER = 0.9;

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
 * model returned is the one that serves that time.
 */
export function pickModels(cat: Catalogue, req: Omit<PickRequest, 'kind'> & { kind?: 'model' | 'air-model' }): SourceEntry[] {
  const kind = req.kind ?? 'model';
  const byId = new Map(cat.sources.filter((s) => s.kind === kind).map((s) => [s.id, s]));
  const minCover = req.minCover ?? MIN_COVER;
  const usable = (id: string) => {
    const s = byId.get(id);
    return s && carries(s, req.needs) && share(s.area, req.where) >= minCover ? s : null;
  };
  const membersOf = (c: ModelChain) => c.models.map(usable).filter((s): s is SourceEntry => !!s);
  const candidates = cat.chains
    .filter((c) => !c.world)
    .map((c) => ({ chain: c, members: membersOf(c) }))
    .map((x) => ({ ...x, lead: x.members.find((s) => !s.area.world) }))
    .filter((x): x is typeof x & { lead: SourceEntry } => !!x.lead)
    .map((x) => ({ ...x, members: x.members.slice(x.members.indexOf(x.lead)) }));
  const tier = (s: SourceEntry) => ((s.gridKm ?? Infinity) <= KM_SCALE ? 0 : 1);
  const km = (s: SourceEntry) => s.gridKm ?? Infinity;
  candidates.sort((a, b) => tier(a.lead) - tier(b.lead) || (tier(a.lead) === 0
    ? a.chain.priority - b.chain.priority || km(a.lead) - km(b.lead)
    : km(a.lead) - km(b.lead) || a.chain.priority - b.chain.priority));
  const world = cat.chains.filter((c) => c.world).flatMap(membersOf);
  const chosen = candidates[0]?.members ?? [];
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
