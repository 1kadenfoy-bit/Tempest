// Drawing a route, or editing one already made (Routes): how points are
// joined, the route so far, Undo and Done. The map does the rest.
import { el } from '../shell/dom';
import { button, choice, iconButton, SHAPE_LABEL } from './parts';
import type { DrawView, PageCalls } from './views';

/** Numbers side by side, each over its name. */
export function statRow(items: readonly (readonly [string, string])[]): HTMLElement {
  const row = el('div', 'route-stats');
  for (const [label, value] of items) {
    const s = el('span', 'route-stat');
    s.append(el('span', 'route-stat-value', value), el('span', 'route-stat-label', label));
    row.append(s);
  }
  return row;
}

export function drawDrawing(box: HTMLElement, v: DrawView, calls: PageCalls): void {
  const head = el('div', 'route-head');
  const titles = el('div', 'route-titles');
  titles.append(el('div', 'route-name', v.edit?.name ?? 'Draw a route'), el('div', 'route-meta', v.edit ? `Editing, ${SHAPE_LABEL[v.edit.shape].toLowerCase()}` : 'Your route'));
  head.append(titles, iconButton('route-close', 'close', v.edit ? 'Stop editing' : 'Stop drawing', () => calls.drawCancel()));
  const how = choice('route-shapes', 'Between points', [['trails', 'Follow trails'], ['straight', 'Straight lines']] as const, v.follow ? 'trails' : 'straight', (to) => calls.drawFollow(to === 'trails'));
  const line = v.stats ? statRow([['Distance', v.stats.distance], ['Up', v.stats.up], ['Down', v.stats.down], ['Time', v.stats.time]]) : el('div', 'route-draw-line', v.line);
  const actions = el('div', 'route-actions');
  const undo = button('route-action draw-undo', 'Undo', () => calls.drawUndo());
  undo.disabled = !v.canUndo;
  actions.append(undo);
  if (v.edit) {
    const remove = button('route-action', 'Remove', () => calls.drawRemove(), 'Remove the point');
    remove.disabled = v.edit.picked === null;
    actions.append(remove);
  }
  const done = button('route-action route-action-main', 'Done', () => calls.drawDone());
  done.disabled = v.points < 2;
  actions.append(done);
  box.replaceChildren(head, how, line);
  if (v.edit) box.append(el('div', 'route-hint', v.edit.picked === null ? 'Drag a point, or tap the line to add one.' : `Point ${v.edit.picked} of ${v.edit.of}: tap where it should go.`));
  box.append(actions);
  if (v.note) box.append(el('p', 'route-note', v.note));
}
