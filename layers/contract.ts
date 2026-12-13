// The layer contract, extracted in M4 once two layers existed (precipitation
// and temperature). A layer is one folder that fills these slots; the shell
// asks for them and never knows which layer it holds. Layers never import
// each other, and never see a provider: they get values by variable name.
import type { PointSeries, VariableName } from '../core/vocabulary';

/** What the shell knows about the pin when it asks a layer. */
export interface PinData {
  series: PointSeries | null;
  /** Ground height at the pin (m), from the terrain; null until known. */
  elevation: number | null;
  /** Observed precipitation at the pin (analysis totals), oldest first; online only. */
  observed?: { end: Date; hours: number; mm: number; prelim: boolean }[] | undefined;
  /**
   * The model's own ground near the pin (the terrain smoothed over one model
   * cell), by model id, as segments name them. Wind uses it: ground standing
   * above the model's ground reaches into the wind aloft.
   */
  ground?: Record<string, number> | undefined;
  /** Radar at the pin (observed frames, online only); only while an image layer with frames is shown. */
  radar?: RadarAtPin | undefined;
}

/** What one observed frame (radar) shows at the pin, as its source gives it. */
export interface RadarPoint {
  /** False outside the source's coverage; null when it could not say. */
  covered: boolean | null;
  detected: boolean;
  /** The source's rate in `unit`, when the product is a rate. */
  rate: number | null;
  unit: 'mm/h' | 'cm/h' | null;
  /** The source's own class in plain words ("Light rain"), when it has one. */
  kind: string | null;
}

export interface RadarAtPin {
  /** The frames the source holds now, oldest first. */
  frames: Date[];
  /** The frame the cursor is on. */
  time: Date | null;
  /** That frame at the pin: null while asking, 'error' when the source did not answer, 'offline' with no signal, 'outside' where the source's area does not reach the screen (globe task 10). */
  point: RadarPoint | null | 'error' | 'offline' | 'outside';
}

/** A legend drawn by the image's source, in its own colours (an image layer never recolours). */
export type ImageLegend =
  | { kind: 'ramp'; colors: string[]; low: number; high: number; unit: 'mm/h' | 'cm/h' }
  | { kind: 'classes'; groups: { label: string; colors: string[] }[] };

/** The window summary: split at the needle, or one block for the whole window. */
export type WindowSummary =
  | { kind: 'split'; before: string[]; after: string[]; /** Shown after the first half's label, e.g. "observed". */ beforeNote?: string | undefined }
  | { kind: 'whole'; lines: string[]; label: string };

export interface Readout {
  /** The bold value: "2.4 mm/h snow", "−1 °C". */
  value: string;
  /** Muted words right after the value: "feels −6". */
  note?: string | undefined;
  /** Muted words after the place and height: "0 °C at 1,150 m". */
  extra?: string | undefined;
}

export interface LayerSlots extends DetailSlots {
  id: string;
  title: string;
  /** Colours for the layer menu tile (CSS backgrounds, one per bar). */
  swatches: string[];
  /** Variables the pin's series must carry. */
  pinNeeds: readonly VariableName[];
  /** Variables a saved area must keep for this layer to work offline. */
  saveNeeds: readonly VariableName[];
  /** What the chart shows, for screen readers. */
  chartLabel: string;
  legend(doc: Document): HTMLElement;
  readout(pin: PinData, i: number, settings: Record<string, string | boolean>): Readout;
  summary(pin: PinData, start: Date, cursor: Date, end: Date, settings: Record<string, string | boolean>): WindowSummary;
  drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, pin: PinData, start: Date, end: Date): void;
  /** Small values under a week-strip day (temperature: high and low), or null. */
  weekDay?(pin: PinData, dayStart: Date, dayEnd: Date): string | null;
  /**
   * The map itself, with no weather (the Map layer): no series to load, no
   * fill, no strip in the forecast summary, nothing to save. The time bar
   * still moves the one time cursor (the sun and the night follow it).
   */
  mapOnly?: boolean | undefined;
  /**
   * Time behaviour of an observed layer with its own frames (radar): the
   * cursor steps through the frames instead of the forecast, the chart spans
   * `windowHours`, and Play loops over the last `loopHours`.
   */
  frames?: { windowHours: number; loopHours: number; stepMinutes: number } | undefined;
  /**
   * Its data is issued by its own source and loaded by its own part of the app
   * (avalanche bulletins, air quality): no model run, no model series at the
   * pin, no "outside the model" hand-off. The shell asks this instead of the
   * layer's name (Dec 11, 2026).
   */
  ownData?: boolean | undefined;
  /**
   * Read at the terrain from the models' pressure-level profiles (temperature,
   * wind): a model without profiles shows its own surface values instead,
   * labelled as such.
   */
  profile?: boolean | undefined;
  /**
   * The layer shows its own card in the sheet's lower part instead of the
   * time bar (Routes: the picked route's card, Dec 12 2026). The app's part
   * for the layer fills the card; the time cursor stays the one for the app.
   */
  ownCard?: boolean | undefined;
  /**
   * "How it's calculated" (Kaden, Dec 13 2026): what the app does with the
   * model's numbers for each thing the layer shows, as equations with their
   * terms named. Not how the models work out their own numbers. A layer
   * without it has no button.
   */
  method?: readonly MethodPart[] | undefined;
}

/**
 * One part of "How it's calculated". Equations are plain text; `_{…}` and
 * `^{…}` mark subscripts and superscripts.
 */
export interface MethodPart {
  /** What is calculated ("Temperature on the map and at the pin"). */
  title: string;
  /** When it applies, in a few words ("zoom 4 and closer"). */
  when?: string | undefined;
  equations: readonly string[];
  /** Each symbol in the equations, with a short meaning. */
  terms: readonly { symbol: string; meaning: string }[];
  /** One or two plain sentences after the terms. */
  note?: string | undefined;
}

// ---- Point details (M5): the standard cards, in the fixed order --------------
// A layer describes its cards as data; the shell draws them, so every layer's
// cards look alike and keep the same order: headline, key stats, table or
// visual, second visual, status lines, expandables, coming later. The shell
// adds the subject, In view and footer.

export interface Stat { label: string; value: string; unit?: string | undefined; sub?: string | undefined }

/** The elevation bands, as the shell gives them (approximate until agreed). */
export interface BandsInfo { valleyTop: number; alpineBottom: number; approximate: boolean; region: string }

export type Card =
  | { kind: 'headline'; value: string; sentence: string }
  | { kind: 'stats'; title: string; meta?: string | undefined; stats: Stat[]; note?: string | undefined }
  | {
      kind: 'table'; title: string; meta?: string | undefined;
      groups: { label: string; columns: string[] }[];
      rows: { label: string; you: boolean; cells: { parts: { text: string; color: string }[]; partial?: boolean }[] }[];
      note: { text: string; color?: string | undefined }[];
    }
  | {
      /** Elevation over time: a level line (freezing level, snow line) with shading above and below. */
      kind: 'elevation-time'; title: string; meta?: string | undefined;
      times: Date[]; level: (number | null)[];
      above: { label: string; color: string }; below: { label: string; color: string };
      you: { elevation: number; label: string };
      marker?: { time: Date; text: string } | undefined;
    }
  | {
      /** Value against elevation: the profile at the cursor, with a "You" dot. */
      kind: 'value-elevation'; title: string; meta?: string | undefined;
      points: { elevation: number; value: number; color: string }[];
      you: { elevation: number; value: number; label: string };
      zero: boolean; unit: string;
      /** Where the guide line sits, in the shown unit (0 °C is 32 °F); 0 when absent. */
      zeroAt?: number | undefined;
    }
  | { kind: 'status'; icon: 'snowflake' | 'info' | 'shift' | 'calm'; text: string; note?: string | undefined }
  | { kind: 'expandable'; title: string; caption: string; header: string[]; rows: string[][] }
  | { kind: 'later'; text: string };

export interface DetailContext {
  pin: PinData;
  /** Index of the cursor's step in the pin's series, or −1. */
  index: number;
  cursor: Date;
  start: Date;
  end: Date;
  now: Date;
  bands: BandsInfo;
  settings: Record<string, string | boolean>;
}

/** What the map holds now, for the In view line. Sampled over the screen only. */
export interface ViewSample {
  /** Values on a grid over the screen, with each cell's place. */
  cells: { lon: number; lat: number; value: number; second?: number }[];
  /** Freezing level range over the view's nodes, when profiles are loaded. */
  freezing?: [number, number] | undefined;
  /** A short name for a place (peak, locality), or null. */
  nameAt(lon: number, lat: number): string | null;
}

/** One setting in the layer's settings panel. */
export type Setting =
  | { key: string; title: string; kind: 'segmented'; options: { value: string; label: string }[]; default: string }
  | { key: string; title: string; kind: 'toggle'; default: boolean };

export interface DetailSlots {
  /** Cards 2 to 8, in the standard order. */
  details(ctx: DetailContext): Card[];
  /** One line about the whole view, or null while the map has nothing. */
  inView(view: ViewSample, ctx: DetailContext): string | null;
  /** Footer lines: model, run and method; the shell adds the run's age. */
  footer(ctx: DetailContext): string[];
  settings: Setting[];
  /** The panel's last line. */
  settingsNote: string;
}
