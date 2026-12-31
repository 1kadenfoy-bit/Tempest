// Small helpers for building panels and drawing on canvases, shared by the
// sheet, the detail cards, the summary window and the panels.

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A design token's current value (a variable on the page, set by the theme), for drawing on canvas. */
export const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const families = new Map<string, string>();
/** A font for words drawn on canvas, from the type tokens (they stay the same while the app runs). Numbers are the default: most of what a chart says. */
export function canvasFont(weight: number, size: number, family: 'number' | 'body' | 'display' = 'number'): string {
  let f = families.get(family);
  if (!f) { f = css(`--font-${family}`) || 'sans-serif'; families.set(family, f); }
  return `${weight} ${size}px ${f}`;
}

/**
 * Size a canvas's pixels to w × h on this screen (sharp at any pixel density)
 * and clear it. The context draws in screen points.
 */
export function fitCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D | null {
  const dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
  }
  return ctx;
}

/** A canvas of a fixed height, sized to its box and redrawn when the box changes or on a 'repaint' event. Each draw starts from the canvas's own settings. */
export function canvasBox(cls: string, height: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): HTMLCanvasElement {
  const c = el('canvas', cls);
  c.style.height = `${height}px`;
  const paint = () => {
    const w = c.clientWidth;
    if (!w) return;
    const ctx = fitCanvas(c, w, height)!;
    ctx.save();
    draw(ctx, w, height);
    ctx.restore();
  };
  new ResizeObserver(paint).observe(c);
  // A part that changes what it draws (a tapped cell) asks for a fresh paint.
  c.addEventListener('repaint', paint);
  return c;
}

/** What the finger moving a chart's time went down on, while it is down. */
let underFinger: Node | null = null;

/** A finger went down on a chart (its target), or was lifted (null): a part kept only for it goes. */
export function setUnderFinger(target: Node | null): void {
  underFinger = target;
  document.querySelectorAll('.finger-part').forEach((x) => { if (!target || !x.contains(target)) x.remove(); });
}

/**
 * New parts in place of a box's old ones. A phone sends a finger's moves to the
 * element it went down on, for as long as that element is on the page: so the
 * old part under a finger stays, unseen, until the finger is lifted.
 */
export function swapParts(box: HTMLElement, parts: readonly HTMLElement[]): void {
  const kept = [...box.children].find((x) => underFinger && x.contains(underFinger));
  if (!kept || parts.includes(kept as HTMLElement)) {
    // A part that is still the same one stays where it is, so a tap that has begun on it is not lost.
    for (const x of [...box.children]) if (!parts.includes(x as HTMLElement)) x.remove();
    parts.forEach((p, k) => { if (box.children[k] !== p) box.insertBefore(p, box.children[k] ?? null); });
    return;
  }
  for (const x of [...box.children]) if (x !== kept) x.remove();
  kept.classList.add('finger-part');
  kept.setAttribute('aria-hidden', 'true');
  kept.before(...parts);
}
