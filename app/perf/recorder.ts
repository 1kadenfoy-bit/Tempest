// The performance recorder (Settings, Performance; Kaden, Dec 27). While it is
// on, the app is used as always, and each touch is written down with how soon
// the screen answered, how smoothly it drew, how long the map took to fill in,
// and which of the app's own steps ran meanwhile (core/perf/stopwatch.ts).
//
// - Loaded only when a recording is started, shown or left on.
// - It stays on the phone (recording-kept.ts) until the person shares it, and
//   holds no place: no coordinates, no names, no addresses of map pieces.
// - It goes on when the app is closed and opened again, so openings are
//   recorded, and a crash leaves what came before it.
import './perf.css';
import type { AppState } from '../state';
import { stopwatch } from '../../core/perf/stopwatch';
import { addAction, frames, moveKind, slowest, tellsBattery, type Action, type Freeze, type Recording, type Session } from '../../core/perf/recording';
import { timeFrames } from './frame-timing';
import { nextPaint } from './frames';
import { watchLoad } from './marks';
import { plainName } from './card';
import { memoryMB } from './run';
import { dropRecording, keepRecording, keptRecording } from './recording-kept';
import { shareFile } from './share';
import { tester } from '../feedback/tester';
import { weatherDrawn } from '../weather/fills';

/** A gap between two pictures this long is a freeze (ms). */
const FREEZE_MS = 100;
/** How long the map may take to fill in before the recorder stops looking. */
const SETTLE_MS = 15_000;
const CALM_MS = 600;
/** Recording ends by itself after this long on screen, so one left on does not run for days. */
const MOST_SECONDS = 45 * 60;
/** The kept copy is written at most this often while in use. */
const KEEP_MS = 10_000;

/** What more the browser says of a script: time spent laying the page out or paused, and the kind of answer it ran for (never an address). */
const ran = (s: { invokerType?: string; invoker?: string; forcedStyleAndLayoutDuration?: number; pauseDuration?: number }) => {
  const layoutMs = Math.round(s.forcedStyleAndLayoutDuration ?? 0), pausedMs = Math.round(s.pauseDuration ?? 0);
  // Only a promise's own name ("Response.json.then"): other kinds can hold an address.
  const after = s.invokerType === 'resolve-promise' && /^[\w.]+$/.test(s.invoker ?? '') ? s.invoker : undefined;
  return { ...(layoutMs ? { layoutMs } : {}), ...(pausedMs ? { pausedMs } : {}), ...(after ? { after } : {}) };
};
type LongFrame = PerformanceEntry & { scripts?: { duration: number; sourceURL?: string; sourceFunctionName?: string; sourceCharPosition?: number; invokerType?: string; invoker?: string; forcedStyleAndLayoutDuration?: number; pauseDuration?: number }[] };
type Battery = { level: number; charging: boolean };

/** What a control is, without any words from it: a list's rows can carry place names. */
function controlName(el: Element): string {
  const c = el.closest('button, a, input, [role="button"], [role="slider"]') ?? el;
  if (/^[a-z][a-z-]{1,28}$/.test(c.id)) return c.id.replace(/-/g, ' ');
  const cls = typeof c.className === 'string' ? c.className.split(/\s+/)[0] : '';
  return cls ? cls.replace(/-/g, ' ') : c.tagName.toLowerCase();
}

interface Doing {
  t0: number;
  /** When the last finger lifted; 0 while touching. */
  up: number;
  onMap: boolean;
  dragged: boolean;
  name: string;
  layer: string;
  zoom: number;
  tilt: number;
  turn: number;
  gaps: number[];
  /** The part of `gaps` drawn while the map moved. */
  moveGaps: number[];
  moveDraws: number;
  long: { from: number; to: number }[];
  answerMs?: number;
  downloads: number;
}

class Recorder {
  readonly recording: Recording;
  private session: Session;
  private doing: Doing | null = null;
  private fingers = new Set<number>();
  private startXY = [0, 0];
  private pill = document.createElement('button');
  private stopEvents = new AbortController();
  private observers: PerformanceObserver[] = [];
  private longFrames: { from: number; to: number; scripts: NonNullable<Freeze['scripts']> }[] = [];
  private raf = 0;
  private last = 0;
  private keptAt = 0;
  private usedMs = 0;
  private battery: Battery | null = null;
  private stopped = false;

  constructor(private S: AppState, before: Recording | null) {
    this.recording = before ?? {
      version: 1,
      build: (import.meta.env.VITE_BUILD_COMMIT as string | undefined) ?? 'unknown',
      device: {
        userAgent: navigator.userAgent,
        screen: `${innerWidth}×${innerHeight} @${devicePixelRatio}x`,
        installed: matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true,
        cores: navigator.hardwareConcurrency ?? null,
      },
      setup: {},
      sessions: [],
      actions: [],
      leftOut: 0,
    };
    this.session = { started: new Date().toISOString(), seconds: 0, untouched: { seconds: 0, mapDraws: 0, freezes: [], byLayer: {} }, byLayer: {}, downloads: {} };
    if (before) {
      // An opening the recording was on for: the load is timed from the moment the page was asked for.
      this.session.open = watchLoad(() => S.map) as Record<string, number | undefined>;
    }
    this.recording.sessions.push(this.session);
    stopwatch.on = true;
    stopwatch.part = 'recording';
    this.whenMap();
    this.watch();
    this.pill.className = 'rec-pill';
    this.pill.id = 'recording';
    this.pill.addEventListener('click', () => void stopRecording());
    this.time();
    document.body.append(this.pill);
    this.keep(true);
  }

  /** The map comes a little after the app when a recording was left on. */
  private whenMap(): void {
    const { map, prefs } = this.S;
    if (this.stopped) return;
    if (!map || !prefs) { setTimeout(() => this.whenMap(), 20); return; }
    timeOnce(this.S);
    map.on('render', this.onRender);
    this.recording.setup = {
      buildings3d: prefs.buildings3d, hillshade: prefs.hillshade, contours: prefs.contours, stations: prefs.stations,
      cameras: prefs.cameras, mapSettings: prefs.mapSettings, features: prefs.features ?? {},
    };
  }

  /** The count for the layer on screen while nobody touches. */
  private leftAlone() { return (this.session.untouched.byLayer![this.S.active.id] ??= { seconds: 0, mapDraws: 0 }); }

  /** The count for the layer on screen, touched or not. */
  private layerNow() { return (this.session.byLayer![this.S.active?.id ?? 'opening'] ??= { seconds: 0, mapDraws: 0, downloads: 0 }); }

  private onRender = () => {
    this.layerNow().mapDraws++;
    if (!this.doing) { this.session.untouched.mapDraws++; this.leftAlone().mapDraws++; }
    else if (this.S.map.isMoving()) this.doing.moveDraws++;
  };

  private watch(): void {
    const on = { capture: true, passive: true, signal: this.stopEvents.signal } as const;
    addEventListener('pointerdown', (e) => this.down(e), on);
    addEventListener('pointermove', (e) => {
      if (this.doing && !this.doing.up && Math.hypot(e.clientX - this.startXY[0]!, e.clientY - this.startXY[1]!) > 10) this.doing.dragged = true;
    }, on);
    for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, (e) => this.lifted(e), on);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.finish(); this.keep(true); }
      this.last = 0;
    }, on);
    addEventListener('pagehide', () => { delete this.session.cutOff; this.keep(true); }, on);

    const see = (type: string, take: (e: PerformanceEntry) => void) => {
      if (!PerformanceObserver.supportedEntryTypes?.includes(type)) return;
      const o = new PerformanceObserver((l) => l.getEntries().forEach(take));
      o.observe({ type, buffered: false });
      this.observers.push(o);
    };
    see('resource', (e) => this.download(e as PerformanceResourceTiming));
    see('long-animation-frame', (e) => {
      const scripts = ((e as LongFrame).scripts ?? []).map((s) => ({ at: `${(s.sourceURL ?? '').split(/[?#]/)[0]!.split('/').pop() || s.invokerType || '?'} ${s.sourceFunctionName ?? ''}:${s.sourceCharPosition ?? ''}`, ms: Math.round(s.duration), ...ran(s) }));
      this.longFrames.push({ from: e.startTime, to: e.startTime + e.duration, scripts: scripts.sort((a, b) => b.ms - a.ms).slice(0, 4) });
      if (this.longFrames.length > 200) this.longFrames.shift();
    });
    // Chrome only: the battery at the start and now.
    const nav = navigator as Navigator & { getBattery?: () => Promise<Battery> };
    void nav.getBattery?.().then((b) => {
      this.battery = b;
      if (tellsBattery(b)) this.session.battery = { from: b.level, to: b.level, charging: b.charging };
    }).catch(() => { /* not allowed here */ });
    this.raf = requestAnimationFrame(this.tick);
  }

  private down(e: PointerEvent): void {
    if (this.pill.contains(e.target as Node)) return;
    // The first finger down: no other is on the screen, whatever was heard of its lift. A lift that never came (the
    // system took the swipe, or the page rebuilt what was under the finger) made one move of everything after it
    // (Kaden's second recording: 13 of its 15 minutes).
    if (e.isPrimary) this.fingers.clear();
    this.fingers.add(e.pointerId);
    // A second finger joins the first one's move.
    if (this.fingers.size > 1 && this.doing && !this.doing.up) { this.doing.dragged = true; return; }
    this.finish();
    const { map, active } = this.S;
    if (!map || !active) return;
    this.startXY = [e.clientX, e.clientY];
    const target = e.target as Element;
    const canvas = map.getCanvas();
    this.doing = {
      t0: performance.now(), up: 0, dragged: false, onMap: target === canvas || target === canvas.parentElement,
      name: controlName(target), layer: active.id, zoom: map.getZoom(), tilt: map.getPitch(), turn: map.getBearing(),
      gaps: [], moveGaps: [], moveDraws: 0, long: [], downloads: 0,
    };
  }

  private lifted(e: PointerEvent): void {
    this.fingers.delete(e.pointerId);
    const d = this.doing;
    if (!d || d.up || this.fingers.size) return;
    d.up = performance.now();
    if (!d.dragged) void nextPaint().then(() => { d.answerMs = Math.round(performance.now() - d.up); });
    this.settle(d);
  }

  /**
   * Looks until the map is at rest with everything in view and the layer's
   * weather drawn, then files the action. Calm has to last CALM_MS: what a
   * touch starts (a layer's downloads) can begin a moment after it.
   */
  private settle(d: Doing): void {
    let calmSince = 0, drawing = false;
    const look = () => {
      if (this.doing !== d) return;
      const { map } = this.S;
      const now = performance.now();
      if (!drawing) { drawing = true; const free = () => { drawing = false; }; void weatherDrawn().then(free, free); }
      // Nothing being drawn answers before the next look.
      setTimeout(() => {
        if (this.doing !== d) return;
        const calm = !drawing && !map.isMoving() && map.areTilesLoaded();
        calmSince = calm ? calmSince || now : 0;
        if (calmSince && performance.now() - calmSince >= CALM_MS) this.finish(Math.round(calmSince - d.up));
        else if (now - d.up > SETTLE_MS) this.finish(null);
        else look();
      }, 100);
    };
    look();
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const from = this.last;
    this.last = now;
    if (!from || document.hidden) return;
    const gap = now - from;
    this.usedMs += gap;
    this.layerNow().seconds += gap / 1000;
    const d = this.doing;
    if (d) {
      // A touch that came during a freeze: the freeze began before it, and is what it had to wait for.
      d.gaps.push(gap);
      if (this.S.map.isMoving()) d.moveGaps.push(gap);
      if (gap >= FREEZE_MS) d.long.push({ from, to: now });
    } else {
      this.session.untouched.seconds += gap / 1000;
      this.leftAlone().seconds += gap / 1000;
      // A moment later: the browser says what ran in a long frame only after it.
      if (gap >= FREEZE_MS) { const { freezes } = this.session.untouched; setTimeout(() => keepWorst(freezes, this.freeze(from, now), 10), 300); }
    }
    if (Math.floor(this.usedMs / 1000) !== this.session.seconds) this.second();
  };

  private second(): void {
    this.session.seconds = Math.floor(this.usedMs / 1000);
    this.time();
    if (this.total() > MOST_SECONDS) { void stopRecording(); return; }
    if (!this.doing && performance.now() - this.keptAt > KEEP_MS) this.keep();
  }

  private total(): number {
    return this.recording.sessions.reduce((s, x) => s + x.seconds, 0);
  }

  private time(): void {
    const s = this.total();
    this.pill.textContent = `Recording ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · Stop`;
  }

  private freeze(from: number, to: number): Freeze {
    const w = stopwatch.between(from, to);
    const f: Freeze = {
      ms: Math.round(to - from),
      during: w.steps.filter((x) => x.ms >= 1).slice(0, 5).map((x) => ({ name: x.name, ms: Math.round(x.ms) })),
      untimedMs: Math.round(to - from - w.coveredMs),
    };
    const long = this.longFrames.filter((l) => l.from < to && l.to > from).flatMap((l) => l.scripts).sort((a, b) => b.ms - a.ms).slice(0, 4);
    if (long.length) f.scripts = long;
    return f;
  }

  /** Files what is being done. `settledMs`: how long the map took to fill in; left out when it was cut short. */
  private finish(settledMs?: number | null): void {
    const d = this.doing;
    if (!d) return;
    this.doing = null;
    const { map, active } = this.S;
    const change = { zoom: map.getZoom() - d.zoom, tilt: map.getPitch() - d.tilt, turn: ((map.getBearing() - d.turn + 540) % 360) - 180 };
    const now = performance.now();
    const freezes: Freeze[] = [];
    for (const l of d.long) keepWorst(freezes, this.freeze(l.from, l.to), 3);
    const { worstMs } = frames(d.gaps);
    let what: string;
    if (d.onMap) what = d.dragged ? moveKind(change) : 'Tap the map';
    else what = d.dragged ? `Drag: ${d.name}` : active.id !== d.layer ? `Switch to ${active.id}` : `Tap: ${d.name}`;
    const a: Action = {
      what, layer: d.layer, at: Math.round(d.t0 / 1000), zoom: Math.round(d.zoom * 10) / 10, tilt: Math.round(d.tilt),
      worstMs, freezes, downloads: d.downloads,
      steps: stopwatch.between(d.t0, now).steps.filter((x) => x.ms >= 2).slice(0, 8).map((x) => ({ name: x.name, ms: Math.round(x.ms) })),
    };
    const seconds = d.moveGaps.reduce((s, g) => s + g, 0) / 1000;
    // Shorter moves have too few pictures to count.
    if (d.dragged && seconds >= 0.3) a.move = { seconds: Math.round(seconds * 10) / 10, fps: frames(d.moveGaps).fps, mapFps: Math.round(d.moveDraws / seconds) };
    if (d.answerMs !== undefined) a.answerMs = d.answerMs;
    if (settledMs !== undefined) a.settledMs = settledMs;
    addAction(this.recording, a);
  }

  /** Counts a download by the server it came from; the address itself is not kept. */
  private download(e: PerformanceResourceTiming): void {
    let host = 'other';
    try { host = new URL(e.name).host || 'other'; } catch { /* not an address */ }
    if (host === location.host) host = 'the app';
    const h = (this.session.downloads[host] ??= { count: 0, totalMs: 0, maxMs: 0, kB: 0 });
    h.count++;
    h.totalMs += Math.round(e.duration);
    h.maxMs = Math.max(h.maxMs, Math.round(e.duration));
    h.kB += Math.round(e.transferSize / 1024);
    this.layerNow().downloads++;
    if (this.doing) this.doing.downloads++;
  }

  /** Writes the copy on the phone. `leaving`: the app may be closed after this without a word. */
  private keep(leaving = false): void {
    if (this.stopped) return;
    this.keptAt = performance.now();
    if (this.battery && this.session.battery) { this.session.battery.to = this.battery.level; this.session.battery.charging ||= this.battery.charging; }
    const m = memoryMB();
    if (m !== null && Number.isFinite(m)) this.session.memoryMB = Math.max(this.session.memoryMB ?? 0, m);
    // On screen, a copy that is never followed by another means the app was cut off.
    if (leaving) delete this.session.cutOff; else this.session.cutOff = true;
    keepRecording({ on: true, recording: this.recording });
  }

  stop(): Recording {
    this.finish();
    this.keep(true);
    this.stopped = true;
    stopwatch.on = false;
    cancelAnimationFrame(this.raf);
    this.stopEvents.abort();
    for (const o of this.observers) o.disconnect();
    this.S.map?.off('render', this.onRender);
    this.pill.remove();
    keepRecording({ on: false, recording: this.recording });
    return this.recording;
  }
}

function keepWorst(list: Freeze[], f: Freeze, most: number): void {
  list.push(f);
  list.sort((a, b) => b.ms - a.ms);
  list.length = Math.min(list.length, most);
}

let timed = false;
/** The map's frames are timed from the first recording on; with the stopwatch off that costs nothing. */
function timeOnce(S: AppState): void {
  if (timed) return;
  timed = true;
  timeFrames(S.map);
}

let now: Recorder | null = null;

export function startRecording(S: AppState): void {
  now ??= new Recorder(S, null);
}

/** The app was opened with a recording left on. */
export function resumeRecording(S: AppState): void {
  const kept = keptRecording();
  if (kept?.on && !now) now = new Recorder(S, kept.recording);
}

export function stopRecording(): void {
  if (!now) return;
  const r = now.stop();
  now = null;
  showRecording(r);
}

export function showKept(): void {
  const kept = keptRecording();
  if (kept) showRecording(kept.recording);
}

const esc = (x: string) => x.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const sec = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);

function showRecording(r: Recording): void {
  document.querySelector('.rec-card')?.remove();
  const card = document.createElement('div');
  card.className = 'perf-card rec-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Performance recording');
  const seconds = r.sessions.reduce((s, x) => s + x.seconds, 0);
  const cut = r.sessions.filter((x) => x.cutOff).length;
  const opens = r.sessions.flatMap((x) => (x.open?.everything ? [x.open.everything] : []));
  const slow = slowest(r.actions).filter((g) => g.felt > 0).slice(0, 12);
  const rows = slow.map((g) => {
    const said = [
      g.fps !== null ? `${g.fps} fps` : '',
      g.answerMs !== null ? `answers in ${sec(g.answerMs)}` : '',
      g.settledMs !== null && g.settledMs > 1000 ? `map full in ${sec(g.settledMs)}` : '',
      `longest freeze ${sec(g.worstMs)}`,
      g.mostly ? `mostly ${plainName(g.mostly.name).replace(/^· /, '')}` : '',
    ].filter(Boolean).join(' · ');
    return `<tr><td class="rec-what">${esc(g.what)}<br><span class="perf-dim">${esc(g.layer)} · ×${g.count}</span></td><td>${esc(said)}</td></tr>`;
  }).join('');
  card.innerHTML = `<div class="perf-title">Performance recording</div>
    <div class="perf-sub">${Math.floor(seconds / 60)} min ${seconds % 60} s of use · ${r.actions.length + r.leftOut} touches${opens.length ? ` · opened in ${opens.map(sec).join(', ')}` : ''}</div>
    ${cut ? `<div class="perf-warn">The app stopped without warning ${cut === 1 ? 'once' : `${cut} times`} while recording, most likely a crash.</div>` : ''}
    <div class="perf-sub">It is only on this phone. Share it to send it to Claude: it holds what was tapped and how fast the app answered, and not where you looked.</div>
    <div class="perf-buttons">${tester() ? '<button class="rec-send">Send</button>' : ''}<button class="rec-share">Share</button><button class="rec-close">Close</button></div>
    <div class="perf-head">Slowest first</div>
    ${rows ? `<table class="perf-table"><tbody>${rows}</tbody></table>` : '<div class="perf-text">Nothing slow was recorded.</div>'}
    <div class="perf-buttons"><button class="rec-delete">Delete recording</button></div>`;
  const on = (sel: string, fn: (b: HTMLButtonElement) => void) => card.querySelector<HTMLButtonElement>(sel)!.addEventListener('click', (e) => fn(e.currentTarget as HTMLButtonElement));
  on('.rec-share', (b) => {
    const stamp = (r.sessions[0]?.started ?? '').slice(0, 16).replace(/[:T]/g, '-');
    // A .txt: Chrome on Android does not share .json files.
    void shareFile(new File([JSON.stringify(r)], `tempest-recording-${stamp}.txt`, { type: 'text/plain' }), 'Tempest recording')
      .then((said) => { b.textContent = said === null ? 'Share' : said === 'Saved' ? 'Shared' : said; }, () => { b.textContent = 'Share failed'; });
  });
  if (tester()) on('.rec-send', (b) => {
    b.disabled = true;
    b.textContent = 'Sending…';
    void import('../feedback/send-recording').then((m) => m.sendRecording(r)).then((said) => { b.textContent = said; }, () => { b.disabled = false; b.textContent = 'Send failed'; });
  });
  on('.rec-close', () => card.remove());
  on('.rec-delete', () => { dropRecording(); card.remove(); });
  document.body.append(card);
}
