// The scrubber: the shell part of the card. One time cursor, one bar size,
// the chart frame with its fixed needle, the dot on its time line and the now
// tick, and the axis labels. The layer supplies only its chart drawing and its
// window summary.
import { TimeCursor } from '../../core/time/cursor';
import { CARD_LOOKBACK, DEFAULT_WINDOW_HOURS, OBSERVED_LOOKBACK, cardRange, dayStart, weekRange } from '../../core/time/window';
import { BIN_OPTIONS, barsFor, binForSpan } from '../../core/time/bins';
import { formatAxisTime, formatCursorTime, formatDayLabel, formatMinutesAgo, formatRelative, formatSpan, timeZone } from '../../core/units/format';
import type { Bars, Fact, Hero, WindowSummary } from '../../layers/contract';
import { barsKey, drawBars } from './bars';
import { icons } from './icons';
import { fitCanvas, setUnderFinger, swapParts } from './dom';
import { stopwatch } from '../../core/perf/stopwatch';

/** What Play waits for when a layer's frames are pictures that have to be fetched and drawn. */
export interface FramePlay {
  /** Resolves once the pictures Play goes through from this time are here, or did not come; `progress` as they arrive. */
  ready(from: Date, progress: (done: number, of: number) => void): Promise<void>;
  /** Resolves once the cursor's frame is on the map: false when its picture did not come. */
  shown(): Promise<boolean>;
}

/** How long each frame of a movie stays at least, and how much longer the newest does before the loop starts over. */
const FRAME_MS = 400, NEWEST_MS = 1200;
/** A forecast hour stays this long in all while playing, and at least this long once the map shows it. */
const HOUR_MS = 700, SEEN_MS = 350;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface ScrubberLayer {
  drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, start: Date, end: Date): void;
  /** Split at the needle (totals before and after), or one block for the whole window. */
  summary(start: Date, cursor: Date, end: Date): WindowSummary;
  /** Small values under a week-strip day, or null. */
  weekDay?(dayStart: Date, dayEnd: Date): string | null;
  chartLabel: string;
  /** An observed layer's own frames (radar): fixed chart span, minutes-ago times, and Play loops the last `loopHours`. */
  frames?: { windowHours: number; loopHours: number; stepMinutes: number; play: FramePlay } | undefined;
  /** The card's bar chart (Round 5); the shell draws it in place of the layer's own chart. */
  bars?(start: Date, end: Date, binHours: number): Bars | null;
  /** The share of the chart before the time looked at, when not the usual one. */
  lookback?: number | undefined;
  /** The card's big number now; without it the hero stays empty. */
  hero?(): Hero | null;
  /** The two facts beside the big number, across the chart's window. */
  facts?(start: Date, end: Date): Fact[];
  /** What card down shows in place of the chart (Avalanche: the danger table), or null. */
  peek?(start: Date, end: Date): HTMLElement | null;
  /** The first and last hour the layer has something for at the pin, or null when it does not say: a drag stops there. */
  hours?(): { from: Date; to: Date } | null;
  /** The layer's bar size in hours (remembered per layer, Kaden Dec 15 2026). */
  /** Issued by the day (Avalanche): the time row names the day, not the hour. */
  daily?: boolean | undefined;
  bin?: { get(): number | undefined; set(hours: number): void; options?: readonly number[] } | undefined;
}

const H = 3_600_000;

/** "W18": the weekday's first letter and the date, in the place's time (crowded strips). */
function shortDay(d: Date, dateOnly = false): string {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: timeZone(), weekday: 'narrow', day: 'numeric' }).formatToParts(d);
  const day = p.find((x) => x.type === 'day')?.value ?? '';
  return dateOnly ? day : `${p.find((x) => x.type === 'weekday')?.value ?? ''}${day}`;
}
const $ = (id: string) => document.getElementById(id)!;

export function setupScrubber(cursor: TimeCursor, initialWindowHours = DEFAULT_WINDOW_HOURS, onWindowChange?: (h: number) => void, stepShown: () => Promise<void> = async () => undefined) {
  let layer: ScrubberLayer | null = null;
  let status = '';
  /** Where one model hands over to the next, marked on the chart and the week strip. */
  let seams: { time: Date; label: string }[] = [];
  /** A model picked by hand: the week strip names it after its last hour ("Beyond HRDPS", Dec 5); else "Beyond model". */
  let beyondLabel: string | null = null;
  const canvas = $('chart-canvas') as HTMLCanvasElement;
  const chart = $('chart');
  chart.style.setProperty('--needle-at', `${CARD_LOOKBACK * 100}%`);
  const week = $('week');
  /** A bar size for layers that keep none of their own, from the span chosen before bar sizes (12 h to 7 d). */
  let fallbackBin = binForSpan(initialWindowHours, 16);
  /** The bar sizes this layer offers (Sun: 1 h and 3 h only). */
  const binOptions = (): readonly number[] => layer?.bin?.options ?? BIN_OPTIONS;
  const binHours = () => {
    const h = layer?.bin?.get() ?? fallbackBin;
    const o = binOptions();
    return o.includes(h) ? h : o.reduce((a, b) => (Math.abs(b - h) < Math.abs(a - h) ? b : a));
  };
  /** The bars that fit across the chart: every bar is the same width on every layer (Kaden, Dec 15 2026). */
  const barCount = () => barsFor(chart.clientWidth || 334);
  /** The chosen span: the bar size times the bars that fit. */
  const spanHours = () => binHours() * barCount();
  /** The chart's span: the bars' span, or an observed layer's own span. */
  const chartHours = () => layer?.frames?.windowHours ?? spanHours();
  const windowHoursNow = () => spanHours();

  let shownBins = '';
  let lastSpan = 0;
  const renderPicker = () => {
    const picker = $('bin-picker');
    picker.hidden = Boolean(layer?.frames) || !layer?.bars || Boolean(layer?.peek);
    const now = binHours();
    const say = `${now} of ${binOptions().join()}`;
    if (shownBins === say) return;
    shownBins = say;
    picker.replaceChildren(...binOptions().map((h) => {
      const b = document.createElement('button');
      b.textContent = `${h} h`;
      b.setAttribute('aria-pressed', String(h === now));
      b.setAttribute('aria-label', `Bars of ${h} h`);
      b.addEventListener('click', () => setBin(h));
      return b;
    }));
  };
  const setBin = (h: number) => {
    if (layer?.bin) layer.bin.set(h); else fallbackBin = h;
    schedule();
  };
  const renderHero = () => {
    const hero = layer?.hero?.() ?? null;
    $('hero-value').textContent = hero?.value ?? '';
    $('hero-unit').textContent = hero?.unit ?? '';
    const chip = $('hero-chip');
    chip.hidden = !hero?.chip;
    if (hero?.chip) {
      $('hero-chip-text').textContent = hero.chip.text;
      ($('hero-chip-dot') as HTMLElement).style.background = hero.chip.color;
    }
    const trio = hero?.trio ?? null;
    ($('hero').parentElement as HTMLElement).dataset.trio = String(Boolean(trio));
    $('hero-trio').replaceChildren(...(trio ?? []).map((x) => {
      const cell = document.createElement('div');
      cell.className = 'trio-cell';
      const label = document.createElement('span');
      label.className = 'trio-label';
      label.textContent = x.label;
      const num = document.createElement('span');
      num.className = 'trio-number';
      const v = document.createElement('span');
      v.className = 'trio-value';
      v.textContent = x.value;
      const u = document.createElement('span');
      u.className = 'trio-unit';
      u.textContent = x.unit;
      num.append(v, u);
      cell.append(label, num);
      if (x.chip) {
        const chip = document.createElement('span');
        chip.className = 'hero-chip';
        const dot = document.createElement('span');
        dot.className = 'hero-chip-dot';
        dot.style.background = x.chip.color;
        chip.append(dot, x.chip.text);
        cell.append(chip);
      }
      return cell;
    }));
    $('hero-mountain').replaceChildren(...(hero?.mountain ? [mountainSvg(hero.mountain)] : []));
    $('hero').dataset.empty = String(!hero);
    // With a chart drawn, a message sits at its top on its own ground; on an empty one it stands in the middle.
    $('chart-status').dataset.over = String(Boolean(hero));
    // A word in place of a number ("Nothing seen") is set smaller, so it fits beside the facts.
    $('hero').dataset.word = String(Boolean(hero && !/\d/.test(hero.value)));
  };

  /** The week strip's days, in the place's own time. */
  const renderDays = (now: Date) => {
    const wk = weekRange(now, undefined, cursor.last);
    // Many days (longer models): short labels, and the daily values step aside.
    const compact = wk.days.length > 8;
    week.dataset.compact = String(compact);
    const days = $('week-days');
    if (days.childElementCount !== wk.days.length || days.dataset.today !== wk.days[2]!.toISOString() || days.dataset.compact !== String(compact)) {
      const cols = `repeat(${wk.days.length}, minmax(0, 1fr))`;
      days.style.gridTemplateColumns = cols;
      $('week-dividers').style.gridTemplateColumns = cols;
      days.dataset.compact = String(compact);
      days.innerHTML = '';
      $('week-dividers').innerHTML = '';
      for (const d of wk.days) {
        const s = document.createElement('span');
        const name = document.createElement('span');
        name.className = 'week-day-name';
        const full = formatDayLabel(new Date(d.getTime() + 12 * H), now);
        if (full === 'Today') s.className = 'today';
        // "W18": the weekday's first letter and the date; today keeps its name in full.
        // Past two weeks of days only the date fits.
        name.textContent = compact ? shortDay(new Date(d.getTime() + 12 * H), wk.days.length > 15) : full;
        if (compact) name.title = full;
        const extra = document.createElement('span');
        extra.className = 'week-day-extra';
        s.append(name, extra);
        days.append(s);
        $('week-dividers').append(document.createElement('span'));
      }
      days.dataset.today = wk.days[2]!.toISOString();
    }
    return { wk, compact };
  };

  const render = () => {
    const t = cursor.time;
    const now = new Date();
    // Time row
    $('cursor-time').textContent = layer?.daily ? formatCursorTime(t ?? now).split(' ')[0]! : t ? formatCursorTime(t) : formatCursorTime(now);
    const dayGap = t ? Math.round((dayStart(t).getTime() - dayStart(now).getTime()) / 86_400_000) : 0;
    $('cursor-note').textContent = layer?.daily ? (dayGap === 0 ? 'today' : dayGap === 1 ? 'tomorrow' : dayGap === -1 ? 'yesterday' : '') : t ? (layer?.frames ? formatMinutesAgo(t, now) : formatRelative(t, now)) : '';
    renderPicker();
    renderHero();
    // Said even before there is a time line (no run reached yet: "No signal…"; Nov 28).
    $('chart-status').textContent = status;
    // The days need no run either: right from the start, as the time above them is.
    if (!t) { renderDays(now); return; }
    const look = lookback();
    chart.style.setProperty('--needle-at', `${look * 100}%`);
    const { start, end } = cardRange(t, chartHours(), look);
    if (spanHours() !== lastSpan) { lastSpan = spanHours(); onWindowChange?.(lastSpan); }

    // The facts beside the big number, or the window's summary for a layer without them.
    const facts = layer?.facts?.(start, end) ?? [];
    $('facts').replaceChildren(...facts.map((f) => {
      const d = document.createElement('div');
      d.className = 'hero-fact';
      const l = document.createElement('span');
      l.className = 'hero-fact-label';
      l.textContent = f.label;
      const v = document.createElement('span');
      v.className = 'hero-fact-value';
      v.textContent = f.value;
      // Where the wind blows, as a drawn arrow (a text arrow shows as an emoji on the phone; Kaden, Dec 15 2026).
      if (f.downwind !== undefined) {
        const a = document.createElement('span');
        a.className = 'hero-fact-arrow';
        a.innerHTML = icons['arrow-up'];
        a.style.transform = `rotate(${f.downwind + 180}deg)`;
        v.append(' ', a);
      }
      d.append(l, v);
      return d;
    }));
    // A layer whose card down is not a time chart (Avalanche: the danger table).
    const peek = layer?.peek?.(start, end) ?? null;
    $('card-peek').hidden = !peek;
    $('chart-block').hidden = Boolean(peek);
    // A picture as tall as the screen is for card up (sheet.ts, shell.css).
    $('card-peek').dataset.tall = String(Boolean(peek?.classList.contains('picture')));
    if (peek) swapParts($('card-peek'), [peek]);

    // Summary
    const sum: WindowSummary = layer?.summary(start, t, end) ?? { kind: 'split', before: [], after: [] };
    const half = formatSpan(chartHours() / 2);
    // "Last/Next" when the needle is on now; "before/after" when moved away.
    const atNow = Math.abs(t.getTime() - now.getTime()) < 60 * 60_000;
    const lines = (el: HTMLElement, parts: string[]) => {
      el.replaceChildren(...parts.map((p) => { const s = document.createElement('span'); s.textContent = p; return s; }));
    };
    $('window-summary').dataset.kind = sum.kind;
    if (sum.kind === 'whole') {
      lines($('summary-before'), sum.lines);
      $('summary-before-label').textContent = sum.label;
      lines($('summary-after'), []);
      $('summary-after-label').textContent = '';
    } else {
      lines($('summary-before'), sum.before);
      lines($('summary-after'), sum.after);
      // Say what the totals really cover when the window reaches past the
      // model's hours (the first step's amount starts an hour before it).
      const dataStart = cursor.first ? new Date(cursor.first.getTime() - H) : start;
      const dataEnd = cursor.last ?? end;
      const beforeLabel = start < dataStart ? `Since ${formatCursorTime(dataStart)}` : atNow ? `Last ${half}` : `${half} before`;
      // The note gets its own line, so neither is cut off.
      $('summary-before-label').textContent = sum.beforeNote ? `${beforeLabel}\n${sum.beforeNote}` : beforeLabel;
      $('summary-after-label').textContent = end > dataEnd ? `Until ${formatCursorTime(dataEnd)}` : atNow ? `Next ${half}` : `${half} after`;
    }

    // Chart
    const w = chart.clientWidth;
    const h = chart.clientHeight;
    const ctx = fitCanvas(canvas, w, h)!;
    // Each draw starts from the canvas's own settings: a line style left by
    // the last draw (round line ends) changed the 0° guide's dashes on every
    // redraw after the first (found by e2e/consistency.spec.ts, Nov 27).
    ctx.save();
    const bars = layer?.bars?.(start, end, binHours()) ?? null;
    chart.dataset.bars = String(Boolean(bars));
    $('chart-caption').replaceChildren(...(bars?.key ? [barsKey(bars.key)] : []), bars?.caption ?? '');
    if (bars) drawBars(ctx, w, h, bars, start, end, t, now);
    else layer?.drawChart(ctx, w, h, start, end);
    ctx.restore();
    const span = end.getTime() - start.getTime();
    const nowLine = $('chart-now');
    const nx = (now.getTime() - start.getTime()) / span;
    nowLine.style.display = nx > 0 && nx < 1 ? 'block' : 'none';
    nowLine.style.left = `${nx * 100}%`;
    $('chart-status').textContent = status;
    // The past is hatched (observed or earlier runs); seams are dashed lines with the next model's name.
    const past = $('chart-past');
    const px = Math.min(1, Math.max(0, nx));
    past.style.width = `${px * 100}%`;
    const marks = $('chart-seams');
    marks.replaceChildren(...seams.filter((x) => x.time > start && x.time < end).map((x) => {
      const m = document.createElement('span');
      m.style.left = `${((x.time.getTime() - start.getTime()) / span) * 100}%`;
      m.textContent = x.label;
      return m;
    }));

    // Axis: midnights and noons inside the window (every 6 h for short windows).
    const axis = $('chart-axis');
    axis.innerHTML = '';
    const every = chartHours() <= 4 ? 1 : chartHours() <= 12 ? 3 : chartHours() <= 24 ? 3 : chartHours() <= 72 ? 6 : chartHours() <= 120 ? 12 : chartHours() <= 240 ? 48 : 72;
    // Ticks line up with the place's midnight and noon, not UTC.
    let first = dayStart(start).getTime();
    while (first < start.getTime()) first += every * H;
    for (let tick = first; tick < end.getTime(); tick += every * H) {
      const at = (tick - start.getTime()) / span;
      if (at < 0.06 || at > 0.94) continue; // keep labels off the edges
      const label = formatAxisTime(new Date(tick));
      const span_ = document.createElement('span');
      span_.style.left = `${((tick - start.getTime()) / span) * 100}%`;
      // The day's name at its midnight stands out from the hours.
      span_.dataset.day = String(/^[^\d]/.test(label));
      span_.textContent = label;
      axis.append(span_);
    }

    // Week strip
    const { wk, compact } = renderDays(now);
    // Up to two weeks a day still fits its high and low, stacked; past that they step aside.
    const extrasFit = wk.days.length <= 15;
    const wspan = wk.end.getTime() - wk.start.getTime();
    const pct = (d: Date) => Math.min(100, Math.max(0, ((d.getTime() - wk.start.getTime()) / wspan) * 100));
    // A layer's small values under each day (temperature: high and low).
    [...$('week-days').children].forEach((el, k) => {
      const d0 = wk.days[k]!;
      const d1 = wk.days[k + 1] ?? wk.end;
      const raw = extrasFit ? layer?.weekDay?.(d0, d1) ?? '' : '';
      const text = compact ? raw.replace(' ', '\n') : raw;
      el.querySelector('.week-day-extra')!.textContent = text;
    });
    week.dataset.extras = String(Boolean(layer?.weekDay) && extrasFit);
    const first_ = cursor.first;
    const last = cursor.last;
    const model = $('week-model');
    const beyond = $('week-beyond');
    if (first_ && last) {
      model.style.left = `${pct(new Date(first_.getTime() - H))}%`;
      model.style.width = `${pct(last) - pct(new Date(first_.getTime() - H))}%`;
      beyond.style.left = `calc(${pct(last)}% + 6px)`;
      beyond.style.display = pct(last) < 88 && !layer?.frames ? 'block' : 'none';
      beyond.textContent = beyondLabel ? `Beyond ${beyondLabel}` : 'Beyond model';
    }
    $('week-now').style.left = `${pct(now)}%`;
    $('week-past').style.width = `${pct(now)}%`;
    $('week-seams').replaceChildren(...seams.map((x) => {
      const m = document.createElement('span');
      m.style.left = `${pct(x.time)}%`;
      m.title = `${x.label} from ${formatCursorTime(x.time)}`;
      return m;
    }));
    const box = $('week-box');
    box.style.left = `${pct(start)}%`;
    box.style.width = `${pct(end) - pct(start)}%`;
    box.setAttribute('aria-label', `Window: ${formatCursorTime(start)} to ${formatCursorTime(end)}`);
  };

  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; stopwatch.time('Time chart: draw', render); });
  };
  cursor.subscribe(schedule);
  addEventListener('resize', schedule);

  /** Where the now line sits in the chart: observed layers look back, forecasts mostly ahead. */
  function lookback(): number { return layer?.frames ? OBSERVED_LOOKBACK : layer?.lookback ?? CARD_LOOKBACK; }

  /** A finger dragging time: where it went down, the time then, and how much time a pixel is. */
  interface Drag { pointer: number; x: number; y: number; time: number; msPerPx: number; from: number; to: number }
  function startDrag(e: PointerEvent, width: number, hours: number): Drag | null {
    const t = cursor.time?.getTime();
    if (t === undefined || !width) return null;
    // Never past the layer's own hours; a time already outside them can stay, or come back.
    const own = layer?.hours?.() ?? null;
    return {
      pointer: e.pointerId, x: e.clientX, y: e.clientY, time: t, msPerPx: (hours * H) / width,
      from: own ? Math.min(t, own.from.getTime()) : -Infinity, to: own ? Math.max(t, own.to.getTime()) : Infinity,
    };
  }
  /** The data stays under the finger, whatever the model's steps are (hourly, then every 3 or 6 hours). */
  function dragTo(d: Drag, x: number) {
    cursor.setTime(new Date(Math.min(d.to, Math.max(d.from, d.time - (x - d.x) * d.msPerPx))));
  }

  /**
   * Any time chart under the main one drags time the same way (Kaden, Dec 15 2026): a sideways
   * drag moves the cursor; a tap still reaches the chart (a grid cell's value), and up and down
   * still scroll the card. The card is drawn again as time moves, so everything the drag needs is
   * read as the finger goes down. `hours` is the chart's span when it is not the card's window.
   */
  function dragTime(el: HTMLElement, when: () => boolean = () => true, hours: () => number = chartHours) {
    let from: Drag | null = null, moved = false;
    el.style.touchAction = 'pan-y';
    el.addEventListener('pointerdown', (e) => {
      moved = false;
      // The time line under the chart is as wide as the chart itself, without the room for its heights.
      const plot = el.querySelector<HTMLElement>('.grid-axis') ?? el;
      from = when() ? startDrag(e, plot.clientWidth, hours()) : null;
      if (!from) return;
      setUnderFinger(e.target as Node);
      // Lifted anywhere: the card may have taken the finger to move itself.
      const lift = (up: PointerEvent) => {
        if (up.pointerId !== e.pointerId) return;
        removeEventListener('pointerup', lift, true);
        removeEventListener('pointercancel', lift, true);
        from = null;
        // After the tap that may follow the lift.
        window.setTimeout(() => { if (!from) setUnderFinger(null); });
      };
      addEventListener('pointerup', lift, true);
      addEventListener('pointercancel', lift, true);
    });
    el.addEventListener('pointermove', (e) => {
      if (!from || e.pointerId !== from.pointer) return;
      if (!moved) {
        const dx = Math.abs(e.clientX - from.x), dy = Math.abs(e.clientY - from.y);
        if (dx < 6 && dy < 6) return;
        // The first direction decides: up and down is the card's.
        if (dy > dx) { from = null; return; }
        moved = true;
        el.setPointerCapture(e.pointerId);
        stopPlay();
      }
      dragTo(from, e.clientX);
    });
    // A drag is not a tap: the chart's own tap (a cell's value) waits for a still finger.
    el.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); moved = false; } }, true);
  }

  // Drag the chart: the data moves under the fixed needle.
  let drag: Drag | null = null;
  let sideways = false;
  chart.addEventListener('pointerdown', (e) => {
    drag = startDrag(e, chart.clientWidth, chartHours());
    sideways = false;
    chart.setPointerCapture(e.pointerId);
    stopPlay();
  });
  chart.addEventListener('pointermove', (e) => {
    if (!drag) return;
    // Until the finger has gone sideways it may still be moving the card (app/shell/sheet.ts).
    if (!sideways && Math.abs(e.clientX - drag.x) < 6) return;
    sideways = true;
    dragTo(drag, e.clientX);
  });
  const endDrag = () => { drag = null; };
  chart.addEventListener('pointerup', endDrag);
  chart.addEventListener('pointercancel', endDrag);
  // The card took the finger.
  chart.addEventListener('lostpointercapture', endDrag);

  // Drag or tap the week strip: the box follows the finger.
  let weekDrag = false;
  const weekTo = (clientX: number) => {
    const r = week.getBoundingClientRect();
    const wk = weekRange(new Date(), undefined, cursor.last);
    const t = wk.start.getTime() + ((clientX - r.left) / r.width) * (wk.end.getTime() - wk.start.getTime());
    cursor.setTime(new Date(t));
  };
  week.addEventListener('pointerdown', (e) => { weekDrag = true; week.setPointerCapture(e.pointerId); stopPlay(); weekTo(e.clientX); });
  week.addEventListener('pointermove', (e) => { if (weekDrag) weekTo(e.clientX); });
  week.addEventListener('pointerup', () => { weekDrag = false; });
  week.addEventListener('pointercancel', () => { weekDrag = false; });

  // A tap on a day in card down's table (Avalanche: the danger table) moves the time to that day (Kaden, Dec 18 2026).
  const pickDay = (e: Event) => {
    const day = (e.target as HTMLElement).closest<HTMLElement>('[data-at]');
    if (!day?.dataset.at) return;
    stopPlay();
    cursor.setTime(new Date(day.dataset.at));
  };
  // Card down's own chart (the Summary's picture) drags time as the others do; a table of days is tapped.
  dragTime($('card-peek'), () => !layer?.daily);
  $('card-peek').addEventListener('click', pickDay);
  $('card-peek').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') pickDay(e); });

  // Now and play
  $('now-button').addEventListener('click', () => { stopPlay(); cursor.now(); });
  const playBtn = $('play-button');
  /** What is playing (forecast hours, or a layer's own frames); another one, or none, ends it. */
  let movie: object | null = null;
  let said = '';
  const say = (s: string) => { if (status === said) status = s; said = s; schedule(); };
  function stopPlay() {
    if (!movie) return;
    movie = null;
    say('');
    playBtn.innerHTML = icons.play;
    playBtn.setAttribute('aria-label', 'Play through time');
  }
  /**
   * An observed layer's frames (radar) play as a movie: each is on the map before the next is asked for, however
   * slow the source or the phone (Kaden, Dec 24 2026). It loops over the last hour or so, resting on the newest.
   */
  async function playFrames(loop: NonNullable<ScrubberLayer['frames']>) {
    const mine = movie = {};
    const on = () => movie === mine;
    const toStart = () => { if (cursor.last) cursor.setTime(new Date(cursor.last.getTime() - loop.loopHours * H)); };
    if (cursor.index >= cursor.count - 1) toStart();
    await loop.play.ready(cursor.time ?? new Date(), (done, of) => { if (on()) say(done < of ? `Loading frame ${done + 1} of ${of}…` : ''); });
    while (on()) {
      const since = performance.now();
      // A frame that did not come is passed over.
      if (await loop.play.shown()) await wait(Math.max(0, FRAME_MS - (performance.now() - since)));
      if (!on() || cursor.stepBy(1)) continue;
      await wait(NEWEST_MS);
      if (on()) toStart();
    }
  }
  /** Forecast hours play the same way (Kaden, Dec 27 2026): the map shows each hour before the clock moves to the next. */
  async function playHours() {
    const mine = movie = {};
    const on = () => movie === mine;
    await wait(HOUR_MS);
    while (on()) {
      const since = performance.now();
      if (!cursor.stepBy(1)) { stopPlay(); return; }
      await stepShown();
      await wait(Math.max(SEEN_MS, HOUR_MS - (performance.now() - since)));
    }
  }
  playBtn.addEventListener('click', () => {
    if (movie) { stopPlay(); return; }
    const loop = layer?.frames;
    // From the end, start again at now (not two days back).
    if (!loop && cursor.index >= cursor.count - 1) cursor.now();
    playBtn.innerHTML = icons.pause;
    playBtn.setAttribute('aria-label', 'Pause');
    if (loop) void playFrames(loop);
    else void playHours();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopPlay(); });

  return {
    setLayer(l: ScrubberLayer) {
      // Forecast hours and a layer's own frames play differently.
      if (Boolean(layer?.frames) !== Boolean(l.frames)) stopPlay();
      layer = l;
      chart.setAttribute('aria-label', l.chartLabel);
      schedule();
    },
    setStatus(s: string) { status = s; schedule(); },
    /** What the chart says now (empty when nothing), so a part clears only its own words. */
    get status() { return status; },
    setTimeline(t: { seams: { time: Date; label: string }[]; beyond?: string | null }) { seams = t.seams; beyondLabel = t.beyond ?? null; schedule(); },
    refresh: schedule,
    get windowHours() { return chartHours(); },
    /** The chosen span (bar size times bars), whatever an observed layer shows. */
    get chosenHours() { return windowHoursNow(); },
    /** A span set from elsewhere (the forecast summary window): the nearest bar size. */
    setWindowHours(h: number) { const b = binForSpan(h, barCount()); if (b !== binHours()) setBin(b); },
    get binHours() { return binHours(); },
    /** Where the now line sits (0 left, 1 right), so the card's other charts use the same window. */
    get lookback() { return lookback(); },
    dragTime,
  };
}

/**
 * The mountain (Avalanche, Kaden, Dec 15 2026, Round 9): three separate bands
 * with small gaps, alpine on top, each in its issued colour with its rating.
 */
function mountainSvg(bands: { text: string; color: string; ink: string }[]): SVGSVGElement {
  const W = 92, H = 82, gap = 3;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(W)); svg.setAttribute('height', String(H)); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const ys = [0, H * 0.36, H * 0.68, H];
  const xs = (y: number) => [W / 2 - (y / H) * (W / 2), W / 2 + (y / H) * (W / 2)] as const;
  bands.slice(0, 3).forEach((b, k) => {
    const y0 = ys[k]! + (k ? gap / 2 : 0), y1 = ys[k + 1]! - (k < 2 ? gap / 2 : 0);
    const [a0, b0] = xs(y0), [a1, b1] = xs(y1);
    const poly = document.createElementNS(ns, 'polygon');
    poly.setAttribute('points', k ? `${a0},${y0} ${b0},${y0} ${b1},${y1} ${a1},${y1}` : `${W / 2},0 ${b1},${y1} ${a1},${y1}`);
    poly.setAttribute('fill', b.color);
    const text = document.createElementNS(ns, 'text');
    text.setAttribute('x', String(W / 2));
    text.setAttribute('y', String((y0 + y1) / 2 + (k ? 0 : 6) + 4.5));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('font-size', '13');
    text.setAttribute('font-weight', '700');
    text.setAttribute('fill', b.ink);
    text.textContent = b.text;
    svg.append(poly, text);
  });
  return svg;
}
