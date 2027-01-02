// What the Find page, the Trips page, a trip's page and the drawing panel show,
// and what a finger on them asks for. app/routes/routes.ts makes these; the
// *-view.ts and trip-page.ts files draw them.
import type { GroundShare } from '../../core/routes/ground';
import type { FoundName, TrailEntry } from '../../core/routes/hike-files';
import type { LngLat } from '../../core/routes/join';
import type { ActivityFilter, Range } from '../../core/routes/list';
import type { Check } from '../../core/routes/checks';
import type { Permit } from '../../core/routes/permits';
import type { TripDay } from '../../core/routes/day';
import type { Activity, KeyPoint, Pace, PointKind, Sample, Shape, Totals } from '../../core/routes/route';
import type { LightAlong } from '../../core/routes/light';
import type { PointSeries } from '../../core/vocabulary';
import type { SnowRatio } from '../../core/precip/by-elevation';

/** A listed trail's number, or a saved hike's id. */
export type HikeId = number | string;

/** One hike as a picture card. */
export interface HikeCard {
  id: HikeId;
  name: string;
  /** "Hike to a lake, out and back". */
  meta: string;
  /** "20.8 km, 1,317 m up, 9 h 20 min", or the length alone until the heights are read. */
  numbers: string;
  line: LngLat[];
  saved: boolean;
}

export interface FindView {
  kind: 'find';
  hikes: HikeCard[];
  /** The one on the card over the map, first in the list. */
  chosen: HikeId | null;
  /** The filters in words, and how many hikes they leave: the pill at the top. */
  title: string;
  count: string;
  /** Why there are none. */
  empty: string;
}

/** The filter window over Find. */
export interface FilterView {
  query: string;
  activity: ActivityFilter;
  length: Range;
  gain: Range;
  /** A name is being looked for. */
  typed: boolean;
  /** What the typed name finds; null while the names are being read. */
  found: FoundName[] | null;
  /** The names could not be read. */
  failed: boolean;
  /** "Show 12 hikes". */
  show: string;
}

/** A small coloured value: a chip on a picture or a row. */
export interface ValueTag { text: string; colour: string | null; label: string }

export interface TripRow extends HikeCard {
  /** "Sun 27" for a planned one, the day it was done for a completed one. */
  day: string;
}

export interface TripsView {
  kind: 'trips';
  /** The next planned trip, or the latest saved one. */
  next: (TripRow & { /** "Sunday, in 4 days". */ when: string; weather: ValueTag[] }) | null;
  saved: TripRow[];
  done: TripRow[];
  /** Reading, or why the list cannot be shown; empty when it can. */
  state: string;
  backup: string;
  /** There is something to back up. */
  any: boolean;
  busy: boolean;
  /** What just happened, with an Undo after a hike was removed. */
  message: string;
  canUndo: boolean;
}

/** The trip among the saved and completed ones. */
export interface MineView {
  state: 'none' | 'saved' | 'done';
  /** Changed since it was saved. */
  changed: boolean;
  name: string;
  /** The day it was done, "2026-12-22". */
  done: string;
  today: string;
  note: string;
  /** Why it could not be kept. */
  problem: string;
  /** The day it is saved for, "2026-12-27"; empty for none. */
  planned: string;
  /** Saved for a day that has passed: that day is offered as the day it was done. */
  past: boolean;
}

export interface TripRoute {
  name: string;
  activity: Activity;
  shape: Shape;
  /** A listed or tapped trail changed with the pencil. */
  edited: boolean;
  samples: Sample[];
  totals: Totals;
  keys: KeyPoint[];
  /** Hours from the start to each sample, at the pace chosen. */
  hours: number[];
  /** A hike's trails, in order; empty for one trail. */
  via: string;
  /** What its heights were measured from; null while that is being read, or when it could not be. */
  ground: GroundShare | null;
  /** What the list knows of it: its park, how hard it is, what to know first. Null for a drawn or tapped trail, and until it is found. */
  facts: TrailEntry | null;
  /** The finest heights are on their way. */
  refining: boolean;
}

/** Avalanche danger at a height on the walk's day, as issued: its words and colour; null where nobody rates it. */
export type DangerAt = (height: number, t: Date) => { words: string; colour: string; level: number | null } | null;

/** One day a trip could be walked. */
export interface DayView {
  /** "2026-12-27". */
  id: string;
  /** "Sun 27". */
  name: string;
  /** The start on that day. */
  start: Date;
  /** Null while the forecast is on its way, or does not reach that day. */
  day: TripDay | null;
  danger: ReturnType<DangerAt>;
}

/** The forecast a trip reads: the series, the model's own ground there, and the snow ratio chosen on Precipitation. */
export interface TripWeather { series: PointSeries; ground: number; ratio?: SnowRatio | undefined }

export interface TripView {
  kind: 'trip';
  route: TripRoute;
  days: DayView[];
  /** The chosen day's id. */
  day: string;
  start: Date;
  pace: Pace;
  canEarlier: boolean;
  canLater: boolean;
  /** Hours from the start to the dot. */
  dot: number;
  /** The forecast over the high point and its model's ground; null until it is in. */
  weather: TripWeather | null;
  /** Why there is no weather, in words; empty when there is. */
  waiting: string;
  /** Whether anyone rates avalanche danger here. */
  rated: boolean;
  danger: DangerAt;
  /** The UV index at a time and height on the trip; null until it is in, or where there is none. */
  uv: (t: Date, height: number) => number | null;
  checks: Check[];
  /** The permit, ticket or booking this hike is known to need. */
  permit: Permit | null;
  points: ReadonlySet<PointKind>;
  shapes: Shape[];
  shapeNote: string;
  mine: MineView;
  /** What came of the last file made for Garmin; empty before one. */
  garmin: string;
}

export interface DrawView {
  kind: 'draw';
  follow: boolean;
  points: number;
  canUndo: boolean;
  /** What to do next, before two points. */
  line: string;
  /** The route so far (Kaden, Dec 12: shown live while drawing); null before two points. "…" while heights are read. */
  stats: { distance: string; up: string; down: string; time: string } | null;
  note: string;
  /** A made route being changed: its name and shape, and which of its points is picked (from 1). Null while drawing a new one. */
  edit: { name: string; shape: Shape; picked: number | null; of: number } | null;
}

export type PageView = FindView | TripsView | TripView | DrawView | { kind: 'busy'; name: string } | { kind: 'failed'; text: string };

export interface PageCalls {
  /** From a trip back to its list. */
  close(): void;
  // Find.
  choose(id: HikeId): void;
  open(id: HikeId): void;
  /** A listed hike's bookmark. */
  mark(id: HikeId): void;
  filter(origin: HTMLElement): void;
  draw(): void;
  // Trips.
  findTab(): void;
  undoRemove(): void;
  backup(): void;
  restore(file: File): void;
  // A trip.
  day(id: string): void;
  earlier(): void;
  later(): void;
  pace(p: Pace): void;
  /** The dot moved: hours from the start. `done` when the finger has let go. */
  dot(hours: number, done: boolean): void;
  /** Where the sun reaches along the trip, worked out when first asked for; null when it could not be read. */
  light(): Promise<LightAlong | null>;
  seeOnMap(): void;
  shape(to: Shape): void;
  reverse(): void;
  point(kind: PointKind): void;
  edit(): void;
  /** The route as a course file, to Garmin Connect. */
  garmin(): void;
  save(): void;
  markDone(day?: string): void;
  remove(): void;
  again(): void;
  field(id: 'name' | 'note' | 'done', value: string): void;
  method(origin: HTMLElement): void;
  // Drawing.
  drawFollow(on: boolean): void;
  drawUndo(): void;
  drawRemove(): void;
  drawDone(): void;
  drawCancel(): void;
}
