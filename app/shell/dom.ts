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
