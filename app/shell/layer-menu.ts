// The Layers window (the always-3D mockup, Kaden, Dec 23 2026): a round disc per
// layer in the layer's own colours, its name under it and a ring on the one
// shown, in groups (layer-groups.ts), then the rows of the app's own: settings.
// Only built layers are listed.
import type { LayerSlots } from '../../layers/contract';
import { el } from './dom';
import { icons, type IconName } from './icons';
import { groupedLayers } from './layer-groups';

export interface MenuRow {
  id: string;
  icon: string;
  title: string;
  note?: string;
  /** A count in the warning colour (alerts in force at the pin). */
  count?: string;
  onPick: () => void;
}

export function layerMenuBody(layers: LayerSlots[], activeId: string, onPick: (l: LayerSlots) => void, rows: MenuRow[]): HTMLElement {
  const wrap = el('div', 'panel-groups layer-groups');
  const tile = (l: LayerSlots) => {
    const b = document.createElement('button');
    b.className = 'layer-tile';
    b.setAttribute('aria-pressed', String(l.id === activeId));
    const icon = document.createElement('span');
    icon.className = 'layer-tile-icon';
    icon.style.setProperty('--chip', `var(--layer-${l.id}, var(--layer-neutral))`);
    icon.innerHTML = icons[`layer-${l.id}` as IconName] ?? '';
    const name = document.createElement('span');
    name.className = 'layer-tile-name';
    name.textContent = l.title;
    b.append(icon, name);
    b.addEventListener('click', () => onPick(l));
    return b;
  };
  const groups = groupedLayers(layers).map((g) => {
    const box = el('div', 'group');
    const grid = el('div', 'layer-grid');
    grid.append(...g.layers.map(tile));
    box.append(el('h3', 'group-title', g.title), grid);
    // Two layers or fewer take half the width, so Overview and Snow share a row.
    box.dataset.half = String(g.layers.length <= 2);
    return box;
  });
  const list = el('div', 'row-card');
  for (const r of rows) {
    const b = el('button', 'icon-row');
    b.id = r.id;
    b.setAttribute('aria-haspopup', 'dialog');
    const icon = el('span', 'icon-row-icon');
    icon.innerHTML = r.icon;
    const text = el('span', 'icon-row-text');
    text.append(el('span', 'icon-row-title', r.title));
    if (r.note) text.append(el('span', 'icon-row-note', r.note));
    b.append(icon, text, el('span', 'icon-row-count', r.count ?? ''));
    b.addEventListener('click', r.onPick);
    list.append(b);
  }
  wrap.append(...groups, list);
  return wrap;
}
