// App settings (opened from the Layers window). v8 has no screen for it, so it
// is built from the existing panel parts: segmented controls for units and
// theme, and the credits, generated from the sources' metadata
// (app/sources/credits.ts).
import { icons } from '../shell/icons';
import type { UnitSystem } from '../../core/units/format';
import type { ThemeChoice } from '../theme/theme';
import type { Credit } from '../sources/credits';
import { areaNote } from '../offline/offline-panel';
import type { SavedArea } from '../../core/offline/saved-area';
import { swipeRow } from './swipe-row';
import { testingPart } from '../feedback/settings';

export interface SettingsState { units: UnitSystem; theme: ThemeChoice; utc: boolean }

export interface SettingsHandlers {
  setUnits(u: UnitSystem): void;
  setTheme(t: ThemeChoice): void;
  setUtc(on: boolean): void;
  /** The saved data: the button, and the list below it. */
  saved: {
    areas: SavedArea[];
    /** False when there is no connection or no forecast to save from. */
    canSave: boolean;
    save(): void;
    remove(area: SavedArea): Promise<void>;
  };
  /** The performance recording: what is on the phone, and its buttons. */
  recording: { kept: { on: boolean } | null; start(): void; stop(): void; show(): void };
  /** The automatic check (app/perf/check.ts). */
  check(): void;
}

function group(title: string): HTMLElement {
  const g = document.createElement('div');
  g.className = 'group';
  const t = document.createElement('span');
  t.className = 'group-title';
  t.textContent = title;
  g.append(t);
  return g;
}

function note(text: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.className = 'panel-note';
  p.textContent = text;
  return p;
}

function segmented<T extends string>(name: string, options: { value: T; label: string; icon?: string }[], current: T, onPick: (v: T) => void): HTMLElement {
  const seg = document.createElement('div');
  seg.className = 'segmented';
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', name);
  for (const o of options) {
    const b = document.createElement('button');
    if (o.icon) b.innerHTML = `<span class="seg-icon" aria-hidden="true">${o.icon}</span>`;
    b.append(document.createTextNode(o.label));
    b.dataset.value = o.value;
    b.setAttribute('aria-pressed', String(o.value === current));
    b.addEventListener('click', () => {
      seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onPick(o.value);
    });
    seg.append(b);
  }
  return seg;
}

const UNIT_NOTE: Record<UnitSystem, string> = {
  metric: '°C, mm and cm, km/h, metres and kilometres.',
  imperial: '°F, inches, mph, feet and miles. Map colours and thresholds stay the same.',
};

/** One credit: the source's name (a link), what the app uses it for, its licence and attribution. */
function creditRow(c: Credit): HTMLElement {
  const a = document.createElement('a');
  a.className = 'link-row';
  a.href = c.link;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.dataset.credit = c.id;
  const name = document.createElement('span');
  name.textContent = c.name;
  const what = document.createElement('span');
  what.className = 'link-row-note';
  what.textContent = c.provides;
  const lic = document.createElement('span');
  lic.className = 'link-row-note';
  lic.textContent = `${c.licence} · ${c.attribution}`;
  a.append(name, what, lic);
  if (c.terms) {
    const terms = document.createElement('span');
    terms.className = 'link-row-note';
    terms.textContent = c.terms;
    a.append(terms);
  }
  return a;
}

export function settingsBody(state: SettingsState, list: Credit[], h: SettingsHandlers): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'panel-groups';

  const units = group('Units');
  const unitNote = note(UNIT_NOTE[state.units]);
  units.append(segmented<UnitSystem>('Units', [{ value: 'metric', label: 'Metric', icon: icons.degC }, { value: 'imperial', label: 'Imperial', icon: icons.degF }], state.units, (u) => {
    unitNote.textContent = UNIT_NOTE[u];
    h.setUnits(u);
  }), unitNote);

  const TIME_NOTE = { place: 'The local time of the pin\'s place. Safety bulletins keep the times they were issued with.', utc: 'Every time is shown in UTC. Safety bulletins keep the times they were issued with.' };
  const time = group('Time');
  const timeNote = note(state.utc ? TIME_NOTE.utc : TIME_NOTE.place);
  time.append(segmented<'place' | 'utc'>('Time zone', [{ value: 'place', label: 'Place\'s time' }, { value: 'utc', label: 'UTC' }], state.utc ? 'utc' : 'place', (v) => {
    timeNote.textContent = TIME_NOTE[v];
    h.setUtc(v === 'utc');
  }), timeNote);

  const theme = group('Look');
  theme.append(segmented<ThemeChoice>('Theme', [{ value: 'system', label: 'Like the phone' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }], state.theme, h.setTheme));

  // Saved data: one button to save, and what is saved below it; swipe a row left to delete.
  const saved = group('Saved data');
  const save = document.createElement('button');
  save.className = 'wide-button';
  save.id = 'save-data';
  save.innerHTML = `<span class="btn-icon" aria-hidden="true">${icons.download}</span>`;
  save.append(document.createTextNode('Save data'));
  save.disabled = !h.saved.canSave;
  save.addEventListener('click', () => h.saved.save());
  saved.append(save);
  if (!h.saved.canSave) saved.append(note('Needs a connection.'));
  const listEl = document.createElement('div');
  listEl.className = 'saved-list row-card';
  const empty = note('Nothing saved yet.');
  const sync = () => { empty.hidden = listEl.children.length > 0; listEl.hidden = !empty.hidden; };
  const now = new Date();
  for (const a of h.saved.areas) {
    const r = document.createElement('div');
    r.className = 'icon-row';
    r.dataset.area = a.id;
    r.innerHTML = '<span class="icon-row-text"><span class="icon-row-title"></span><span class="icon-row-note"></span></span>';
    r.querySelector('.icon-row-title')!.textContent = a.name ?? 'Saved area';
    r.querySelector('.icon-row-note')!.textContent = areaNote(a, now);
    listEl.append(swipeRow({ content: r, label: `Delete ${a.name ?? 'saved area'}`, onDelete: async () => { await h.saved.remove(a); queueMicrotask(sync); } }));
  }
  saved.append(listEl, empty);
  sync();
  if (listEl.children.length) saved.append(note('Swipe left on an item to delete it.'));

  // The performance recorder (app/perf/recorder.ts): on, off, and the last one while it is kept.
  const perf = group('Performance');
  const { kept } = h.recording;
  const wide = (id: string, text: string, onTap: () => void) => {
    const b = document.createElement('button');
    b.className = 'wide-button';
    b.id = id;
    b.textContent = text;
    b.addEventListener('click', onTap);
    perf.append(b);
  };
  if (kept?.on) wide('stop-recording', 'Stop recording', h.recording.stop);
  else wide('start-recording', kept ? 'Record again' : 'Record performance', h.recording.start);
  if (kept && !kept.on) wide('show-recording', 'See the last recording', h.recording.show);
  perf.append(note(kept && !kept.on
    ? 'Recording again replaces the last one.'
    : 'Records how fast the app answers while you use it. It stays on this phone until you share it, and leaves out where you looked.'));
  wide('check-everything', 'Check everything', h.check);
  perf.append(note('The app runs itself and looks for bugs and slow spots.'));

  // Credits sit at the bottom, folded away until asked for.
  const credits = group('Credits');
  const fold = document.createElement('button');
  fold.className = 'fold-row';
  fold.setAttribute('aria-expanded', 'false');
  fold.innerHTML = `<span class="fold-label"><span class="btn-icon" aria-hidden="true">${icons.info}</span>Credits and licences</span><span class="fold-chevron" aria-hidden="true"></span>`;
  fold.querySelector('.fold-chevron')!.innerHTML = icons.chevron;
  const body = document.createElement('div');
  body.className = 'fold-body';
  body.hidden = true;
  const groups = [...new Set(list.map((c) => c.group))];
  for (const g of groups) {
    const sub = document.createElement('span');
    sub.className = 'panel-note';
    sub.textContent = g;
    body.append(sub, ...list.filter((c) => c.group === g).map(creditRow));
  }
  fold.addEventListener('click', () => {
    const open = fold.getAttribute('aria-expanded') !== 'true';
    fold.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
    if (open) body.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  const foldCard = document.createElement('div');
  foldCard.className = 'row-card';
  foldCard.append(fold, body);
  credits.append(foldCard);

  // Which build is running: the commit's short id and when it was built
  // (vite.config.ts), so a test on the phone can be matched to its change.
  const version = group('Version');
  const commit = (import.meta.env.VITE_BUILD_COMMIT as string | undefined) ?? 'unknown';
  const built = new Date((import.meta.env.VITE_BUILD_TIME as string | undefined) ?? '');
  const when = Number.isNaN(built.getTime()) ? 'unknown' : built.toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
  const line = note(`Build ${commit} · built ${when}`);
  line.id = 'app-version';
  version.append(line);

  wrap.append(units, time, theme, saved, perf, testingPart(), credits, version);
  return wrap;
}
