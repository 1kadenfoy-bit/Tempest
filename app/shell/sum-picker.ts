// The buttons on a sum card (Kaden, Dec 20 2026): the picker beside the title
// (the feels-like model) opens a menu like the model menu, and picking sets
// the layer's setting; the activity row's button opens what it means.
import type { Card, LayerSlots } from '../../layers/contract';
import { app } from '../state';
import { icons } from './icons';
import { closePanel, isOpenFrom, openPanel } from './panel';

type Sum = Extract<Card, { kind: 'sum' }>;

function pickerBody(p: NonNullable<Sum['picker']>, onPick: (v: string) => void): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'panel-groups';
  const g = document.createElement('div');
  g.className = 'group';
  for (const o of p.options) {
    const line = document.createElement('div');
    line.className = 'model-line';
    const row = document.createElement('button');
    row.className = 'model-row';
    row.dataset.source = o.value;
    row.setAttribute('aria-pressed', String(o.value === p.value));
    row.innerHTML = `<span class="model-names"><span class="model-name"></span><span class="model-grid"></span></span><span class="model-check">${icons.check}</span>`;
    row.querySelector('.model-name')!.textContent = o.label;
    row.querySelector('.model-grid')!.textContent = o.note;
    row.addEventListener('click', () => onPick(o.value));
    line.append(row);
    g.append(line);
  }
  const note = document.createElement('p');
  note.className = 'panel-note';
  note.textContent = p.note;
  wrap.append(g, note);
  return wrap;
}

function infoBody(info: NonNullable<Sum['activity']>['info']): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'panel-groups';
  const list = document.createElement('div');
  list.className = 'sum-info-list';
  for (const r of info.rows) {
    const row = document.createElement('div');
    row.className = 'sum-info-row';
    row.innerHTML = '<span class="sum-info-label"></span><span class="sum-info-value"></span>';
    row.querySelector('.sum-info-label')!.textContent = r.label;
    row.querySelector('.sum-info-value')!.textContent = r.value;
    list.append(row);
  }
  const note = document.createElement('p');
  note.className = 'panel-note';
  note.textContent = info.note;
  wrap.append(list, note);
  return wrap;
}

/** Wire a rendered sum card's buttons for the layer it belongs to. */
export function wireSum(el: HTMLElement, c: Sum, layer: LayerSlots): void {
  const pick = el.querySelector<HTMLButtonElement>('.sum-picker');
  if (pick && c.picker) {
    const p = c.picker;
    pick.addEventListener('click', () => {
      if (isOpenFrom(pick)) { closePanel(); return; }
      openPanel({
        origin: pick, icon: '<span class="panel-letter">F</span>', title: p.title, caption: `For the pin · ${layer.title}`,
        body: pickerBody(p, (v) => { closePanel(); app.setLayerSetting(layer, p.key, v); }),
      });
    });
  }
  const info = el.querySelector<HTMLButtonElement>('.sum-info');
  if (info && c.activity) {
    const i = c.activity.info;
    info.addEventListener('click', () => {
      if (isOpenFrom(info)) { closePanel(); return; }
      openPanel({ origin: info, icon: icons.info, title: i.title, caption: i.caption, body: infoBody(i) });
    });
  }
}
