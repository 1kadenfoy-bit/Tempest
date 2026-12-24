// "How it's calculated" (Kaden, Dec 13 2026): a grow panel listing what the
// app does with its sources' numbers, one part per thing it shows: a title, the
// equations, each term named, and a short note. Every page and window with a
// calculation on it ends with the button (Kaden, Dec 23 2026). A layer gives its
// own words (`method` in layers/contract.ts), a window's are in its area's
// method.ts; this draws them. From inside a window the page turns over it.
// Equations are typeset with KaTeX (Kaden, Dec 15 2026, Round 9: they should look like
// typeset maths), loaded only when the panel first opens.
import type { MethodPart } from '../../layers/contract';
import { icons } from './icons';
import { closePanel, isOpenFrom, openPanel, turnPage } from './panel';

/** What a "How it's calculated" page says, and what it is about (its title). A layer is one. */
export interface MethodPage { title: string; method?: readonly MethodPart[] | undefined; methodSources?: readonly string[] | undefined }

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

type Tex = (tex: string, display: boolean) => string;

/** An element holding typeset maths, or the plain text when it cannot be typeset. */
function maths(doc: Document, tex: Tex | null, text: string, display: boolean, cls: string, tag: 'div' | 'span' | 'dt' = 'div'): HTMLElement {
  const e = doc.createElement(tag);
  e.className = cls;
  if (tex) e.innerHTML = tex(text, display);
  else e.append(mathText(doc, text));
  return e;
}

function part(doc: Document, p: MethodPart, tex: Tex | null): HTMLElement {
  const g = doc.createElement('section');
  g.className = 'method-part';
  const head = doc.createElement('h3');
  head.className = 'group-title';
  head.textContent = p.title;
  g.append(head);
  if (p.when) {
    const w = doc.createElement('span');
    w.className = 'method-when';
    w.textContent = p.when;
    g.append(w);
  }
  const box = doc.createElement('div');
  box.className = 'method-equations';
  for (const e of p.equations) box.append(maths(doc, tex, e, true, 'method-eq'));
  g.append(box);
  const dl = doc.createElement('dl');
  dl.className = 'method-terms';
  for (const t of p.terms) {
    const dt = maths(doc, tex, t.symbol, false, '', 'dt');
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

let katex: Promise<Tex | null> | null = null;
/** KaTeX, loaded once; null when it cannot load (the plain text shows instead). */
function loadTex(): Promise<Tex | null> {
  katex ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')])
    .then(([k]) => (text: string, display: boolean) => k.default.renderToString(text, { displayMode: display, throwOnError: false, output: 'html' }))
    .catch(() => null);
  return katex;
}

/** The button that opens a page's "How it's calculated": the last thing on the page. */
export function howButton(page: MethodPage): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'link-button how-button';
  b.setAttribute('aria-haspopup', 'dialog');
  b.innerHTML = `${icons.info}<span>How it’s calculated</span>`;
  b.addEventListener('click', () => void openMethod(b, page));
  return b;
}

/** Open "How it's calculated" from its button (or close it, when open from there). */
export async function openMethod(origin: HTMLElement, layer: MethodPage): Promise<void> {
  if (isOpenFrom(origin)) { closePanel(); return; }
  if (!layer.method?.length) return;
  const tex = await loadTex();
  const body = document.createElement('div');
  body.className = 'panel-groups method';
  const intro = document.createElement('p');
  intro.className = 'panel-note';
  intro.textContent = 'What the app does with its sources’ numbers. How a model or a forecaster works out its own numbers is not covered.';
  body.append(intro, ...layer.method.map((p) => part(document, p, tex)));
  if (layer.methodSources?.length) {
    const g = document.createElement('section');
    g.className = 'method-part method-sources';
    const head = document.createElement('h3');
    head.className = 'group-title';
    head.textContent = 'Sources';
    const list = document.createElement('ul');
    for (const src of layer.methodSources) { const li = document.createElement('li'); li.textContent = src; list.append(li); }
    g.append(head, list);
    body.append(g);
  }
  if (origin.closest('.panel')) turnPage('How it’s calculated', layer.title, body);
  else openPanel({ origin, title: 'How it’s calculated', caption: layer.title, body });
}
