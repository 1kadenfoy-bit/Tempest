// "How it's calculated" (Kaden, Dec 13 2026): a grow panel listing what the
// app does with the model's numbers for the active layer, one part per thing
// it shows: a title, the equations, each term named, and a short note. The
// layer gives the words (`method` in layers/contract.ts); this draws them.
import type { LayerSlots, MethodPart } from '../../layers/contract';
import { icons } from './icons';
import { closePanel, isOpenFrom, openPanel } from './panel';

/** Text with `_{…}` and `^{…}` turned into subscripts and superscripts. */
export function mathText(doc: Document, text: string): DocumentFragment {
  const out = doc.createDocumentFragment();
  const re = /([_^])\{([^}]*)\}/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.append(text.slice(last, m.index));
    const el = doc.createElement(m[1] === '_' ? 'sub' : 'sup');
    el.textContent = m[2]!;
    out.append(el);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.append(text.slice(last));
  return out;
}

function part(doc: Document, p: MethodPart): HTMLElement {
  const g = doc.createElement('section');
  g.className = 'method-part';
  const head = doc.createElement('h3');
  head.className = 'group-title';
  head.textContent = p.title.toUpperCase();
  g.append(head);
  if (p.when) {
    const w = doc.createElement('span');
    w.className = 'method-when';
    w.textContent = p.when;
    g.append(w);
  }
  const box = doc.createElement('div');
  box.className = 'method-equations';
  for (const e of p.equations) {
    const line = doc.createElement('div');
    line.className = 'method-eq';
    line.append(mathText(doc, e));
    box.append(line);
  }
  g.append(box);
  const dl = doc.createElement('dl');
  dl.className = 'method-terms';
  for (const t of p.terms) {
    const dt = doc.createElement('dt');
    dt.append(mathText(doc, t.symbol));
    const dd = doc.createElement('dd');
    dd.textContent = t.meaning;
    dl.append(dt, dd);
  }
  g.append(dl);
  if (p.note) {
    const n = doc.createElement('p');
    n.className = 'panel-note';
    n.textContent = p.note;
    g.append(n);
  }
  return g;
}

/** Open the layer's "How it's calculated" panel from its button (or close it, when open from there). */
export function openMethod(origin: HTMLElement, layer: LayerSlots): void {
  if (isOpenFrom(origin)) { closePanel(); return; }
  if (!layer.method?.length) return;
  const body = document.createElement('div');
  body.className = 'panel-groups method';
  const intro = document.createElement('p');
  intro.className = 'panel-note';
  intro.textContent = 'What the app does with the model’s numbers. How the model works out its own numbers is not covered.';
  body.append(intro, ...layer.method.map((p) => part(document, p)));
  openPanel({ origin, icon: icons.info, title: 'How it’s calculated', caption: layer.title, body });
}
