// The model menu (v8 04-ModelMenu) and the model info card (05-ModelInfo).
// Grows from the model button. Lists every model the layer can show, in two
// groups: those that cover the view and those elsewhere (Kaden, Dec 5; no v8
// design for the groups: rows on a card under each group's title). A model
// without height data says "no terrain detail" on temperature and wind. The
// choice is remembered per layer. The "Compare two models" button is left out
// until the compare view is designed.
import type { ModelSpec } from '../../adapters/openmeteo-maps/models';
import { icons } from './icons';
import { formatDistance } from '../../core/units/format';

export interface ModelRow {
  spec: ModelSpec;
  /** "2 h old"; null when the model's run could not be read; undefined while it is being checked. */
  age: string | null | undefined;
  /** Its area does not reach the view: listed under "Elsewhere". */
  elsewhere: boolean;
  /** Shown without the layer's full method (ECMWF IFS on temperature and wind: no terrain detail). */
  plain?: boolean;
  /** The newest run is too old to use (task 6): counted as missing, shown with its age. */
  stale?: boolean;
  current: boolean;
}

const reach = (h: number) => (h < 120 ? `${h} h` : `${Math.round(h / 24)} days`);

/** `auto` is the menu's first choice; picking it calls `onPick(null)`. */
export function modelMenuBody(rows: ModelRow[], auto: boolean, onPick: (s: ModelSpec | null) => void, onInfo: (s: ModelSpec) => void): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'panel-groups';
  const first = document.createElement('div');
  first.className = 'row-card';
  const autoLine = document.createElement('div');
  autoLine.className = 'model-line';
  const autoRow = document.createElement('button');
  autoRow.className = 'model-row';
  autoRow.dataset.source = 'auto';
  autoRow.setAttribute('aria-pressed', String(auto));
  autoRow.innerHTML = `<span class="model-names"><span class="model-name">Auto</span><span class="model-grid">The best model for each place and time; borders marked</span></span><span class="model-check">${icons.check}</span>`;
  autoRow.addEventListener('click', () => onPick(null));
  autoLine.append(autoRow);
  first.append(autoLine);
  wrap.append(first);
  for (const [elsewhere, title] of [[false, 'Covers this view'], [true, 'Elsewhere']] as const) {
    const inGroup = rows.filter((r) => r.elsewhere === elsewhere);
    if (!inGroup.length) continue;
    const g = document.createElement('div');
    g.className = 'group';
    const t = document.createElement('span');
    t.className = 'group-title';
    t.textContent = title;
    const card = document.createElement('div');
    card.className = 'row-card';
    g.append(t, card);
    for (const r of inGroup) {
      const line = document.createElement('div');
      line.className = 'model-line';
      const row = document.createElement('button');
      row.className = 'model-row';
      row.dataset.source = r.spec.id;
      row.dataset.group = elsewhere ? 'elsewhere' : 'covers';
      row.setAttribute('aria-pressed', String(r.current));
      row.disabled = !r.age || !!r.stale;
      row.innerHTML = `<span class="model-names"><span class="model-name"></span><span class="model-grid"></span></span><span class="model-age"></span><span class="model-check">${icons.check}</span>`;
      row.querySelector('.model-name')!.textContent = r.spec.label;
      row.querySelector('.model-grid')!.textContent = `${formatDistance(r.spec.gridKm)} · to ${reach(r.spec.reachHours)}${r.plain ? ' · no terrain detail' : ''}`;
      row.querySelector('.model-age')!.textContent = r.age === undefined ? 'checking…' : r.age === null ? 'unavailable' : r.stale ? `too old · ${r.age}` : r.age;
      row.addEventListener('click', () => onPick(r.spec));
      const info = document.createElement('button');
      info.className = 'model-info-button';
      info.setAttribute('aria-label', `About ${r.spec.label}`);
      info.innerHTML = icons.info;
      info.addEventListener('click', () => onInfo(r.spec));
      line.append(row, info);
      card.append(line);
    }
    wrap.append(g);
  }
  const note = document.createElement('p');
  note.className = 'panel-note';
  note.textContent = 'Auto fills each place from the best model that reaches it, and marks the border. A model picked by hand shows only itself: grey where it does not reach, and the time bar ends where it ends. Tap i for a model’s details.';
  wrap.append(note);
  return wrap;
}

export interface ModelFacts {
  latest: string;
  next: string;
}

export function modelInfoBody(spec: ModelSpec, facts: ModelFacts): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'panel-groups';
  const tiles = document.createElement('div');
  tiles.className = 'fact-grid';
  for (const [label, value] of [
    ['Grid', formatDistance(spec.gridKm)], ['Reaches', reach(spec.reachHours)], ['Runs', `${spec.runsPerDay} a day`],
    ['Latest', facts.latest], ['Next run', facts.next], ['Covers', spec.covers],
  ]) {
    const tile = document.createElement('div');
    tile.className = 'fact';
    tile.innerHTML = '<span class="fact-label"></span><span class="fact-value"></span>';
    tile.querySelector('.fact-label')!.textContent = label!;
    tile.querySelector('.fact-value')!.textContent = value!;
    tiles.append(tile);
  }
  wrap.append(tiles);
  const list = (title: string, items: string[], link?: string) => {
    const g = document.createElement('div');
    g.className = 'group';
    const t = document.createElement('span');
    t.className = 'group-title';
    t.textContent = title;
    const ul = document.createElement('ul');
    ul.className = 'fact-list';
    for (const it of items) { const li = document.createElement('li'); li.textContent = it; ul.append(li); }
    if (link) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'More about this model';
      li.append(a);
      ul.append(li);
    }
    g.append(t, ul);
    return g;
  };
  wrap.append(list('Strengths', spec.strengths), list('Cautions', spec.cautions), list('Source', [spec.source], spec.link));
  const note = document.createElement('p');
  note.className = 'panel-note';
  note.textContent = 'An accuracy score comes later, from the app’s own comparisons over a season.';
  wrap.append(note);
  return wrap;
}

/** A data source for a layer that has no model to choose (the avalanche layer). */
export interface SourceRow {
  id: string;
  label: string;
  /** What it gives, e.g. "Forecasts · field reports · terrain ratings". */
  detail: string;
  /** The bulletin's age or state, shown at the right. */
  age: string;
  current: boolean;
  /** Its area does not reach the view: listed under "Elsewhere" (Dec 5). */
  elsewhere?: boolean;
}

/**
 * The source menu: the model menu's rows for a layer whose data is issued,
 * observed or a map, not modelled. Auto, then every source in two groups:
 * those that cover the view and those elsewhere (Dec 5).
 */
export function sourceMenuBody(rows: SourceRow[], onPick: (id: string) => void, auto: { current: boolean; onPick: () => void }, note = 'Shown exactly as each source issues it. More sources can be added here later.'): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'panel-groups';
  const g = document.createElement('div');
  g.className = 'row-card';
  // Auto is always the first choice, even with one source today: it uses every source with good data for the area.
  const autoLine = document.createElement('div');
  autoLine.className = 'model-line';
  const autoRow = document.createElement('button');
  autoRow.className = 'model-row';
  autoRow.dataset.source = 'auto';
  autoRow.setAttribute('aria-pressed', String(auto.current));
  autoRow.innerHTML = `<span class="model-names"><span class="model-name">Auto</span><span class="model-grid">Every source with good data here</span></span><span class="model-check">${icons.check}</span>`;
  autoRow.addEventListener('click', () => auto.onPick());
  autoLine.append(autoRow);
  g.append(autoLine);
  wrap.append(g);
  for (const [elsewhere, title] of [[false, 'Covers this view'], [true, 'Elsewhere']] as const) {
    const inGroup = rows.filter((r) => !!r.elsewhere === elsewhere);
    if (!inGroup.length) continue;
    const grp = document.createElement('div');
    grp.className = 'group';
    const t = document.createElement('span');
    t.className = 'group-title';
    t.textContent = title;
    const card = document.createElement('div');
    card.className = 'row-card';
    grp.append(t, card);
    for (const r of inGroup) {
      const line = document.createElement('div');
      line.className = 'model-line';
      const row = document.createElement('button');
      row.className = 'model-row';
      row.dataset.source = r.id;
      row.setAttribute('aria-pressed', String(r.current));
      row.innerHTML = `<span class="model-names"><span class="model-name"></span><span class="model-grid"></span></span><span class="model-age"></span><span class="model-check">${icons.check}</span>`;
      row.querySelector('.model-name')!.textContent = r.label;
      row.querySelector('.model-grid')!.textContent = r.detail;
      row.querySelector('.model-age')!.textContent = r.age;
      row.dataset.group = elsewhere ? 'elsewhere' : 'covers';
      row.addEventListener('click', () => onPick(r.id));
      line.append(row);
      card.append(line);
    }
    wrap.append(grp);
  }
  const p = document.createElement('p');
  p.className = 'panel-note';
  p.textContent = note;
  wrap.append(p);
  return wrap;
}
