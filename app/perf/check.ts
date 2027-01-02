// The automatic check (Settings, Performance, "Check everything"; Kaden, Dec
// 31 2026). The phone runs the app by itself: every layer, panel and page is
// opened and looked at, at fixed places round Whistler and Howe Sound, and the
// full check then goes on with the speed test's tour (tour.ts) and its feature
// check (features.ts). What did not work, what was slow and which servers did
// not answer go on a card, to send (app/feedback) or share.
//
// It cannot see what merely looks wrong, or a believable wrong forecast.
//
// - Nothing is saved: the choices, the pin, the time and the view go back.
// - Forecast calls are counted and capped (core/perf/check.ts), so the check
//   never uses up the hour.
// - The results so far are kept after every part, so a crash still leaves them.
import './perf.css';
import type { AppState } from '../state';
import type { LayerSlots } from '../../layers/contract';
import { badWords, blank, impossible, judge, MOST_CALLS, type CheckKind, type Finding } from '../../core/perf/check';
import { reportFolder, scrub, withoutPlace, type ReportFile } from '../../core/feedback/report';
import { stopwatch } from '../../core/perf/stopwatch';
import { callsSince, clockNow, roomIn } from '../data/api-cache';
import { mapPicture, screenPicture } from '../feedback/picture';
import { gather, randomLetters } from '../feedback/gather';
import { pictureFile, SAID, sendReport, textFile } from '../feedback/send';
import { tester } from '../feedback/tester';
import { errors, watchPage } from '../feedback/watch';
import { closePanel } from '../shell/panel';
import { savedOnlyActive } from '../data/connection';
import { choicesNow, dropCheck, keepCheck, keptCheck, putChoicesBack, type KeptCheck } from './check-kept';
import { keptRecording } from './recording-kept';
import { timeFrames } from './frame-timing';
import { sleep, type FrameStats } from './frames';
import { watchFetches, type FetchRecord } from './marks';
import { move, Runner, settled, type StepResult } from './run';
import { shareFile } from './share';
import { mountainToRange, MOUNTAINS, hasOwnMark, ownMark, pan, pickLayer, pinDrops, PINS } from './tour';

/** Where the water layers are looked at: Horseshoe Bay, on Howe Sound. */
const SEA = { lng: -123.27, lat: 49.385 };
/** The most pictures of things that did not work. */
const MOST_PICTURES = 6;
/** Layers whose weather must have been drawn to count as open. */
const DRAWN = ['precipitation', 'temperature', 'wind'];
const WATER = ['tide', 'waves', 'rivers'];

/** What a part of the check hands back: what did not work, and how long it took to be ready. */
interface Look { wrong: string[]; readyMs?: number | null; frames?: FrameStats; freezeMs?: number }

type LookAt = (feature: string, fn: () => Promise<Look>, opts?: { own?: boolean; free?: boolean }) => Promise<void>;

let fetches: FetchRecord[] | null = null;
let timed = false;
let running = false;
/** Pictures of what did not work, until the card is closed. */
const pictures: string[] = [];

const host = (url: string) => { try { return new URL(url, location.href).host; } catch { return 'a server'; } };
const shownText = (sel: string) => document.querySelector<HTMLElement>(sel)?.innerText ?? '';

/** Waits for something to be so; how long it took, or null. */
async function until(ok: () => boolean, maxMs: number): Promise<number | null> {
  const t0 = performance.now();
  while (performance.now() - t0 < maxMs) {
    if (ok()) return performance.now() - t0;
    await sleep(50);
  }
  return null;
}

/** The start card: what each check costs, and its buttons. */
export function openCheck(S: AppState): void {
  if (running) return;
  const card = perfCard('Check everything', 'check-start');
  const battery = 'Put the phone down and leave it: it runs by itself, and the screen stays on. Wi-Fi and a charger are best.';
  card.innerHTML = `<div class="perf-title">Check everything</div>
    <p class="perf-text">The app opens every feature by itself and looks for bugs and slow spots. ${battery}</p>
    <p class="perf-text"><b>Quick</b>: every feature once, about 5 minutes. <b>Full</b>: also the speed tour and what each map feature costs, about 15 minutes.</p>
    <div class="perf-warn" role="status"></div>
    <div class="perf-buttons"><button class="check-quick">Quick check</button><button class="check-full">Full check</button></div>
    <div class="perf-buttons"><button class="perf-close">Close</button></div>`;
  card.classList.add('perf-start-card');
  const warn = card.querySelector<HTMLElement>('.perf-warn')!;
  const go = (kind: CheckKind) => () => {
    const why = notNow(kind);
    if (why) { warn.textContent = why; return; }
    card.remove();
    void run(S, kind);
  };
  card.querySelector('.check-quick')!.addEventListener('click', go('quick'));
  card.querySelector('.check-full')!.addEventListener('click', go('full'));
  card.querySelector('.perf-close')!.addEventListener('click', () => card.remove());
}

function notNow(kind: CheckKind): string | null {
  if (keptRecording()?.on) return 'Stop the performance recording first.';
  if (!navigator.onLine || savedOnlyActive()) return 'The check needs a connection.';
  const wait = roomIn(MOST_CALLS[kind]);
  return wait > 0 ? `Too little of this hour's free forecast is left. Try again at ${new Date(Date.now() + wait).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })}.` : null;
}

function perfCard(label: string, cls: string): HTMLElement {
  document.querySelector(`.${cls}`)?.remove();
  const card = document.createElement('div');
  card.className = `perf-card ${cls}`;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', label);
  document.body.append(card);
  return card;
}

async function run(S: AppState, kind: CheckKind): Promise<void> {
  running = true;
  pictures.length = 0;
  watchPage();
  fetches ??= watchFetches();
  if (!timed) { timed = true; timeFrames(S.map); }
  stopwatch.on = true;
  const began = clockNow();
  const kept: KeptCheck = { kind, started: new Date().toISOString(), findings: [], build: (import.meta.env.VITE_BUILD_COMMIT as string | undefined) ?? 'unknown', doing: 'starting', done: false, calls: 0, before: choicesNow(), result: null };
  const keep = () => { kept.calls = Math.round(callsSince(began)); keepCheck(kept); };
  keep();

  const home = { center: S.map.getCenter(), zoom: S.map.getZoom(), pitch: S.map.getPitch(), bearing: S.map.getBearing() };
  const was = { layer: S.active, pin: S.pin.get(), index: S.cursor.index, time: S.cursor.time };

  const runner = new Runner(S, { mode: 'check', marks: {}, fetches }, 'Check', (r) => { kept.result = r; keep(); });
  let stopped = false, free = false;
  const stop = document.createElement('button');
  stop.className = 'rec-pill check-stop';
  stop.textContent = 'Stop the check';
  stop.addEventListener('click', () => { stopped = true; stop.textContent = 'Stopping…'; });
  runner.gate = () => (stopped ? 'the check was stopped' : !free && callsSince(began) >= MOST_CALLS[kind] ? 'the check had used its share of the free forecast' : null);

  // The tour's and the feature check's parts are judged as they end; the check's own judge themselves.
  let errorsBefore = errors.length, fetchesBefore = fetches.length;
  runner.after = (r) => {
    if (r.group !== 'Check') kept.findings.push(judgePart(r, errors.slice(errorsBefore).map((e) => e.text), failed(fetchesBefore)));
    errorsBefore = errors.length;
    fetchesBefore = fetches!.length;
  };

  /**
   * Looks at one feature. `own`: the screen may hold the person's own hikes, so no picture is taken.
   * `free`: it asks (almost) nothing of the forecast, so it is looked at even with the share spent.
   */
  const look: LookAt = async (feature, fn, opts = {}) => {
    free = !!opts.free;
    kept.doing = feature;
    keep();
    const e0 = performance.now(), f0 = fetches!.length;
    let seen: Look = { wrong: [] };
    const r = await runner.step(feature, 'Check', async (part) => {
      seen = await fn().catch((err: unknown) => ({ wrong: [`stopped with: ${scrub(err instanceof Error ? err.message : String(err))}`] }));
      if (seen.frames) part.frames = seen.frames;
      part.data.readyMs = seen.readyMs ?? null;
    });
    if (r.data.leftOut) { kept.findings.push({ feature, verdict: 'skipped', said: [String(r.data.leftOut)] }); return; }
    const found = judge(feature, {
      wrong: seen.wrong,
      errors: errors.filter((e) => e.at >= e0).map((e) => e.text),
      sources: [...new Set([...failed(f0), ...(seen.wrong.length ? waiting(f0) : [])])],
      readyMs: seen.readyMs ?? null,
      fps: seen.frames?.fps ?? null,
      worstMs: Math.max(seen.freezeMs ?? 0, seen.frames?.worstMs ?? 0),
      interrupted: !!r.interruptedSeconds,
    });
    if (found.verdict === 'bug' && !opts.own && pictures.length < MOST_PICTURES) {
      const shot = await screenPicture(S.map).catch(() => null);
      if (shot) { pictures.push(shot.url); found.picture = pictures.length; }
    }
    kept.findings.push(found);
  };

  try {
    await runner.begin();
    document.body.append(stop);
    await quickCheck(S, runner, look);
    free = false;
    if (kind === 'full') {
      kept.doing = 'the speed tour';
      const [tour, features] = [await import('./tour'), await import('./features')];
      // The tour's first part reports how the app opened: not known for a check started from Settings.
      await tour.runBasics(runner);
      await tour.runTour(runner);
      kept.doing = 'what each map feature costs';
      await features.runFeatures(runner);
    }
  } catch (err) {
    kept.findings.push({ feature: 'The check itself', verdict: 'bug', said: [scrub(err instanceof Error ? err.message : String(err))] });
  } finally {
    await toMap(S);
    closePanel();
    if (S.active !== was.layer) await pickLayer(runner, was.layer).catch(() => undefined);
    if (was.pin) S.pin.set(was.pin);
    if (was.time) S.cursor.setTime(was.time); else S.cursor.setIndex(was.index);
    S.map.jumpTo(home);
    // The choices, on the phone and in the app, as they were.
    putChoicesBack(kept.before);
    if (kept.before) Object.assign(S.prefs, JSON.parse(kept.before) as object);
    runner.finish();
    stop.remove();
    stopwatch.on = false;
    kept.done = true;
    keep();
    running = false;
    showCheck(kept);
  }
}

/** Servers that failed since a request: no answer, or an error of their own. An answer of "nothing here" (404) is not one. */
function failed(since: number): string[] {
  const bad = fetches!.slice(since).filter((f) => (f.error ? !/Abort/.test(f.error) : f.status >= 500 || f.status === 429 || f.status === 401 || f.status === 403));
  return [...new Set(bad.map((f) => `${host(f.url)}${f.status ? ` (${f.status})` : ''}`))];
}

/** Servers that have kept the app waiting for more than 10 s since a request. */
function waiting(since: number): string[] {
  return fetches!.slice(since).filter((f) => f.status === 0 && !f.error && f.ms === 0 && performance.now() - f.start > 10_000).map((f) => host(f.url));
}

function judgePart(r: StepResult, threw: string[], sources: string[]): Finding {
  const feature = `${r.group === 'Features' ? '' : 'Tour: '}${r.name}`;
  if (r.data.leftOut) return { feature, verdict: 'skipped', said: [String(r.data.leftOut)] };
  // "Draw" and the feature parts redraw the map on purpose, so only the tour's own movement is judged for speed.
  const f = r.group === 'Features' ? undefined : r.frames;
  const wrong = [
    ...(r.error ? [scrub(r.error)] : []),
    // A flight notes how long its weather took; none at all (null) is a fault, though nothing threw.
    ...('weatherMs' in r.data && r.data.weatherMs === null ? ['no weather on the map 20 s after arriving'] : []),
    ...((r.data.switches as { layer: string; readyMs: number | null }[] | undefined) ?? []).filter((x) => x.readyMs === null).map((x) => `${x.layer}: not on the map in 15 s`),
  ];
  return judge(feature, { wrong, errors: threw, sources: (r.said ?? []).some((x) => /forecast service is busy/.test(x)) ? [...new Set([...sources, 'the forecast service'])] : sources, readyMs: null, fps: f && f.mapDraws > 5 ? f.fps : null, worstMs: f?.worstMs ?? 0, interrupted: !!r.interruptedSeconds });
}

/** Back from Find, Trips or a trip to the map. */
async function toMap(S: AppState): Promise<void> {
  for (let k = 0; k < 4 && S.active.ownCard; k++) {
    document.getElementById('trip-back')?.click();
    await sleep(700);
  }
}

async function quickCheck(S: AppState, run: Runner, look: LookAt): Promise<void> {
  const { map } = S;
  const pinAt = (p: { lng: number; lat: number }) => S.pin.set({ lng: p.lng, lat: p.lat, kind: 'dropped', name: null });
  await toMap(S);
  S.sheet?.set('collapsed');
  const first = S.active;

  await look('The map', async () => {
    const wrong: string[] = [];
    map.jumpTo({ center: MOUNTAINS.whistler.peak, zoom: MOUNTAINS.whistler.zoom, bearing: 0 });
    pinAt(PINS.peak);
    const ready = await settled(S, null, 20_000);
    if (ready === null) wrong.push('the map was not complete after 20 s');
    const shot = await mapPicture(map);
    if (!shot) wrong.push('the map did not draw');
    else {
      const small = document.createElement('canvas');
      small.width = small.height = 32;
      const g = small.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(shot, 0, 0, 32, 32);
      if (blank(g.getImageData(0, 0, 32, 32).data)) wrong.push('the map is one flat colour');
    }
    return { wrong, readyMs: ready };
  });

  const layer = async (l: LayerSlots): Promise<Look> => {
    const wrong: string[] = [];
    const x = l === S.active ? null : await pickLayer(run, l, false);
    if (S.active !== l) return { wrong: ['it did not open from the Layers window'] };
    const ready = (x?.readyMs ?? null) as number | null;
    if (x && x.readyMs === null && DRAWN.includes(l.id) && document.body.dataset.fill !== 'ready') wrong.push('no weather on the map in 15 s');
    if (x && x.readyMs === null && hasOwnMark(l) && !ownMark(l)) wrong.push('nothing of it on the map in 15 s');
    if (ownMark(l) === 'error') wrong.push('its data did not come');
    if (x && x.settleMs === null) wrong.push('the map was not complete after 15 s');
    if (!l.mapOnly) {
      if ((await until(() => document.querySelector<HTMLElement>('.pin-readout')?.dataset.loading === 'false', 25_000)) === null) wrong.push('the pin never showed a value');
      const odd = impossible(l.id, shownText('#hero-value'), shownText('#hero-unit'));
      if (odd) wrong.push(odd);
    }
    S.sheet?.set('up');
    await sleep(900);
    if (document.body.dataset.sheet !== 'up') wrong.push('its card did not pull up');
    const words = `${shownText('.pin-readout')} ${shownText('#sheet')}`;
    for (const w of badWords(words)) wrong.push(`its card says "${w}"`);
    S.sheet?.set('collapsed');
    await sleep(400);
    return { wrong, readyMs: ready, freezeMs: (x?.worstFrameMs as number | undefined) ?? 0 };
  };
  const layers = S.layers.filter((l) => !l.ownCard);
  for (const l of layers.filter((x) => !WATER.includes(x.id))) await look(l.title, () => layer(l));
  // The sea's layers by the sea.
  const sea = layers.filter((x) => WATER.includes(x.id));
  if (sea.length) {
    map.jumpTo({ center: [SEA.lng, SEA.lat], zoom: 11 });
    pinAt(SEA);
    await settled(S, null, 15_000);
    for (const l of sea) await look(l.title, () => layer(l));
    map.jumpTo({ center: MOUNTAINS.whistler.peak, zoom: MOUNTAINS.whistler.zoom });
    pinAt(PINS.peak);
  }
  // The rest on a layer with a forecast.
  const forecast = S.layers.find((l) => l.id === 'temperature') ?? first;
  if (S.active !== forecast && run.gate() === null) await pickLayer(run, forecast, false);

  await look('The pin', async () => {
    const r: StepResult = { name: 'pins', group: 'Check', notes: [], data: {} };
    // From another place: a pin that does not move asks for nothing.
    pinAt({ lng: MOUNTAINS.whistler.peak[0], lat: MOUNTAINS.whistler.peak[1] });
    await until(() => document.body.dataset.series === 'ready', 30_000);
    await pinDrops(run, r);
    const drops = r.data.drops as { where: string; shownMs: number | null; forecastMs: number | null }[];
    return {
      wrong: drops.flatMap((d) => [...(d.shownMs === null ? [`no value on the ${d.where} in 30 s`] : []), ...(d.forecastMs === null ? [`no forecast on the ${d.where} in 60 s`] : [])]),
      readyMs: Math.max(...drops.map((d) => d.shownMs ?? 0)), ...(r.frames ? { frames: r.frames } : {}),
    };
  });

  await look('The time line', async () => {
    const wrong: string[] = [], start = S.cursor.index, before = shownText('#cursor-time');
    S.cursor.setIndex(start + 6);
    await sleep(300);
    if (S.cursor.index === start) wrong.push('the time did not move');
    else if (shownText('#cursor-time') === before) wrong.push('the clock kept its old time');
    const t = performance.now();
    const drawn = await run.readyAfter(t - 300, 15_000);
    if (drawn === null) wrong.push('the map did not follow the time in 15 s');
    S.cursor.setIndex(start);
    await settled(S, null, 10_000);
    return { wrong, readyMs: drawn };
  });

  await look('Play', async () => {
    const start = S.cursor.index, button = document.getElementById('play-button')!;
    button.click();
    run.rec.start();
    const moved = await until(() => S.cursor.index >= start + 2, 20_000);
    await sleep(3000);
    const frames = run.rec.stop();
    const at = S.cursor.index;
    button.click();
    await sleep(1500);
    const wrong = moved === null ? ['it did not play in 20 s'] : S.cursor.index > at + 1 ? ['it did not stop'] : [];
    S.cursor.setIndex(start);
    return { wrong, frames };
  });

  await look('Moving the map', async () => {
    const r: StepResult = { name: 'move', group: 'Check', notes: [], data: {} };
    run.rec.start();
    await pan(S);
    const frames = run.rec.stop();
    await mountainToRange(run, r, MOUNTAINS.whistler);
    const out = r.frames!;
    return { wrong: [], frames: { ...frames, fps: Math.min(frames.fps, out.fps), worstMs: Math.max(frames.worstMs, out.worstMs) } };
  });

  await look('Tilting and turning', async () => {
    const pitch = map.getPitch();
    run.rec.start();
    await move(S, { pitch: 55, bearing: 40, duration: 1500 });
    await move(S, { pitch, bearing: 0, duration: 1500 });
    const frames = run.rec.stop();
    return { wrong: (await settled(S, null, 15_000)) === null ? ['the map was not complete after 15 s'] : [], frames };
  });

  for (const [name, id] of [['Layers window', 'layer-button'], ['Source window', 'model-pill'], ['Map options', 'map-layers'], ['Search window', 'search-button']] as const) {
    await look(name, async () => {
      const wrong: string[] = [];
      document.getElementById(id)?.click();
      const open = await until(() => !!document.querySelector(".panel:not([data-open='false']) .panel-body"), 3000);
      await sleep(500);
      if (open === null) return { wrong: ['it did not open'] };
      for (const w of badWords(shownText('.panel'))) wrong.push(`it says "${w}"`);
      if (id === 'map-layers') wrong.push(...await switches(S, run));
      if (id === 'search-button') wrong.push(...await searching());
      document.querySelector<HTMLElement>('.panel .panel-close')?.click();
      if ((await until(() => !document.querySelector('.panel'), 3000)) === null) wrong.push('it did not close');
      return { wrong, readyMs: open };
    }, { free: true });
  }

  await look('Settings', async () => {
    S.settings.open(document.getElementById('layer-button')!);
    const open = await until(() => !!document.getElementById('app-version'), 3000);
    const wrong = open === null ? ['it did not open'] : badWords(shownText('.panel')).map((w) => `it says "${w}"`);
    await sleep(500);
    closePanel();
    await sleep(500);
    return { wrong, readyMs: open };
  }, { free: true });

  // Find and Trips can show the person's own hikes: looked at, never pictured.
  await look('Find and a trip', async () => {
    const wrong: string[] = [];
    document.getElementById('open-find')?.click();
    if ((await until(() => document.body.dataset.page === 'find', 5000)) === null) return { wrong: ['Find did not open'] };
    const list = () => document.querySelector<HTMLElement>('.route-item-open');
    S.sheet?.set('up');
    const ready = await until(() => !!list(), 20_000);
    if (ready === null) wrong.push('no hikes near Whistler in 20 s');
    else {
      list()!.click();
      if ((await until(() => document.body.dataset.page === 'trip', 15_000)) === null) wrong.push('a hike’s page did not open');
      else {
        await sleep(4000);
        for (const w of badWords(shownText('#sheet'))) wrong.push(`the page says "${w}"`);
      }
    }
    await toMap(S);
    if (S.active.ownCard) wrong.push('the back button did not return to the map');
    return { wrong, readyMs: ready };
  }, { own: true, free: true });

  await look('Your trips', async () => {
    document.getElementById('open-trips')?.click();
    const open = await until(() => document.body.dataset.page === 'trips', 5000);
    await sleep(1000);
    const wrong = open === null ? ['it did not open'] : badWords(shownText('#sheet')).map((w) => `it says "${w}"`);
    await toMap(S);
    return { wrong, readyMs: open };
  }, { own: true, free: true });

  await look('The globe', async () => {
    run.rec.start();
    await move(S, { center: [-110, 45], zoom: 1.6, pitch: 0, duration: 3000 });
    const frames = run.rec.stop();
    const wrong = (await settled(S, null, 20_000)) === null ? ['the map was not complete after 20 s'] : [];
    map.jumpTo({ center: MOUNTAINS.whistler.peak, zoom: MOUNTAINS.whistler.zoom });
    await settled(S, null, 15_000);
    return { wrong, frames };
  });
}

/** The map options' switches, each turned over and back. */
async function switches(S: AppState, run: Runner): Promise<string[]> {
  const wrong: string[] = [];
  const names = [...document.querySelectorAll<HTMLElement>('.panel .toggle-tile')].map((b) => b.textContent?.trim() ?? '');
  const tile = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('.panel .toggle-tile')].find((b) => b.textContent?.trim() === name);
  for (const name of names) {
    const b = tile(name);
    if (!b || b.disabled || run.gate() !== null) continue;
    const was = b.getAttribute('aria-pressed');
    b.click();
    await sleep(250);
    if (tile(name)?.getAttribute('aria-pressed') === was) wrong.push(`${name} did not switch`);
    await settled(S, null, 8000);
    if (tile(name)?.getAttribute('aria-pressed') !== was) tile(name)?.click();
    await sleep(250);
  }
  return wrong;
}

/** A place typed in the search window; nothing found is chosen. */
async function searching(): Promise<string[]> {
  const field = document.querySelector<HTMLInputElement>('.panel .search-field');
  if (!field) return ['its field is missing'];
  field.value = 'Whistler';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return (await until(() => !!document.querySelector('.panel .search-results')?.children.length, 15_000)) === null ? ['"Whistler" found nothing in 15 s'] : [];
}

const esc = (x: string) => x.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const HEADS = [['bug', 'Did not work'], ['source', 'A server did not answer'], ['slow', 'Slow'], ['skipped', 'Left out'], ['fine', 'Fine']] as const;

/** The results: what to look at first, then Send and Share. */
export function showCheck(k: KeptCheck): void {
  const card = perfCard('Check results', 'check-card');
  const of = (v: Finding['verdict']) => k.findings.filter((f) => f.verdict === v);
  card.innerHTML = `<div class="perf-title">Check results</div>
    <div class="perf-sub">${k.kind === 'full' ? 'Full' : 'Quick'} check · ${of('bug').length} did not work · ${of('slow').length} slow · ${of('fine').length} fine</div>
    <p class="perf-text">It was run at fixed places, so nothing here says where you are.</p>
    <div class="perf-warn" role="status"></div>
    <div class="perf-buttons">${tester() ? '<button class="check-send">Send</button>' : ''}<button class="check-share">Share</button><button class="perf-close">Close</button></div>
    ${HEADS.map(([v, head]) => (of(v).length ? `<div class="perf-head">${head}</div><table class="perf-table"><tbody>${of(v).map((f) => `<tr><td class="rec-what">${esc(f.feature)}</td><td>${esc(f.said.join(' · ') || 'yes')}</td></tr>`).join('')}</tbody></table>` : '')).join('')}`;
  const status = card.querySelector<HTMLElement>('.perf-warn')!;
  card.querySelector('.perf-close')!.addEventListener('click', () => { card.remove(); dropCheck(); pictures.length = 0; });
  card.querySelector('.check-share')!.addEventListener('click', () => {
    void shareFile(new File([asFile(k)], `tempest-check-${k.started.slice(0, 16).replace(/[:T]/g, '-')}.txt`, { type: 'text/plain' }), 'Tempest check')
      .then((said) => { if (said) status.textContent = said === 'Saved' ? 'Shared.' : said; }, () => { status.textContent = 'Share failed'; });
  });
  card.querySelector<HTMLButtonElement>('.check-send')?.addEventListener('click', (e) => void (async () => {
    const b = e.currentTarget as HTMLButtonElement;
    b.disabled = true;
    status.textContent = 'Sending…';
    try {
      const files: ReportFile[] = pictures.map((p, i) => pictureFile(`did-not-work-${i + 1}.jpg`, p));
      files.push(textFile('check.json', asFile(k)));
      // Where the person is now is no part of a check.
      files.push(textFile('report.json', JSON.stringify(withoutPlace(gather('check', k.findings.filter((f) => f.verdict === 'bug').map((f) => ({ text: `${f.feature}: ${f.said.join(' · ')}` })))), null, 1)));
      status.textContent = SAID[await sendReport(reportFolder('check', new Date(), randomLetters()), files)];
    } catch (err) {
      b.disabled = false;
      status.textContent = err instanceof Error ? err.message : 'It could not be sent.';
    }
  })());
}

/** The whole check as text, without an address or a coordinate in it. */
const asFile = (k: KeptCheck): string => JSON.stringify({ ...k, before: undefined }, (_key, v: unknown) => (typeof v === 'string' ? scrub(v) : v));

/** The app was cut off while a check ran, most likely a crash: what it had, and what it was doing. */
export function showCutOff(k: KeptCheck): void {
  k.done = true;
  k.findings.unshift({ feature: k.doing, verdict: 'bug', said: ['the app closed or reloaded by itself here, most likely a crash'] });
  keepCheck(k);
  showCheck(k);
}

/** The last check, kept until its card is closed. */
export function showLast(): void {
  const k = keptCheck();
  if (k) showCheck(k);
}
