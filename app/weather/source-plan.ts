// Which model draws each part of the screen, for the weather layers
// (precipitation, temperature, wind), at the cursor's time (Kaden, Dec 5:
// "model borders"). The rules are in core/sources/plan.ts; this file feeds
// them the app's runs, the hand choice and the view, and names each side of a
// border.
//
// Auto: each spot shows the best model whose run serves the time there (the
// spot's own chain: HRDPS, then RDPS, then GDPS over BC; HRRR, RRFS, GFS in
// the US; ICON-D2, ICON-EU, ICON in the Alps; GDPS last), so sources hand
// over at their own hours and the border moves with the cursor.
// A model picked by hand: only that model, and the plain map where it does not
// reach (or after its last hour).
import { S } from '../state';
import type { LayerSlots } from '../../layers/contract';
import { MODELS as REGISTRY, type ModelId } from '../../adapters/openmeteo-maps/models';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { coverage, type Area, type Box, type Ring } from '../../core/sources/area';
import {
  NONE, autoChooser, borderLines, handChooser, hasGap, maskAt, mercX, mercY, nearestStep, onlySource, sourceMask, stepHoursAt,
  type BorderPiece, type Chooser, type SourceMask,
} from '../../core/sources/plan';
import { formatDistance } from '../../core/units/format';
import { catalogue } from '../data/catalogue';
import { modelChoice, runFor } from '../data/forecast';
import { stopwatch } from '../../core/perf/stopwatch';

/** One model on screen: its run, the step it shows for the cursor's time, and its index in the mask. */
export interface PlanSource {
  id: ModelId;
  /** In the mask; -1 when it fills the whole view (drawn without the mask). */
  index: number;
  run: RunMetadata;
  /** Its nearest real step to the cursor's time (GDPS's profiles: every 3 hours). */
  step: Date;
  /** Hours between its steps there, when coarser than the time bar's (the label says "3-hourly"). */
  coarser: number | null;
}

export interface ViewPlan {
  /** The map's time (the cursor's, or the forecast's first hour before it). */
  when: Date;
  /** The view and its panning margin, west, south, east, north. */
  box: Box;
  mask: SourceMask;
  /** One model fills the whole view: drawn without the mask, no border. */
  single: boolean;
  /** The models on screen, the main one first (the one the time line names at this time). */
  sources: PlanSource[];
  /** Where the model changes on screen, each side named (null: nothing shown there). */
  pieces: BorderPiece[];
  /** The model picked by hand, or null for Auto. */
  hand: ModelId | null;
  /** Part of the view shows nothing (a model picked by hand that does not reach it). */
  gap: boolean;
}

const entry = (id: string) => catalogue().sources.find((s) => s.kind === 'model' && s.id === id);
export const areaOf = (id: string): Area => entry(id)?.area ?? { name: id, rings: [] };

/** The models a layer can show, in the menu's sense: all ten; temperature and wind read ECMWF IFS without terrain detail. */
export const layerModels = (): ModelId[] => Object.keys(REGISTRY) as ModelId[];

/** The models Auto hands over between (in a chain), with what the layer needs: temperature and wind need the height profile. */
const autoUsable = (m: string, forProfile: boolean) => m in REGISTRY && (!forProfile || REGISTRY[m as ModelId].profile);

/** Whether an outline crosses a box (a turn east or west too). */
function crosses(ring: Ring, [w, s, e, n]: Box): boolean {
  for (const turn of [0, -360, 360]) {
    for (let k = 1; k < ring.length; k++) {
      const ax = ring[k - 1]![0] + turn, ay = ring[k - 1]![1], bx = ring[k]![0] + turn, by = ring[k]![1];
      if (Math.max(ax, bx) < w || Math.min(ax, bx) > e || Math.max(ay, by) < s || Math.min(ay, by) > n) continue;
      return true;
    }
  }
  return false;
}

/** Plans kept: a view asks for several in turn (rain, and the lines or the profile over it), and a switch of layer asks for the others again. */
const PLANS_KEPT = 6;
const plans = new Map<string, ViewPlan>();

/**
 * The plan for the active layer at time `when` over `box` (the view with its
 * panning margin). `forProfile`: the node layers read each model's height
 * data (GDPS's own 3-hourly files); the grids read the surface files.
 */
function viewPlanUntimed(layer: LayerSlots, when: Date, box: Box, forProfile: boolean): ViewPlan {
  const choice = modelChoice(layer);
  const hand = choice in REGISTRY ? (choice as ModelId) : null;
  const steps = S.timeline.steps;
  const cursorStep = steps.length > 1 ? stepHoursAt(steps, when) : 1;
  const serving = new Map<ModelId, { run: RunMetadata; step: Date }>();
  for (const m of layerModels()) {
    if (!hand && !autoUsable(m, forProfile)) continue;
    if (hand && m !== hand) continue;
    const run = runFor(m, forProfile && REGISTRY[m].profile);
    const step = run ? nearestStep(run.validTimes, when) : null;
    if (run && step) serving.set(m, { run, step });
  }
  const canvas = S.map.getCanvas();
  const across = Math.max(64, Math.min(640, Math.round((canvas.clientWidth * 1.7) / 1.25)));
  const merc: [number, number, number, number] = [mercX(box[0]), mercY(box[3]), mercX(box[2]), mercY(box[1])];
  const width = across, height = Math.max(32, Math.min(1024, Math.round((across * (merc[3] - merc[1])) / Math.max(1e-9, merc[2] - merc[0]))));
  const key = `${choice}|${forProfile}|${box.map((x) => x.toFixed(4)).join(',')}|${[...serving].map(([m, v]) => `${m}@${v.run.referenceTime.getTime()}`).join(',')}|${width}x${height}`;
  const kept = plans.get(key);
  if (kept) {
    plans.delete(key);
    plans.set(key, kept);
    return withSteps(kept, when, serving, cursorStep);
  }
  const choose: Chooser = hand ? handChooser(hand, areaOf(hand), serving.has(hand)) : autoChooser(catalogue(), (id) => serving.has(id as ModelId));
  // The outlines where the choice can change: every model the layer could show.
  const rings = (hand ? [hand] : layerModels()).flatMap((m) => areaOf(m).rings);
  const crossing = rings.filter((r) => crosses(r, box));
  let mask: SourceMask;
  if (!crossing.length) {
    // No outline crosses the view: one choice for all of it (a small mask, for the node plan).
    const id = choose((box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
    const w = 96, h = Math.max(8, Math.min(256, Math.round((96 * height) / width)));
    mask = { merc, width: w, height: h, data: new Uint8Array(w * h).fill(id === null ? NONE : 0), ids: id === null ? [] : [id] };
  } else {
    mask = sourceMask(merc, width, height, choose);
  }
  const only = onlySource(mask);
  const single = !!only && !hasGap(mask);
  const pieces = single || !crossing.length ? [] : borderLines(crossing, choose, box, Math.max(1e-3, (box[2] - box[0]) / 240));
  // The main model: the one the time line names at this time, when on screen; else the one showing most.
  const main = S.timeline.segments.find((x) => x.steps[0]!.getTime() <= when.getTime() && when.getTime() <= x.steps[x.steps.length - 1]!.getTime())?.model;
  const counts = new Map<string, number>();
  for (const k of mask.data) if (k !== NONE) counts.set(mask.ids[k]!, (counts.get(mask.ids[k]!) ?? 0) + 1);
  const order = [...mask.ids].sort((a, b) => (a === main ? -1 : b === main ? 1 : (counts.get(b) ?? 0) - (counts.get(a) ?? 0)));
  const plan: ViewPlan = {
    when, box, mask, single, hand, gap: hasGap(mask), pieces,
    sources: order.map((id) => ({ id: id as ModelId, index: single ? -1 : mask.ids.indexOf(id), run: serving.get(id as ModelId)!.run, step: serving.get(id as ModelId)!.step, coarser: null })),
  };
  plans.set(key, plan);
  if (plans.size > PLANS_KEPT) plans.delete(plans.keys().next().value!);
  return withSteps(plan, when, serving, cursorStep);
}

/** The same plan at another time with the same models serving: only the steps move. */
function withSteps(plan: ViewPlan, when: Date, serving: Map<ModelId, { run: RunMetadata; step: Date }>, cursorStep: number): ViewPlan {
  return {
    ...plan,
    when,
    sources: plan.sources.map((s) => {
      const v = serving.get(s.id)!;
      const own = stepHoursAt(v.run.validTimes, v.step);
      return { ...s, run: v.run, step: v.step, coarser: own > cursorStep ? own : null };
    }),
  };
}

/**
 * A side's label: the model and its grid ("HRDPS 2.5 km"), its steps when
 * coarser than the time bar's ("GDPS 15 km · 3-hourly"), and "no terrain
 * detail" where a model without height data stands for temperature or wind.
 * By hand, the side where it does not reach says where it ends ("HRDPS ends
 * here").
 */
export function sideLabel(plan: ViewPlan, id: string | null, other: string | null, layer: LayerSlots): string | null {
  if (id === null) return plan.hand && other === plan.hand ? `${REGISTRY[plan.hand].label} ends here` : null;
  const spec = REGISTRY[id as ModelId];
  if (!spec) return id;
  const s = plan.sources.find((x) => x.id === id);
  const plain = !!layer.profile && !spec.profile;
  return `${spec.label} ${formatDistance(spec.gridKm)}${s?.coarser ? ` · ${s.coarser}-hourly` : ''}${plain ? ' · no terrain detail' : ''}`;
}

/** The plan's models in plain words for the top bar: "HRDPS · GDPS beyond the line". */
export function sourcesLine(plan: ViewPlan): string {
  const names = plan.sources.map((s) => REGISTRY[s.id].label);
  if (names.length < 2) return names[0] ?? '';
  return `${names[0]} · ${names.slice(1).join(', ')} beyond the line`;
}

/** The plan the map shows now (the top bar, the details footer and In view name its models). */
let shown: ViewPlan | null = null;
export const shownPlan = (): ViewPlan | null => shown;
export function setShownPlan(p: ViewPlan | null): void { shown = p; }

/** The plan's models that show on the visible screen (not only in the panning margin), main first. */
export function visibleSources(plan: ViewPlan, box: Box): ModelId[] {
  const seen = new Set<string>();
  const n = 24;
  const [w, s, e, nn] = box;
  const east = e < w ? e + 360 : e;
  for (let j = 0; j < n; j++) {
    const lat = s + ((j + 0.5) / n) * (nn - s);
    for (let i = 0; i < n; i++) {
      const id = maskAt(plan.mask, w + ((i + 0.5) / n) * (east - w), lat);
      if (id) seen.add(id);
    }
  }
  return plan.sources.map((x) => x.id).filter((id) => seen.has(id));
}

/**
 * The top bar's words about where the sources are, for the visible screen:
 * Auto with a border, "HRDPS · GDPS beyond the line"; a model picked by hand
 * that reaches only part of the view, "this view reaches outside HRDPS"; one
 * that does not reach it at all, "HRDPS covers Canada and the northern US".
 * Empty when one source fills the screen.
 */
export function placeNote(plan: ViewPlan | null, box: Box, layerId = '', labelled?: ReadonlySet<string>): string {
  if (!plan) return '';
  const shown = visibleSources(plan, box);
  if (plan.hand) {
    const name = REGISTRY[plan.hand].label;
    if (!shown.length) return `${name} covers ${areaOf(plan.hand).name}`;
    // ECMWF IFS on temperature or wind: its plain 2 m / 10 m values, said wherever it shows.
    const plain = (layerId === 'temperature' || layerId === 'wind') && !REGISTRY[plan.hand].profile ? 'no terrain detail' : '';
    const part = coverage(areaOf(plan.hand), box) < 0.995 ? `this view reaches outside ${name}` : '';
    return [plain, part].filter(Boolean).join(' · ');
  }
  // Auto: only sources either side of a line labelled on screen, so the words match what is seen
  // (a corner of another model too small to label is not named).
  const named = labelled ? shown.filter((id) => labelled.has(id)) : shown;
  if (named.length < 2) return '';
  return sourcesLine({ ...plan, sources: plan.sources.filter((x) => named.includes(x.id)) });
}

// Timed for the ?perf speed test (core/perf/stopwatch.ts); untimed for everyone else.
export const viewPlan = stopwatch.timed('Auto by area: plan the screen', viewPlanUntimed);
