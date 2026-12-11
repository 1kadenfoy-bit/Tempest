// The ?perf results card: one screen Kaden can scroll and screenshot.
//   - his targets (docs/wishes/performance.md) beside what this phone measured;
//   - where the time went: for each part of the test, the app's own steps that
//     took the most of the main processor, and what ran during the longest freeze;
//   - the feature check: what each feature adds to a frame, a pan and a switch.
// "Save file" hands every number to the share sheet as a file; "Copy numbers"
// puts them on the clipboard as text, to paste into the chat.
import './perf.css';
import type { FrameStats } from './frames';
import { dropKept, type StepResult, type TourResult } from './run';

const s = (ms: number | undefined | null) => (typeof ms === 'number' ? `${(ms / 1000).toFixed(1)} s` : '—');
const esc = (x: string) => x.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const ms1 = (x: number) => (x >= 10 ? String(Math.round(x)) : x.toFixed(1));

interface Row { what: string; got: string; target: string; ok: boolean | null }

function frameRow(st: StepResult | undefined, what: string, f: FrameStats | undefined = st?.frames): Row {
  if (!f) return { what, got: st?.error ? `failed: ${st.error}` : '—', target: '30 / 24 fps', ok: null };
  const cut = st?.interruptedSeconds ? ' · interrupted' : '';
  return { what, got: `${f.fps} fps · slowest 1% ${f.low1} · worst ${f.worstMs} ms${cut}`, target: '30 / 24 fps', ok: st?.interruptedSeconds ? null : f.fps >= 30 && f.low1 >= 24 };
}

function switchRows(st: StepResult | undefined, where: string): Row[] {
  const sw = (st?.data.switches ?? []) as { layer: string; readyMs: number | null; worstFrameMs: number }[];
  return sw.map((x) => ({ what: `${where}${x.layer}`, got: `${x.readyMs === null ? 'none in 15 s' : s(x.readyMs)} · hitch ${x.worstFrameMs} ms`, target: 'under 1 s', ok: st?.interruptedSeconds ? null : x.readyMs !== null && x.readyMs < 1000 }));
}

/** One mountain to the range and back: each zoom's frames, and how long its weather took. */
function rangeRows(st: StepResult | undefined, where: string): Row[] {
  if (!st) return [];
  const d = st.data as { in?: FrameStats; weatherOutMs?: (number | null)[]; weatherInMs?: (number | null)[] };
  const w = (x: (number | null)[] | undefined) => (x ?? []).map((v) => (v === null ? 'none' : s(v))).join(', ') || '—';
  return [
    frameRow(st, `${where}: mountain → range`),
    { what: '· weather at the range', got: w(d.weatherOutMs), target: '', ok: null },
    frameRow(st, `${where}: range → mountain`, d.in),
    { what: '· weather at the mountain', got: w(d.weatherInMs), target: '', ok: null },
  ];
}

/** The pin dropped on Whistler's peak, in the village and on the peak again (rule 16). */
function pinRows(st: StepResult | undefined): Row[] {
  if (!st) return [];
  const drops = (st.data.drops ?? []) as { where: string; shownMs: number | null; forecastMs: number | null }[];
  return [
    frameRow(st, 'Pins at Whistler'),
    ...drops.map((d) => ({ what: `· pin: ${d.where}`, got: `shown ${d.shownMs === null ? 'not in 30 s' : `${d.shownMs} ms`} · forecast ${d.forecastMs === null ? 'not in 60 s' : s(d.forecastMs)}`, target: '', ok: null } as Row)),
  ];
}

export function rows(r: TourResult): Row[] {
  const by = (n: string) => r.steps.find((x) => x.name === n);
  const open = by('Open')?.data as Record<string, number | undefined> | undefined;
  const out: Row[] = [];
  out.push({ what: 'Open: everything', got: open?.gaveUpAt ? `not in ${s(open.gaveUpAt)} · went on without it` : s(open?.everything), target: 'under 7 s', ok: typeof open?.everything === 'number' ? open.everything < 7000 : false });
  out.push({ what: '· first map', got: s(open?.firstMap), target: '', ok: null });
  out.push({ what: '· first weather', got: s(open?.firstWeather), target: '', ok: null });
  out.push({ what: '· pin forecast', got: open?.pinForecastFailed ? 'failed' : s(open?.pinForecast), target: '', ok: null });
  const draw = by('Draw')?.data as { flat?: { msPerFrame: number; cpuMs: number | null }; tilted?: { msPerFrame: number; cpuMs: number | null } } | undefined;
  const yard = by('Yardstick')?.data as { ms?: number } | undefined;
  if (yard?.ms !== undefined) out.push({ what: 'Yardstick', got: `${yard.ms} ms`, target: '', ok: null });
  if (draw?.flat) {
    out.push({ what: 'One frame, still', got: `${draw.flat.msPerFrame} ms flat · ${draw.tilted?.msPerFrame ?? '—'} ms tilted`, target: '', ok: null });
    if (draw.flat.cpuMs !== null) out.push({ what: '· main processor', got: `${draw.flat.cpuMs} ms flat · ${draw.tilted?.cpuMs ?? '—'} ms tilted`, target: '', ok: null });
  }
  if (by('Pan')) {
    out.push(frameRow(by('Pan'), 'Pan'));
    out.push(frameRow(by('Pinch'), 'Pinch'));
    out.push(...rangeRows(by('Mountain to range'), 'Whistler'));
    out.push(...pinRows(by('Pins at Whistler')));
    out.push(frameRow(by('Tilt 3D'), 'Tilt 3D'));
    const drag = by('Drag time')?.data as { steps?: number; drawn?: number; catchUpMs?: number | null } | undefined;
    out.push({ what: 'Drag time', got: drag?.steps ? `${drag.drawn}/${drag.steps} steps drawn · catch-up ${s(drag.catchUpMs)}` : '—', target: 'every step', ok: drag?.steps ? drag.drawn === drag.steps : null });
    const play = by('Play')?.data as { steps?: number; drawn?: number; medianDelayMs?: number | null } | undefined;
    out.push({ what: 'Play', got: play?.steps ? `${play.drawn}/${play.steps} steps · ${s(play.medianDelayMs)} each` : '—', target: 'every step', ok: play?.steps ? play.drawn === play.steps : null });
    out.push(...switchRows(by('Switch layers'), 'Layer: '));
    const taps = (by('Panels')?.data.taps ?? []) as { openMs: number | null; closeMs: number | null }[];
    const t = taps.flatMap((x) => [x.openMs, x.closeMs]).filter((x): x is number => typeof x === 'number');
    out.push({ what: 'Taps (slowest)', got: t.length ? `${Math.max(...t)} ms` : '—', target: '0.1–0.2 s', ok: t.length ? Math.max(...t) <= 200 : null });
  }
  if (by('To Manning Park')) {
    out.push(...rangeRows(by('Manning: mountain to range'), 'Manning'));
    out.push(frameRow(by('Manning: pan'), 'Manning: pan'));
  }
  // The world.
  if (by('Zoom out to the globe')) {
    const weather = (n: string) => { const w = by(n)?.data.weatherMs as number | null | undefined; return { what: '· weather after arriving', got: w === undefined ? '—' : w === null ? 'none in 20 s' : s(w), target: '', ok: null } as Row; };
    out.push(frameRow(by('Zoom out to the globe'), 'Out to the globe'), weather('Zoom out to the globe'));
    out.push(frameRow(by('Turn the globe'), 'Turn the globe'));
    out.push(...switchRows(by('Layers on the globe'), 'Globe: '));
    out.push(frameRow(by('Fly to the Alps'), 'Fly to the Alps'), weather('Fly to the Alps'));
    out.push(frameRow(by('Pan in the Alps'), 'Pan in the Alps'));
    out.push(...switchRows(by('Layer in the Alps'), 'Alps: '));
    out.push(frameRow(by('The 180° line'), 'Fly to the 180° line'), weather('The 180° line'));
    out.push(frameRow(by('The 180° line'), 'Pan across it', by('The 180° line')?.data.pan as FrameStats | undefined));
    out.push(frameRow(by('Back to BC'), 'Fly back to BC'), weather('Back to BC'));
  }
  const idle = by('Idle')?.data as { mapDraws?: number; downloads?: number; frameRequests?: number } | undefined;
  if (idle) out.push({ what: 'Idle', got: `${idle.mapDraws} draws · ${idle.frameRequests} frames · ${idle.downloads} downloads`, target: 'nothing', ok: idle.mapDraws === 0 && idle.downloads === 0 && idle.frameRequests === 0 });
  out.push({ what: 'Memory', got: r.memoryMB === null ? 'not reported by this browser' : `${r.memoryMB} MB`, target: 'no reload', ok: null });
  return out;
}

/** A stopwatch step's name as the card shows it: the frame's parts under "Drawing". */
export function plainName(n: string): string {
  if (n === 'Frame: whole frame') return 'Drawing the map (all of each frame)';
  if (n === 'Frame: MapLibre drawing') return '· the map library drawing';
  if (n.startsWith('Frame: ')) return `· ${n.slice(7)}`;
  return n;
}

/** For each part, its three costliest steps and its longest freeze with what ran in it. */
function timeHtml(r: TourResult): string {
  const parts = r.steps.filter((x) => x.timings?.length || x.frames?.freezes?.length);
  if (!parts.length) return '';
  const body = parts.map((st) => {
    const busy = (st.timings ?? []).filter((x) => x.kind === 'busy' && x.totalMs >= 1).slice(0, 4);
    const waits = (st.timings ?? []).filter((x) => x.kind === 'wait' && x.name.startsWith('Point service: held')).slice(0, 1);
    const fz = st.frames?.freezes?.[0];
    const lines = busy.map((x) => `<tr><td>${esc(plainName(x.name))}</td><td>${ms1(x.totalMs)} ms · ×${x.count} · worst ${ms1(x.maxMs)}</td></tr>`);
    for (const w of waits) lines.push(`<tr><td>Held back for the free limit</td><td>${s(w.totalMs)} in all</td></tr>`);
    if (fz) lines.push(`<tr><td>Longest freeze ${fz.ms} ms</td><td>${fz.during.length ? fz.during.slice(0, 3).map((d) => `${esc(plainName(d.name).replace(/^· /, ''))} ${d.ms}`).join(', ') : 'nothing timed'}${fz.timedMs < fz.ms * 0.5 ? ` · untimed ${fz.ms - fz.timedMs} ms` : ''}</td></tr>`);
    if (st.pointService) lines.push(`<tr><td>Point service</td><td>${st.pointService.requests} requests, ${st.pointService.calls} calls of the free limit</td></tr>`);
    for (const said of st.said ?? []) lines.push(`<tr><td>The app said</td><td>${esc(said)}</td></tr>`);
    return `<tr class="perf-part"><td colspan="2">${esc(st.name)}${st.interruptedSeconds ? ' · interrupted' : ''}</td></tr>${lines.join('')}`;
  }).join('');
  return `<div class="perf-head">Where the time went</div>
    <div class="perf-sub">The app's own steps in each part: time on the main processor (nothing can be drawn meanwhile), how many times, the worst once. Lines under "Drawing" are inside it.</div>
    <table class="perf-table perf-small"><tbody>${body}</tbody></table>`;
}

const delta = (a: number | null | undefined, b: number | null | undefined) => (typeof a === 'number' && typeof b === 'number' ? `${b - a >= 0 ? '+' : ''}${(b - a).toFixed(1)}` : '—');

/** The feature check: per view, each change's cost. */
function featureHtml(r: TourResult): string {
  const list = r.features ?? [];
  if (!list.length) return '';
  const base = (view: string, glowOff: boolean) => r.steps.find((x) => x.name === `Features: ${view}${glowOff ? ', glow off' : ''}`)?.data.base as { pan?: FrameStats; frameGapMs?: number; frameCpuMs?: number | null } | undefined;
  const views = [...new Set(list.map((x) => x.view))];
  const block = (view: string, glowOff: boolean) => {
    const rows = list.filter((x) => x.view === view && !!x.glowOff === glowOff);
    if (!rows.length) return '';
    const b = base(view, glowOff);
    const head = glowOff
      ? `<tr class="perf-part"><td colspan="4">${esc(view)}, with the glow off · one frame ${b?.frameGapMs ?? '—'} ms</td></tr><tr class="perf-cols"><td>Feature</td><td>Frame, processor</td><td>Frame, screen</td><td></td></tr>`
      : `<tr class="perf-part"><td colspan="4">${esc(view)} · one frame ${b?.frameGapMs ?? '—'} ms (processor ${b?.frameCpuMs ?? '—'}) · pan ${b?.pan?.fps ?? '—'} fps</td></tr><tr class="perf-cols"><td>Feature</td><td>Frame, processor</td><td>Pan</td><td>Switch</td></tr>`;
    const body = rows.map((x) => {
      const what = `${esc(x.feature)} <span class="perf-dim">${x.change === 'off' ? 'off' : 'on'}</span>${x.interruptedSeconds ? ' · interrupted' : ''}`;
      if (x.error) return `<tr><td>${what}</td><td colspan="3">failed: ${esc(x.error)}</td></tr>`;
      const cpu = `${delta(x.frameCpuMs?.[0], x.frameCpuMs?.[1])} ms`;
      if (glowOff) {
        const g = x.frameGapMs;
        // Both frames at one screen refresh: whatever it costs is hidden by the refresh.
        const floor = g && Math.max(g[0], g[1]) <= 18 && Math.abs(g[1] - g[0]) < 1;
        return `<tr><td>${what}</td><td>${cpu}</td><td>${g ? `${delta(g[0], g[1])} ms` : '—'}${floor ? ' · below what the screen shows' : ''}</td><td></td></tr>`;
      }
      const pan = x.pan ? `${x.pan.fps} fps · worst ${x.pan.worstMs}` : '—';
      const sw = x.switchMs === null ? 'not in 15 s' : s(x.switchMs);
      return `<tr><td>${what}</td><td>${cpu} <span class="perf-dim">(screen ${delta(x.frameGapMs?.[0], x.frameGapMs?.[1])})</span></td><td>${pan}</td><td>${sw}</td></tr>`;
    }).join('');
    return head + body;
  };
  return `<div class="perf-head">What each feature costs</div>
    <div class="perf-sub">Each feature switched off ("off"), or each extra switched on ("on"), and back. Frame: what the change adds to one still frame, in ms (+ costs, − saves). Pan: two seconds with the change. Switch: until the map settled.</div>
    <table class="perf-table perf-small"><tbody>${views.map((v) => block(v, false) + block(v, true)).join('')}</tbody></table>`;
}

/** Every number as short text, for pasting into the chat. */
export function asText(r: TourResult): string {
  return JSON.stringify(r);
}

/** The results as a file through the share sheet (Save to Files, AirDrop, Messages...), or a download where there is none. */
async function saveFile(r: TourResult): Promise<string> {
  const stamp = r.started.slice(0, 16).replace(/[:T]/g, '-');
  const file = new File([JSON.stringify(r, null, 1)], `tempest-speed-${stamp}.json`, { type: 'application/json' });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Tempest speed test' }); return 'Saved'; } catch (err) { if ((err as Error).name === 'AbortError') return 'Save file'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return 'Downloaded';
}

export function showCard(r: TourResult): void {
  const card = document.createElement('div');
  card.className = 'perf-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Speed test results');
  const ua = r.userAgent.match(/(iPhone|iPad|Android[^;)]*|Pixel[^;)]*)/)?.[1] ?? 'this device';
  const browser = /CriOS|Chrome/.test(r.userAgent) ? 'Chrome' : /Safari/.test(r.userAgent) ? 'Safari' : 'browser';
  const cut = r.steps.filter((x) => x.interruptedSeconds);
  const warn = [
    r.reloadedAfter ? (r.done
      ? 'The phone reloaded the page after the test finished (most likely it ran out of memory). These are the results it kept.'
      : `The phone reloaded the page during the test, after "${r.reloadedAfter}" (most likely it ran out of memory). These are the results it kept up to there; that is a finding in itself.`) : '',
    cut.length ? `Interrupted (the screen was off or another app was up): ${cut.map((x) => x.name).join(', ')}. Don't trust those parts.` : '',
    !r.screenOn.held ? 'The phone would not keep the screen on by itself for this run.' : r.screenOn.dropped ? `The phone let go of keeping the screen on ${r.screenOn.dropped} time(s); the test asked again.` : '',
    r.frameTiming && !r.frameTiming.whole ? 'The map\'s frames could not be timed in this version.' : '',
  ].filter(Boolean).map((x) => `<div class="perf-warn">${esc(x)}</div>`).join('');
  const head = `<div class="perf-title">Speed test</div>
    <div class="perf-sub">${esc(new Date(r.started).toLocaleString())} · ${esc(ua)} · ${browser}${r.standalone ? ' · installed app' : ''} · ${esc(r.screen)} · clock step ${r.clockStepMs} ms</div>
    <div class="perf-sub">${esc(r.address)} · Layer ${esc(String(r.setup.layer))} · 3D ${r.setup.terrain3d ? 'on' : 'off'}${r.steps.find((x) => x.name === 'Tilt 3D')?.data.switchedOnForTest ? ' (on for the 3D step)' : ''}</div>${warn}`;
  const table = rows(r).map((x) => `<tr><td>${esc(x.what)}</td><td>${esc(x.got)}</td><td class="perf-mark">${x.ok === null ? '' : x.ok ? 'pass' : 'miss'}</td></tr>`).join('');
  card.innerHTML = `${head}
    <div class="perf-buttons"><button class="perf-save">Save file</button><button class="perf-copy">Copy numbers</button></div>
    <table class="perf-table"><tbody>${table}</tbody></table>
    ${featureHtml(r)}
    ${timeHtml(r)}
    <div class="perf-buttons"><button class="perf-again">Run again</button><button class="perf-close">Close</button></div>`;
  card.querySelector('.perf-save')!.addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    b.textContent = await saveFile(r).catch(() => 'Save failed');
  });
  card.querySelector('.perf-copy')!.addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    try { await navigator.clipboard.writeText(asText(r)); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed'; }
  });
  // The kept copy (run.ts, keptResult) goes when the card is closed or the test run again.
  card.querySelector('.perf-again')!.addEventListener('click', () => { dropKept(); location.reload(); });
  card.querySelector('.perf-close')!.addEventListener('click', () => { dropKept(); card.remove(); });
  document.body.append(card);
}

