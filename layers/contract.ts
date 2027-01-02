// The layer contract, extracted in M4 once two layers existed (precipitation
// and temperature). A layer is one folder that fills these slots; the shell
// asks for them and never knows which layer it holds. Layers never import
// each other, and never see a provider: they get values by variable name.
import type { PointSeries, VariableName } from '../core/vocabulary';
import type { StationReading } from '../core/stations/stations';
import type { RouteInUse } from '../core/routes/weather';

/** The groups of the Layers window. */
export type MenuGroup = 'overview' | 'snow' | 'weather' | 'water';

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
   * above the model's ground reaches into the wind aloft. Null while it is
   * still being read: the wind there is not known yet. A model whose ground
   * could not be read is left out.
   */
  ground?: Record<string, number> | null | undefined;
  /** Radar at the pin (observed frames, online only); only while an image layer with frames is shown. */
  radar?: RadarAtPin | undefined;
  /** Sunshine (W/m², the hour before each step) and cloud (0 to 1) at the pin, for the feels-like's Sky part; only while a model that uses it is picked. */
  sky?: { times: Date[]; shortwave: number[]; cloud: number[] } | undefined;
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
  /** How hard, as the source's rate pixel says (the rain-rate pixel for the type product). */
  amount?: number | null | undefined;
  amountUnit?: 'mm/h' | 'cm/h' | null | undefined;
}

export interface RadarAtPin {
  /** The frames the source holds now, oldest first. */
  frames: Date[];
  /** The frame the cursor is on. */
  time: Date | null;
  /** That frame at the pin: null while asking, 'error' when the source did not answer, 'offline' with no signal, 'outside' where the source's area does not reach the screen (globe task 10). */
  point: RadarPoint | null | 'error' | 'offline' | 'outside';
  /** Every frame at the pin, oldest first, as far as asked so far (null: not yet). */
  series?: { time: Date; point: RadarPoint | 'error' | null }[] | undefined;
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
  /** The value as its tag on the map says it ("−1°"), where that is shorter. */
  short?: string | undefined;
  /** The value's own colour on the layer's scale, for its tag on the map; none where the value has none. */
  color?: string | undefined;
}

/** A layer's value at a place on the map, with the other number it keeps there: the snow part, the gust. */
export interface PlaceValue {
  value: number;
  second?: number | undefined;
  /** For what falls as snow: its depth per depth of water there (Kuchera, from the column of air above). */
  kuchera?: number | undefined;
}

/**
 * The card's big number (Kaden, Dec 15 2026, Round 5 of the card redesign):
 * one value with its unit, an optional chip under it (feels like, gust,
 * what falls) and up to two facts beside it.
 */
export interface Hero {
  value: string;
  unit: string;
  /** A short phrase in a pill under the number, with the data colour of its dot. */
  chip?: { text: string; color: string } | undefined;
  /**
   * The mountain at the top right of the card (Avalanche, Kaden, Dec 15 2026):
   * three separate bands, alpine on top, each in its issued colour with its rating.
   */
  mountain?: { text: string; color: string; ink: string }[] | undefined;
}

/** A labelled fact beside the big number ("Freezing level" over "850 m"). */
export interface Fact {
  label: string;
  value: string;
  /** An arrow after the value pointing where the wind blows, as degrees it comes from (drawn as an icon, not a text arrow). */
  downwind?: number | undefined;
}

/**
 * One bar of the card's bar chart: the time it covers, the low and high it
 * spans (a total starts at 0), an optional average tick, the number written
 * over it, and its colours at the low and high ends.
 */
export interface Bin {
  start: Date;
  end: Date;
  lo: number;
  hi: number;
  avg?: number | undefined;
  /** The number over the bar (the average, or the total), already formatted; empty for none. */
  label: string;
  colorLo: string;
  colorHi: string;
  /** A dashed outline to this value (UV under a clear sky). */
  ghost?: number | undefined;
  /** The bar stacked from parts, bottom first, in place of its two colours (clouds: low, middle, high). They add up to `hi`. */
  parts?: { size: number; color: string }[] | undefined;
  /** How much of the bar's time something else holds, 0 to 1 (clouds: the pin inside cloud), drawn on the strip under the bars. */
  strip?: number | undefined;
}

/** The bar chart's scale and guides, as the layer wants them. */
export interface Bars {
  bins: Bin[];
  /** The value range the chart spans, in the bins' units. */
  min: number;
  max: number;
  /** A dashed guide line (0 °C). */
  guide?: number | undefined;
  /** Bars that stand at their own value rather than on the ground (snow: its depth before and after): lines across the chart at these values, named at its left edge. */
  levels?: { at: number; text: string }[] | undefined;
  /** Arrows over the bars, degrees the wind comes from; one per bin (NaN for none). */
  arrows?: number[] | undefined;
  /** A thin strip under the bars, in this colour where a bin's `strip` is over 0. */
  stripColor?: string | undefined;
  /** What the parts' colours and the strip mean, over the caption. */
  key?: { color: string; text: string; strip?: boolean | undefined }[] | undefined;
  /** The line under the chart saying what a bar shows ("Each bar: 3 h, low to high · white tick = average"). */
  caption?: string | undefined;
}

/**
 * The layer's value along the route in use (Kaden, Dec 15 2026, Round 9),
 * drawn inside the ground the route crosses, stretch by stretch (Dec 24 2026).
 * It scrolls sideways on its own, apart from time.
 */
export interface AlongChart {
  /** The span in words, beside the title ("−4° to 4°"). */
  value: string;
  bars: {
    from: number; to: number;
    /** The number over the stretch; empty for none. */
    label: string;
    /** The value's colour; none where there is nothing to colour (dry, no sun). */
    color?: string | undefined;
    /** The direction the wind comes from (an arrow over the number points downwind). */
    arrow?: number | undefined;
    /** Written inside the ground (avalanche: the rating), in `ink`. */
    inside?: string | undefined; ink?: string | undefined;
  }[];
  /** Bands named across the top (avalanche: the elevation bands), by distance. */
  spans?: { from: number; to: number; label: string }[] | undefined;
  /** A row of coloured cells under the axis (avalanche: the ATES rating), by distance; none where nothing is published. */
  row?: { label: string; cells: { from: number; to: number; color: string; name: string }[] } | undefined;
  /**
   * The sky over the route, for a layer whose values are at a height (Kaden,
   * Dec 25 2026: clouds along the route drawn like their side view). `columns`
   * are as in the cloud-side card, each at its distance; null where there is
   * no forecast. The heights then use the side view's own scale, and a
   * stretch's colour is drawn along the ridge.
   */
  sky?: {
    top: number;
    columns: { d: number; cover: number[] | null }[];
    labels: { d: number; height: number; name: string; note: string }[];
  } | undefined;
  caption: string;
}

/** A layer's colours as a thin strip: one bar, or one for each kind (rain, mixed, snow), and what its two ends stand for. */
export interface ColourScale {
  /** CSS backgrounds, one per bar. */
  bars: string[];
  low: string;
  high: string;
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
  /** Needs a connection: a saved area cannot hold it, so it is not offered when saving. */
  onlineOnly?: boolean | undefined;
  /** What the chart shows, for screen readers. */
  chartLabel: string;
  legend(doc: Document): HTMLElement;
  /** The same colours in small, for the thin scale on the card; none for a layer that colours nothing. */
  scale?(): ColourScale | null;
  readout(pin: PinData, i: number, settings: Record<string, string | boolean>): Readout;
  summary(pin: PinData, start: Date, cursor: Date, end: Date, settings: Record<string, string | boolean>): WindowSummary;
  drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, pin: PinData, start: Date, end: Date, settings?: Record<string, string | boolean>): void;
  /** The card's big number at step i (Round 5 card); without it the shell shows the readout. */
  hero?(pin: PinData, i: number, settings: Record<string, string | boolean>): Hero | null;
  /** Issued by the day (Avalanche), or shown by the day (Summary): the card's time row names the day, 'date' with its date. */
  daily?: boolean | 'date';
  /** The bar sizes the card's picker offers, when not the usual 1, 3 and 6 h. */
  binOptions?: readonly number[];
  /** The bar size it starts with, when not the usual one. */
  binDefault?: number | undefined;
  /** The share of the chart that lies before the time looked at, when more of the past matters than on other layers. */
  lookback?: number | undefined;
  /** The two facts beside the big number, at step i and across the chart's window (Round 5 card). */
  facts?(pin: PinData, i: number, start: Date, end: Date, settings: Record<string, string | boolean>): Fact[];
  /**
   * What card down shows in place of the time chart (Avalanche: the danger
   * table, as issued). The shell draws it like a details card.
   */
  peek?(ctx: DetailContext): Card | null;
  /**
   * The card's bar chart (Round 5 card): one bar per `binHours` across the
   * window. The shell draws it, so every layer's bars look alike. Without it
   * the layer draws its own chart.
   */
  bars?(pin: PinData, start: Date, end: Date, binHours: number, settings: Record<string, string | boolean>): Bars | null;
  /**
   * The first and last hour the layer has something for at the pin, when that
   * can be less than the time line's: dragging a chart stops there (Kaden, Dec
   * 24 2026: "It goes past the models data"). Null: not known, or no end.
   */
  hours?(): { from: Date; to: Date } | null;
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
  /** An `ownData` layer whose source button still picks a forecast model (clouds, the Summary). */
  picksModel?: boolean | undefined;
  /** An `ownData` layer whose time line is its source's own hours, not the forecast models' (air quality, tides). */
  ownHours?: boolean | undefined;
  /**
   * The pin's numbers come from the models' series as usual, but the map's
   * colours are worked out by the layer's own part of the app (snow).
   */
  ownFill?: boolean | undefined;
  /** Reads the sunshine at the pin (PinData.sky), past hours included. */
  sunshine?: boolean | undefined;
  /** It colours the water everywhere, or draws its own movement over it: the map's waves are left out, as they would hide or shade its colours. */
  ownWater?: boolean | undefined;
  /** The key of a segmented setting offered as an upright switch over the map (snow: depth or change). */
  mapSwitch?: string | undefined;
  /**
   * How far back the time bar reaches, in hours, when the layer has a past
   * of its own longer than the weather's (avalanche: three archived days,
   * Dec 18 2026). Without it, the weather's past hours.
   */
  pastHours?: number | undefined;
  /**
   * Read at the terrain from the models' values by height (temperature, wind).
   */
  profile?: boolean | undefined;
  /**
   * The layer shows its own card in the sheet's lower part instead of the
   * time bar (Routes: the picked route's card, Dec 12 2026). The app's part
   * for the layer fills the card; the time cursor stays the one for the app.
   */
  ownCard?: boolean | undefined;
  /**
   * Where the layer stands in the Layers window: its group, and its place in
   * it. A swipe on the layer pill follows the same order (app/shell/layer-groups.ts).
   */
  menu?: { group: MenuGroup; place: number } | undefined;
  /**
   * What the map's weather stations show on this layer (Kaden, Dec 26 2026):
   * only those that measure it are on the map, with its value. 'any': all of
   * them, without a value. Without it none are, as no station measures it.
   */
  stationReading?: StationReading | undefined;
  /** How a value of the layer reads on a tag on the map ("−7°"), with its colour on the layer's scale. */
  tag?(at: PlaceValue, settings: Record<string, string | boolean>): { text: string; color?: string | undefined };
  /** The layer's chart along the route in use (Round 9); the shell draws it in card up. */
  along?(pin: PinData, route: RouteInUse, settings: Record<string, string | boolean>): AlongChart | null;
  /**
   * The layer shows other layers' values at the pin (Summary): no map colours
   * of its own and no chart of its own; it reads its own series for the pin.
   */
  combines?: boolean | undefined;
  /**
   * "How it's calculated" (Kaden, Dec 13 2026): what the app does with the
   * model's numbers for each thing the layer shows, as equations with their
   * terms named. Not how the models work out their own numbers. A layer
   * without it has no button.
   */
  method?: readonly MethodPart[] | undefined;
  /** Where each method comes from (Kaden, Dec 15 2026, Round 9: every page cites its sources). */
  methodSources?: readonly string[] | undefined;
}

/** One part of "How it's calculated". Equations and symbols are LaTeX (typeset on the phone with KaTeX). */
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
export interface BandsInfo { valleyTop: number; alpineBottom: number; approximate: boolean; region: string; /** Where there are no mountains near: the real lowest and highest ground around (m). */ flat?: { low: number; high: number } | null }

/** A button beside a card's title that opens a menu; picking sets the layer's setting `key`. */
export interface Picker { key: string; title: string; value: string; label: string; options: { value: string; label: string; note: string }[]; note: string }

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
  | {
      /**
       * A calculated value as a sum (Kaden, Dec 15 2026): the total first, then
       * the value it starts from and each factor's change, so total = base + factors.
       */
      kind: 'sum'; title: string;
      /** Said at the title's right: the unit of the numbers. */
      meta?: string | undefined;
      total?: { label: string; text: string; color: string } | undefined;
      base?: { label: string; text: string; color: string } | undefined;
      factors?: { label: string; text: string }[] | undefined;
      /** Said in place of the sum when there is none (the picked model does not reach this temperature). */
      message?: string | undefined;
      /**
       * A button beside the title that picks how the value is worked out (Kaden, Dec 20 2026:
       * the feels-like model). Picking sets the layer's setting `key`.
       */
      picker?: Picker | undefined;
      /** A row of boxes under the sum (Standing / Walking / Active), with a line under it and a button that explains. */
      activity?: {
        cells: { label: string; value: string; unit: string; note: string }[];
        foot: string;
        info: { label: string; title: string; caption: string; rows: { label: string; value: string }[]; note: string };
      } | undefined;
    }
  | {
      /**
       * Height up the side, time along the bottom (Kaden, Dec 15 2026): each
       * cell coloured by its value, tap a cell to read it. The pin's row is
       * outlined; `lines` draw key levels (the freezing level); `arrows`
       * show where the wind blows.
       */
      kind: 'height-time'; title: string; meta?: string | undefined;
      times: Date[]; binHours: number; heights: number[]; cursor: Date;
      /** No mountains here: the rows are heights in the air, not a peak and a valley. */
      air?: boolean | undefined;
      /** cells[row][column], rows from the lowest height up. */
      cells: { color: string; text: string; /** Written on the cell where it fits (surf). */ say?: string | undefined }[][];
      /** The pin's row; −1 for none. */
      pinRow: number;
      /** Each row's name, where the rows are not heights (snow: the way a slope faces). */
      names?: string[] | undefined;
      lines?: { label: string; heights: (number | null)[] }[] | undefined;
      /** Degrees the wind comes from, per row and column (NaN for none). */
      arrows?: number[][] | undefined;
      legend?: { gradient: string; ticks: { at: number; text: string }[]; unit: string } | undefined;
      /** A line of words under it. */
      note?: string | undefined;
    }
  | {
      /** A small bar chart per height (precipitation at alpine, mid and base), one bar per time step, with the total from now. */
      kind: 'height-bars'; title: string; meta?: string | undefined;
      times: Date[]; binHours: number; cursor: Date;
      /** A bar whose value is NaN is not known: it stays blank, unlike a dry one (0). */
      rows: { label: string; sub: string; pin: boolean; total: string; bars: { value: number; text: string; color: string }[] }[];
      note?: string | undefined;
    }
  | {
      /**
       * The sun and the moon in the sky (Kaden, Dec 15 2026): height above the
       * horizon in degrees over `hours`, sampled every `stepMinutes` from
       * `start`, with rise and set marks and the selected time. As time moves
       * the picture only slides: `top` is the height its scale reaches.
       */
      kind: 'sky'; title: string; meta?: string | undefined;
      start: Date; hours: number; stepMinutes: number; cursor: Date; top: number;
      sun: number[]; moon: number[];
      /** The moon's lit share (0–1) and whether it is growing. */
      moonLit: number; waxing: boolean;
      marks: { time: Date; text: string; body: 'sun' | 'moon' }[];
      key: { sun: string; moon: string };
      /** The sun's line colour (the layer's own scale); the moon is drawn in the interface's muted ink. */
      sunColor: string;
    }
  | {
      /**
       * The danger table as Avalanche Canada lays it out (Kaden, Dec 14–15
       * 2026): a row per band with the bulletin's days as columns. Colours and words as issued.
       */
      kind: 'danger-table'; title: string; meta?: string | undefined;
      /** Past days (as issued then) come first, dimmed, before the forecast's days. */
      /** `at`: where a tap on the day moves the time (Kaden, Dec 18 2026: past days can be picked). */
      days: { label: string; current: boolean; past?: boolean | undefined; at?: Date | undefined; /** When the day begins where the bulletin was issued. */ from?: Date | undefined }[];
      rows: { band: string; cells: { text: string; name: string; color: string; ink: string }[] }[];
      /** A line under the table: who issued it, when, and until when. */
      note?: string | undefined;
      /** What a tap does, said after the note where the table itself is shown. */
      hint?: string | undefined;
    }
  | {
      kind: 'along-route'; chart: AlongChart; route: RouteInUse;
    }
  | {
      /** Days to choose from (Summary, Kaden, Dec 31 2026): a tap moves the time to that day. */
      kind: 'days';
      days: {
        /** Where a tap moves the time. */
        at: Date; name: string; current: boolean;
        sky: 'sun' | 'moon' | 'sun-cloud' | 'moon-cloud' | 'cloud' | 'rain' | 'mixed' | 'snow' | null;
        hi: string; lo: string;
        /** What falls that day, on its colour; null for nothing, when `dry` stands there. */
        fall: { text: string; color: string } | null; dry: string;
        /** Where the forecast ends within the day, the hour it ends ("to 10 AM"), in place of the picture: the numbers are for those hours alone. */
        until: string;
      }[];
    }
  | {
      /** What each layer says about one day (Summary, Kaden, Dec 31 2026); a tap opens that layer, by its id. */
      kind: 'day-tiles';
      /** A bar every 3 hours: its size 0 to 1, no colour where there is nothing. */
      tiles: { layer: string; title: string; value: string; unit: string; note: string; strip: { size: number; color: string; past: boolean }[] }[];
      small: { layer: string; title: string; value: string }[];
      /** The avalanche danger as issued, or in words why there is none. */
      danger: { layer: string; bands: { band: string; text: string; color: string; ink: string }[]; note: string };
    }
  | {
      /**
       * The clouds over the pin through time (Kaden, Dec 22 2026): height up
       * the side to `top` metres, time along the bottom. Each step is its
       * share of sky covered at even heights from 0 to `top`, 0 to 1.
       */
      kind: 'cloud-heights'; title: string;
      start: Date; end: Date; cursor: Date; top: number;
      steps: { time: Date; hours: number; cover: number[] }[];
      pin: number | null;
    }
  | {
      /**
       * The clouds along a line through the pin over the real ground (Kaden,
       * Dec 22 2026), in the direction the picker gives (Dec 25): `columns` as
       * in cloud-heights, spread evenly from one end to the other.
       */
      kind: 'cloud-side'; title: string;
      top: number; columns: number[][]; ground: number[] | null; pin: number | null;
      labels: { at: number; height: number; name: string; note: string }[];
      ends: [left: string, middle: string, right: string];
      /** The line in words, for screen readers ("from west to east"). */
      direction: string;
      picker: Picker;
    }
  | {
      /** Each cloud over the pin now, highest first: its likely kind, heights, share of the sky and thickness. */
      kind: 'cloud-list'; title: string;
      rows: { name: string; form: 'streaks' | 'dapples' | 'lumps' | 'sheet' | 'tower'; heights: string; cover: string; thickness: string }[];
      empty: string;
    }
  | {
      /**
       * One avalanche problem as Avalanche Canada lays it out (Kaden, Dec 15
       * 2026): its four questions (what elevation, which slopes, the chances,
       * the expected size) and the forecaster's comment. Words as issued.
       */
      kind: 'avy-problem'; number: number; name: string;
      /** The bands it applies in, as issued ("Alpine", "Treeline", "Below Treeline"). */
      elevations: string[];
      /** The aspects, as issued ("N", "NE" …). */
      aspects: string[];
      /** Where it applies, aspect by band ("N_alp"), as issued. */
      slopes: string[];
      /** The likelihood as issued: one value or a range's two ends ("likely", "possible"). */
      likelihood: string[];
      size: { min: string; max: string } | null;
      /** The comment, as the issuer's HTML. */
      html: string;
      /** The issuer's likelihood scale, most likely first; Avalanche Canada's when not given. */
      likelihoodScale?: { value: string; word: string }[];
      /** The issuer's size scale, largest first; Avalanche Canada's when not given. */
      sizeScale?: { n: number; word: string }[];
    }
  | {
      /** The issuer's own words: HTML, or a list of lines, shown as issued. */
      kind: 'issued'; title: string; meta?: string | undefined;
      html?: string | undefined; items?: string[] | undefined;
      /** Collapsed behind its title (long summaries). */
      folded?: boolean | undefined;
    }
  | {
      /** Plain facts, one a line: what it is at the left, the value at the right. */
      kind: 'rows'; title: string; meta?: string | undefined;
      rows: { label: string; value: string }[];
      note?: string | undefined;
    }
  | {
      /** The turns of the tide, a row a day (Tides, Kaden, Dec 26 2026): each its height, its time and its colour. */
      kind: 'turns'; title: string; meta?: string | undefined;
      days: { label: string; turns: { high: boolean; text: string; time: string; color: string; past: boolean }[] }[];
    }
  | {
      /**
       * A bar a day from its lowest to its highest water (Tides, Kaden, Dec 26
       * 2026), with the full and new moons over it. `lines` go across at round
       * heights; the highest bar has its number.
       */
      kind: 'month'; title: string; meta?: string | undefined;
      days: { label: string; lo: number; hi: number; /** From its low to its high end, evenly spaced. */ colors: string[]; moon?: 'full' | 'new' | undefined; text?: string | undefined }[];
      lines: number[];
      caption: string;
    }
  | {
      /** The groups of waves at a place (Waves, Kaden, Dec 26 2026): each its colour with an arrow the way it goes, its name, its height and its period. */
      kind: 'trains'; title: string;
      rows: { name: string; note: string; from: number; color: string; value: string; sub: string }[];
      note?: string | undefined;
    }
  | {
      /** Two or three numbers side by side, each with a word over and under it. */
      kind: 'numbers'; title: string;
      cells: { label: string; value: string; unit: string; note: string }[];
      note?: string | undefined;
    }
  | {
      /** How far it is each way from the pin, clockwise from north (Waves: open water, km); the way in use stands out. */
      kind: 'rose'; title: string; meta?: string | undefined;
      ways: number[]; from: number; color: string;
      note?: string | undefined;
    }
  | {
      /**
       * The rapids at the pin (Rivers, Kaden, Dec 26 2026: "It should say the
       * what the rapids are!"): their class at this flow on a scale, the days
       * ahead, then each rapid with its own class. Without a run on record,
       * only the rapids nearby.
       */
      kind: 'rapids'; title: string; meta?: string | undefined;
      now?: { text: string; note: string } | undefined;
      /** `at` and `to` (a day on) are places along the scale, 0 to 1; `marks` stand between its steps. */
      scale?: { steps: string[]; marks: string[]; at: number; to: number | null } | undefined;
      days?: { label: string; text: string; note: string }[] | undefined;
      list: { badge: string | null; name: string; note: string }[];
      note: string;
    }
  | {
      /** A value measured, then forecast with its likely range, on the card's time line (Rivers). */
      kind: 'measured-forecast'; title: string; meta?: string | undefined;
      start: Date; end: Date; cursor: Date; now: Date;
      points: { at: Date; value: number; lo: number; hi: number }[];
      /** The value's words at a height of the scale. */
      format(v: number): string;
      color: string;
    }
  | {
      /** Twelve months ending with this one: each month's box from a low to a high day with its average, the year's own line over them, and the value now (Rivers). `x` counts months from the left edge, 0 to 12. */
      kind: 'year'; title: string; meta?: string | undefined;
      now?: { text: string; note: string } | undefined;
      months: { name: string; box: { lo: number; hi: number; color: string } | null; average: number | null }[];
      line: { x: number; value: number }[];
      at: { x: number; value: number } | null;
      format: (v: number) => string;
      note: string;
    }
  | {
      /** What an estimate is made of, each part with its share. */
      kind: 'shares'; title: string; meta?: string | undefined;
      rows: { name: string; note: string; share: string; color: string }[];
      note?: string | undefined;
    }
  | { kind: 'link'; text: string; href: string; note?: string | undefined }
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
  /** The card's bar size in hours (Round 5): the grids use the same columns as the bars. */
  binHours?: number | undefined;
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
