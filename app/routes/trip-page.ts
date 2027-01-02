// A trip's page (Routes, the always-3D mockup's trip section): what it is, the
// days side by side, your day on the mountain, what to check first, the stops,
// and the route itself. The day's parts follow the dot without the page being
// drawn again, so a finger never loses what it holds.
import { el } from '../shell/dom';
import { icons, type IconName } from '../shell/icons';
import { inkOn } from '../../core/color/ink';
import { compass } from '../../core/wind/wind';
import { precipColour } from '../../core/precip/colours';
import { cloudColour } from './cloud-colour';
import { lightColour, LIGHT_NAME } from './light-colour';
import { groundText } from '../../core/routes/ground';
import { grades, PACE_LABEL, POINT_KINDS, POINT_LABEL, type Pace } from '../../core/routes/route';
import { degreesOf, sampleAt, weatherThere, type AtPoint } from '../../core/routes/day';
import { FLAGS, notesOf } from '../../core/routes/hike-files';
import { hoursOfStep } from '../../core/time/window';
import type { LightAlong } from '../../core/routes/light';
import { fallAt, fallStepAt } from '../../core/routes/weather';
import { MAX_NAME, MAX_NOTE } from '../../core/routes/saved';
import { formatClock, formatCm, formatDegrees, formatDistance, formatDuration, formatElevation, formatElevationNumber, formatMm, formatSpeed, formatUvIndex, unitLabel } from '../../core/units/format';
import { chartLegend, dayChart, smallMountain, tempColour, windColour, type DayLook } from './day-chart';
import { statRow } from './draw-view';
import { button, chip, choice, field, holds, iconButton, methodButton, section, SHAPE_LABEL } from './parts';
import type { DayView, MineView, PageCalls, TripView } from './views';

const HOUR = 3_600_000;
/** What the mountain is coloured by, as last picked; kept while the app is open. */
let wanted: DayLook = 'temperature';
/** How far the day cards are slid, by trip, so a redraw does not slide them back. */
let slid = { trip: '', left: 0 };

const LOOKS: [DayLook, string, IconName][] = [
  ['temperature', 'Temperature', 'layer-temperature'], ['wind', 'Wind', 'layer-wind'], ['precipitation', 'Rain and snow', 'layer-precipitation'],
  ['sun', 'Sun', 'layer-sun'],
  ['avalanche', 'Avalanche danger', 'layer-avalanche'], ['slope', 'Slope', 'mapPeaks'],
];

/** A label over a coloured mark and its value. */
function dayRow(label: string, value: string, colour: string | null): HTMLElement {
  const r = el('span', 'day-row');
  const v = el('span', 'day-value');
  const mark = el('i', 'swatch');
  if (colour) mark.style.background = colour;
  v.append(mark, el('span', '', value));
  r.append(el('span', 'day-label', label), v);
  return r;
}

const cm = (x: number) => formatCm(x >= 0.5 ? x : 0);
const snowColour = (x: number) => (x >= 0.5 ? precipColour('snow', Math.max(0.3, x / 6)) : null);

function dayCard(v: TripView, d: DayView, calls: PageCalls): HTMLElement {
  const b = button('day-card', '', () => calls.day(d.id));
  b.setAttribute('aria-pressed', String(d.id === v.day));
  b.append(el('span', 'day-name', d.name));
  const w = d.day;
  if (!w) { b.append(el('span', 'day-none', v.weather ? 'No forecast yet' : '…')); return b; }
  // Rain where it rains on the walk, new snow otherwise; on a warm dry day, the rain it does not have.
  const wet = w.rainMm >= 0.5 || (w.at.temp > 5 && !(w.newSnowCm >= 0.5));
  b.append(
    smallMountain(v, d.start),
    dayRow('Feels like', formatDegrees(w.at.feels, false), tempColour(w.at.feels)),
    dayRow('Wind', formatSpeed(w.at.wind), windColour(w.at.wind)),
    wet ? dayRow('Rain', formatMm(w.rainMm >= 0.5 ? w.rainMm : 0), w.rainMm >= 0.5 ? precipColour('rain', Math.max(0.3, w.rainMm / 6)) : null)
      : dayRow('New snow', cm(w.newSnowCm), snowColour(w.newSnowCm)),
    ...(w.at.inCloud === null ? [] : [dayRow('High up', w.at.inCloud ? 'In cloud' : 'Clear', cloudColour(w.at.inCloud))]),
    ...(v.rated ? [dayRow('Avalanche', d.danger?.words ?? 'Not rated yet', d.danger?.colour ?? null)] : []),
  );
  return b;
}

function cell(label: string, value: string, unit: string, colour: string | null): HTMLElement {
  const c = el('div', 'stat');
  if (colour) c.style.borderLeftColor = colour;
  const n = el('span', 'stat-value', value);
  if (unit) n.append(el('span', 'stat-unit', ` ${unit}`));
  c.append(el('span', 'stat-label', label), n);
  return c;
}

/** What it is like at a sample, as the cells under the chart. */
function cellsFor(v: TripView, look: DayLook, i: number, t: Date, at: AtPoint | null, steep: readonly number[], light: LightAlong | null): HTMLElement[] {
  const slope = cell('Trail slope', `${Math.round(degreesOf(steep[i]!))}°`, '', null);
  if (look === 'sun') {
    const now = light?.(i, t), uv = v.uv(t, v.route.samples[i]!.e);
    const out = [
      ...(at ? [cell('Feels like', formatDegrees(at.feels, false), '', tempColour(at.feels))] : []),
      ...(now ? [cell('Sun or shade', LIGHT_NAME[now], '', lightColour(now))] : []),
      ...(uv === null ? [] : [cell('UV index', formatUvIndex(uv), '', null)]),
    ];
    return out.length < 3 ? [...out, slope] : out;
  }
  if (!at) return [slope];
  const s = v.weather!.series, k = fallStepAt(s, new Date(v.start.getTime() + v.route.hours[i]! * HOUR)), f = fallAt(s, k, v.route.samples[i]!.e, v.weather!.ratio);
  const falling = Number.isFinite(f.mm) && f.mm / hoursOfStep(s, k) >= 0.1;
  const out = [
    cell('Feels like', formatDegrees(at.feels, false), '', tempColour(at.feels)),
    cell(`Wind, ${compass(at.dir)}`, formatSpeed(at.wind, false), unitLabel('speed'), windColour(at.wind)),
  ];
  if (look === 'precipitation') out.push(falling ? cell(f.share > 0.5 ? 'Snowing' : 'Raining', f.share > 0.5 ? formatCm(f.snowCm) : formatMm(f.rainMm), '', precipColour(f.type, f.mm / hoursOfStep(s, k))) : cell('Rain', formatMm(0), '', null));
  else if (at.inCloud !== null) out.push(at.inCloud ? cell('Cloud', 'In it', '', cloudColour(true)) : cell('Cloud base', at.cloudBase === null ? 'None' : formatElevationNumber(at.cloudBase), at.cloudBase === null ? '' : unitLabel('elevation'), cloudColour(false)));
  out.push(slope);
  return out;
}

function mineParts(m: MineView, calls: PageCalls, named: (n: string) => void): HTMLElement {
  const card = el('div', 'card');
  if (m.state !== 'none') {
    const name = field('Name', 'text', m.name, (v) => { if (v.trim()) { named(v.trim()); calls.field('name', v); } else name.input.value = m.name; });
    name.input.maxLength = MAX_NAME;
    card.append(name.row);
    if (m.state === 'done') {
      const day = field('Done on', 'date', m.done, (v) => { if (v) calls.field('done', v); });
      day.input.max = m.today;
      card.append(day.row);
    }
    const note = field('Note', 'text', m.note, (v) => calls.field('note', v));
    note.input.maxLength = MAX_NOTE;
    card.append(note.row);
  }
  const acts = el('div', 'route-actions');
  if (m.state !== 'none') acts.append(button('route-action', 'Remove', () => calls.remove()));
  if (m.state === 'done') acts.append(button('route-action', 'Do it again', () => calls.again()));
  else acts.append(button('route-action', 'Mark as done', () => calls.markDone(m.past ? m.planned : undefined)));
  card.append(acts);
  if (m.problem) card.append(el('p', 'route-note route-problem', m.problem));
  return section(m.state === 'done' ? 'Completed' : m.state === 'saved' ? 'Saved trip' : 'Already walked it?', '', card);
}

/** Draws the page; what comes back fills in the numbers under its chart again. */
export function drawTrip(box: HTMLElement, more: HTMLElement, v: TripView, calls: PageCalls): () => void {
  const { route: r, mine } = v;
  const total = r.hours.at(-1)!;
  const walk = { samples: r.samples, hours: r.hours, start: v.start };
  const chosen = v.days.find((d) => d.id === v.day);

  // The name, what it is, its four numbers.
  const head = el('div', 'route-head');
  const titles = el('div', 'route-titles');
  const name = el('h1', 'route-name', r.name);
  titles.append(name, el('div', 'route-meta', [r.activity === 'ski' ? 'Ski tour' : 'Hike', SHAPE_LABEL[r.shape].toLowerCase(), ...(r.facts && !r.edited && r.facts.shape === r.shape ? [r.facts.level] : []), ...(r.edited ? ['edited'] : []), ...(mine.state === 'done' ? ['completed'] : [])].join(', ')));
  if (r.via) titles.append(el('div', 'route-via', r.via));
  const kept = mine.state === 'saved' && !mine.changed;
  const mark = iconButton('route-close route-mark', 'bookmark', mine.state === 'none' ? 'Save the route' : mine.changed ? 'Save the changes' : 'Saved. Remove it from your trips', () => (kept ? calls.remove() : calls.save()));
  mark.setAttribute('aria-pressed', String(kept));
  head.append(titles, ...(mine.state === 'done' ? [] : [mark]));
  const stats = statRow([
    [r.shape === 'out-and-back' ? 'There and back' : 'Distance', formatDistance(r.totals.m / 1000)], ['Up', formatElevation(r.totals.up)],
    ...(r.shape === 'one-way' ? [['Down', formatElevation(r.totals.down)] as const] : []),
    ['Time', formatDuration(total)], ...(r.shape === 'one-way' ? [] : [['High point', formatElevation(r.totals.hi)] as const]),
  ]);
  box.replaceChildren(head, stats);

  // The days, side by side.
  const days = el('div', 'day-cards');
  days.setAttribute('role', 'group');
  days.setAttribute('aria-label', 'Days');
  if (v.days.length) days.append(...v.days.map((d) => dayCard(v, d, calls)));
  const trip = `${r.name}|${Math.round(r.totals.m)}`;
  days.addEventListener('scroll', () => { slid = { trip, left: days.scrollLeft }; }, { passive: true });

  // Your day.
  const looks = LOOKS.filter(([id]) => (id === 'avalanche' ? chosen?.danger : id === 'slope' || id === 'sun' || v.weather));
  let look = looks.some(([id]) => id === wanted) ? wanted : v.weather ? 'temperature' : 'slope';
  // What colours the mountain, in the phone's own menu (Kaden, Dec 24 2026: "a drop down menu instead of a swipe to the side").
  const menu = el('label', 'look-menu');
  const picked = el('span', 'look-menu-now');
  const list = el('select');
  list.setAttribute('aria-label', 'Colour the mountain by');
  for (const [id, words] of looks) list.append(Object.assign(el('option', '', words), { value: id }));
  list.addEventListener('change', () => { look = wanted = list.value as DayLook; colour(); follow(); readLight(); });
  const down = el('span', 'look-menu-down');
  down.innerHTML = icons.chevron;
  menu.append(picked, down, list);
  const legend = el('div', 'legend day-legend');
  const cells = el('div', 'stats day-cells');
  const aside = el('span', 'trip-part-aside route-readout');
  const steep = grades(r.samples, 100);
  let dot = v.dot;
  /** Where the sun reaches; undefined while it is worked out, null when it could not be. */
  let shade: LightAlong | null | undefined;
  const readLight = () => { if (look === 'sun' && !shade) void calls.light().then((l) => { shade = l; if (look === 'sun') { colour(); follow(); } }); };
  const stops = el('div', 'row-card stops');
  const near = () => { const i = sampleAt(walk, new Date(v.start.getTime() + dot * HOUR)); return { i, stop: r.keys.reduce((b, k, n) => (Math.abs(r.hours[k.i]! - dot) < Math.abs(r.hours[r.keys[b]!.i]! - dot) ? n : b), 0) }; };
  const follow = () => {
    const { i, stop } = near(), s = r.samples[i]!, t = new Date(v.start.getTime() + dot * HOUR);
    chart.draw(look, dot, shade ?? null);
    aside.textContent = `${formatDistance(s.d / 1000)}, ${formatElevation(s.e)}`;
    cells.replaceChildren(...cellsFor(v, look, i, t, v.weather ? weatherThere(v.weather.series, s.e, t, v.weather.ground) : null, steep, shade ?? null));
    cells.style.gridTemplateColumns = `repeat(${cells.childElementCount}, auto)`;
    [...stops.children].forEach((c, n) => c.setAttribute('aria-current', String(n === stop && Math.abs(r.hours[r.keys[n]!.i]! - dot) < 0.2)));
  };
  const chart = dayChart(v, (h, done) => { dot = h; follow(); calls.dot(h, done); });
  const colour = () => {
    const [, words, icon] = looks.find(([id]) => id === look)!;
    picked.innerHTML = icons[icon];
    picked.append(el('span', '', words));
    list.value = look;
    legend.replaceChildren(...(look === 'sun' && !shade ? [] : chartLegend(v, look)).map(([c, words]) => {
      const k = el('span', 'legend-item');
      const sw = el('i', 'swatch');
      sw.style.background = c;
      k.append(sw, words);
      return k;
    }), ...(look !== 'sun' ? [] : [el('span', 'legend-item', shade ? 'If the sky is clear' : shade === null ? 'Where the sun reaches could not be read. Try again with a connection.' : 'Working out where the sun reaches…')]));
  };
  colour();
  const chartCard = el('div', 'card day-card-chart');
  chartCard.append(chart.box, legend, cells);

  // When to leave.
  const leave = el('div', 'card leave');
  const out = el('div', 'leave-half'), back = el('div', 'leave-half');
  out.append(el('span', 'leave-label', 'Leave'), el('span', 'leave-time route-start-time', formatClock(v.start)));
  const light = v.checks.find((c) => c.id === 'light');
  back.append(el('span', 'leave-label', `Back at ${formatClock(new Date(v.start.getTime() + total * HOUR))}`), ...(light ? [Object.assign(el('span', 'leave-light', light.title.replace(/^Back /, '').replace(/^./, (c) => c.toUpperCase())), { }) ] : []));
  if (light) back.lastElementChild!.setAttribute('data-mark', light.mark);
  const earlier = holds(iconButton('step-button', 'minus', 'Start earlier', () => undefined), () => calls.earlier());
  const later = holds(iconButton('step-button', 'plus', 'Start later', () => undefined), () => calls.later());
  earlier.disabled = !v.canEarlier;
  later.disabled = !v.canLater;
  leave.append(out, back, earlier, later);
  const pace = choice('route-paces', 'Pace', (Object.keys(PACE_LABEL) as Pace[]).map((p) => [p, PACE_LABEL[p]] as const), v.pace, (p) => calls.pace(p));

  // Check first.
  const checks = el('div', 'check-tiles');
  for (const c of v.checks) {
    const t = el('div', 'check-tile');
    const m = el('span', 'check-mark');
    m.dataset.mark = c.mark;
    if (c.colour) { m.style.background = c.colour; m.style.color = `var(--on-${inkOn(c.colour) === 'dark' ? 'data' : 'fill'})`; }
    m.innerHTML = c.mark === 'fine' ? icons.check : c.mark === 'issued' ? icons['layer-avalanche'] : icons.look;
    const words = el('span', 'check-words');
    words.append(el('span', 'check-words-title', c.title), el('span', 'check-words-note', c.note));
    t.append(m, words);
    checks.append(t);
  }

  // The stops.
  r.keys.forEach((k) => {
    const s = r.samples[k.i]!, t = new Date(v.start.getTime() + r.hours[k.i]! * HOUR);
    const w = v.weather ? weatherThere(v.weather.series, s.e, t, v.weather.ground) : null;
    const b = button('stop', '', () => { dot = r.hours[k.i]!; follow(); calls.dot(dot, true); });
    const clock = formatClock(t).split(' ');
    const time = el('span', 'stop-time', clock[0]);
    time.append(el('small', '', clock.slice(1).join(' ')));
    const what = el('span', 'stop-what');
    what.append(el('span', 'stop-name', k.name), el('span', 'stop-height', formatElevation(s.e)));
    b.append(time, what);
    if (w) b.append(chip({ text: formatDegrees(w.feels, false), colour: tempColour(w.feels), label: 'Feels like' }), chip({ text: formatSpeed(w.wind, false), colour: windColour(w.wind), label: 'Wind' }));
    stops.append(b);
  });

  const go = el('div', 'route-actions trip-go');
  const dayName = v.day ? new Date(`${v.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) : '';
  const saveWords = mine.state === 'done' ? (mine.changed ? 'Save changes' : '') : !v.day ? (kept ? 'Saved' : 'Save') : mine.state === 'none' || !mine.planned ? `Save for ${dayName}` : mine.planned === v.day && !mine.changed ? `Saved for ${dayName}` : `Move to ${dayName}`;
  if (saveWords) {
    const words = mine.changed && mine.planned === v.day ? 'Save changes' : saveWords;
    const b = button('route-action', words, () => calls.save());
    b.disabled = /^Saved/.test(words);
    go.append(b);
  }
  go.append(button('route-action route-action-accent', 'See it on the map', () => calls.seeOnMap()));

  // To the watch (Kaden, Dec 25 2026: "There should be a button to export it to my garmin").
  const watch = el('div', 'card');
  const send = button('route-action', 'Send to Garmin', () => calls.garmin());
  const sent = el('p', 'route-note', v.garmin || 'Downloads the route as a file. Open it in Files, tap share and pick Connect. Save the course there, then choose Send to Device.');
  sent.setAttribute('role', 'status');
  const sends = el('div', 'route-actions');
  sends.append(send);
  watch.append(sends, sent);

  // The route itself: its shape, which way round, its points, where its heights come from.
  const routeCard = el('div', 'card');
  if (v.shapes.length) routeCard.append(choice('route-shapes', 'Trip', v.shapes.map((s) => [s, SHAPE_LABEL[s]] as const), r.shape, (s) => calls.shape(s)));
  if (v.shapeNote) routeCard.append(el('p', 'route-note', v.shapeNote));
  const change = el('div', 'route-actions');
  const turn = button('route-action', '', () => calls.reverse(), 'Reverse direction');
  turn.innerHTML = `${icons.reverse}<span>Reverse</span>`;
  const edit = button('route-action', '', () => calls.edit(), 'Edit the route');
  edit.innerHTML = `${icons.pencil}<span>Edit</span>`;
  change.append(turn, edit);
  const toggles = el('div', 'route-points');
  toggles.setAttribute('role', 'group');
  toggles.setAttribute('aria-label', 'Points on the route');
  for (const k of POINT_KINDS) {
    const b = button('route-chip', POINT_LABEL[k], () => calls.point(k));
    b.setAttribute('aria-pressed', String(v.points.has(k)));
    toggles.append(b);
  }
  const heights = r.refining ? 'Reading the finest heights for this route…' : r.ground ? groundText(r.ground) : 'From the map’s own terrain. The finest heights need a connection.';
  routeCard.append(change, el('h3', 'group-title', 'Stops to show'), toggles, el('h3', 'group-title', 'Heights'), el('p', 'route-note route-ground', heights));

  // What the list knows of it: where it is, how hard, what to know first, and the park's own page.
  const about = el('div', 'card hike-about'), f = r.edited ? null : r.facts;
  const line = (title: string, words: string) => { if (words) about.append(el('h3', 'group-title', title), el('p', 'route-note', words)); };
  if (v.permit) {
    line('Permit', `${v.permit.says} Rules change, so check before you go.`);
    const a = el('a', 'link-button hike-permit', `See ${v.permit.who}`);
    a.href = v.permit.url; a.target = '_blank'; a.rel = 'noopener';
    about.append(a);
  }
  if (f) {
    line('Where', [f.park, f.province].filter(Boolean).join(', '));
    line('Starts at', f.start);
    const level = f.level[0]!.toUpperCase() + f.level.slice(1);
    line('Level', f.rated && f.publisher ? `${level}, as ${f.publisher} rates it` : `${level}, worked out from its length, climb and trail`);
    line('Good to know', notesOf(v.permit ? f.flags & ~FLAGS.permit : f.flags).join('. '));
    line('Also known as', f.also.join(', '));
    line('Trail from', f.publisher ? `${f.publisher} and OpenStreetMap` : 'OpenStreetMap');
    if (f.url) { const a = el('a', 'link-button', `See it at ${f.publisher || 'its park'}`); a.href = f.url; a.target = '_blank'; a.rel = 'noopener'; about.append(a); }
  }

  const day = section('Your day', '', menu, chartCard, leave, pace);
  day.querySelector('.trip-part-head')!.append(aside);
  more.replaceChildren(
    ...(v.waiting ? [el('p', 'route-hint trip-waiting', v.waiting)] : []),
    ...(v.days.length ? [days] : []),
    day,
    ...(v.checks.length ? [section('Check first', '', checks)] : []),
    ...(f || v.permit ? [section('About this hike', '', about)] : []),
    section('Stops', v.weather ? `Feels like, wind ${unitLabel('speed')}` : '', stops),
    go,
    watch,
    section('The route', '', routeCard),
    mineParts(mine, calls, (n) => { name.textContent = n; }),
    methodButton(calls),
  );
  follow();
  readLight();
  if (slid.trip === trip) days.scrollLeft = slid.left;
  else { const on = days.querySelector<HTMLElement>('[aria-pressed="true"]'); if (on) days.scrollLeft = on.offsetLeft - days.offsetLeft - 12; }
  return follow;
}
