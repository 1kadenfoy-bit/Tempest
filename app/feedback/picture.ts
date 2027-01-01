// A picture of the app's own screen. A phone's browser gives a page no
// screenshot, so the page is drawn again: a copy of it, with its style sheets
// and fonts inside, goes into an SVG image (foreignObject), with the map's and
// the charts' canvases as pictures in their places, and that is drawn on a
// canvas. Nothing outside the app can be in it. Null where the browser will
// not (the tester can then add a screenshot of their own).
import type { Map as MapLibreMap } from 'maplibre-gl';

/** A copy of the map's canvas. Its drawing is only there until the screen has shown it, so it is copied right after a draw. */
export function mapPicture(map: MapLibreMap, maxWait = 3000): Promise<HTMLCanvasElement | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { map.off('render', drawn); resolve(null); }, maxWait);
    const drawn = () => {
      // After everything else that draws in this frame (the glow comes after the map).
      queueMicrotask(() => {
        clearTimeout(timer);
        const from = map.getCanvas(), to = document.createElement('canvas');
        to.width = from.width;
        to.height = from.height;
        to.getContext('2d')?.drawImage(from, 0, 0);
        resolve(to);
      });
    };
    map.once('render', drawn);
    map.triggerRepaint();
  });
}

/** A file as a data address; null when it does not come in time. */
async function inside(url: string): Promise<string | null> {
  if (url.startsWith('data:')) return url;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => reject(r.error ?? new Error('unreadable'));
      r.readAsDataURL(blob);
    });
  } catch { return null; }
}

/** A sheet as it was written. The browser's own reading of a rule loses a `font: var(…)` that a later line adds to. */
async function written(sheet: CSSStyleSheet, rules: CSSRuleList): Promise<string> {
  const text = sheet.href ? await fetch(sheet.href).then((r) => (r.ok ? r.text() : null)).catch(() => null) : sheet.ownerNode?.textContent;
  return (text ?? [...rules].map((r) => r.cssText).join('\n')).replace(/@font-face\s*\{[^}]*\}|@charset[^;]*;/g, '');
}

/** The page's style sheets as text, the app's own fonts inside. */
async function styles(): Promise<string> {
  const out: string[] = [];
  const sheets: Promise<string>[] = [];
  const fonts: Promise<void>[] = [];
  const files = new Map<string, Promise<string | null>>();
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    sheets.push(written(sheet, rules));
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const file = /url\("?([^")]+\.woff2[^")]*)"?\)/.exec(rule.cssText)?.[1], letters = rule.style.getPropertyValue('unicode-range');
      // Plain letters only, and not the equations' many fonts.
      if (!file || /katex/i.test(rule.style.getPropertyValue('font-family')) || (letters && !/U\+0*-/i.test(letters))) continue;
      const k = out.push('') - 1, at = new URL(file, sheet.href ?? document.baseURI).href;
      if (!files.has(at)) files.set(at, inside(at));
      // Its weights and widths stay as written: one file holds them all.
      fonts.push(files.get(at)!.then((data) => { if (data) out[k] = rule.cssText.replace(/url\([^)]*\)/, `url("${data}")`); }));
    }
  }
  await Promise.all(fonts);
  // What was moving stands at its end.
  return `${[...out, ...await Promise.all(sheets)].join('\n')}\n*,*::before,*::after{animation:none!important;transition:none!important}`;
}

/** The whole screen as a JPEG data address, and whether the cards over the map are in it. */
export async function screenPicture(map: MapLibreMap): Promise<{ url: string; whole: boolean } | null> {
  const ground = await mapPicture(map);
  const w = innerWidth, h = innerHeight, scale = Math.min(2, devicePixelRatio || 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const jpeg = () => canvas.toDataURL('image/jpeg', 0.82);
  try {
    ctx.drawImage(await pageImage(map, ground, w, h), 0, 0, canvas.width, canvas.height);
    return { url: jpeg(), whole: true };
  } catch { /* this browser will not: the map alone */ }
  if (!ground) return null;
  // A canvas the browser has locked stays locked: a fresh size does not free it, so the map's own copy is used.
  try { return { url: ground.toDataURL('image/jpeg', 0.82), whole: false }; } catch { return null; }
}

async function pageImage(map: MapLibreMap, ground: HTMLCanvasElement | null, w: number, h: number): Promise<HTMLImageElement> {
  const css = styles();
  const root = document.documentElement, copy = root.cloneNode(true) as HTMLElement;
  const live = [...root.querySelectorAll<HTMLElement>('*')], twin = [...copy.querySelectorAll<HTMLElement>('*')];
  const pictures: Promise<void>[] = [];
  live.forEach((a, i) => {
    const b = twin[i]!;
    if (a instanceof HTMLCanvasElement) {
      const img = document.createElement('img');
      img.className = a.className;
      img.id = a.id;
      const box = getComputedStyle(a);
      img.style.cssText = `${a.style.cssText};width:${box.width};height:${box.height}`;
      try { img.src = (a === map.getCanvas() ? ground ?? a : a).toDataURL(a === map.getCanvas() ? 'image/jpeg' : 'image/png', 0.9); } catch { /* left empty */ }
      b.replaceWith(img);
    } else if (a instanceof HTMLImageElement) {
      b.removeAttribute('srcset');
      b.removeAttribute('src');
      const src = a.currentSrc || a.src;
      if (src) pictures.push(inside(src).then((d) => { if (d) b.setAttribute('src', d); }));
    } else if (a instanceof HTMLInputElement) b.setAttribute('value', a.value);
    else if (a instanceof HTMLTextAreaElement) b.textContent = a.value;
    // A copy starts unscrolled: what is in it is moved up instead.
    if (a.scrollTop || a.scrollLeft) for (const c of b.children) (c as HTMLElement).style.transform = `translate(${-a.scrollLeft}px,${-a.scrollTop}px)`;
  });
  for (const x of copy.querySelectorAll('script, link, style, head > *, [data-feedback]')) x.remove();
  await Promise.all(pictures);

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  // The sheets' :root is the image's own outermost element: it carries what the page's does.
  for (const { name, value } of root.attributes) if (name !== 'xmlns') svg.setAttribute(name, value);
  const was = getComputedStyle(root);
  // Inside an image the phone's safe areas are nothing: as they are now.
  for (const v of ['--safe-top', '--safe-bottom']) svg.style.setProperty(v, was.getPropertyValue(v));
  for (const [k, v] of [['width', w], ['height', h], ['viewBox', `0 0 ${w} ${h}`]] as const) svg.setAttribute(k, String(v));
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = await css;
  const box = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
  box.setAttribute('width', '100%');
  box.setAttribute('height', '100%');
  box.append(copy);
  svg.append(style, box);
  // Control characters are the one thing an XML text may not hold.
  const text = [...new XMLSerializer().serializeToString(svg)].filter((c) => c >= ' ' || c === '\n' || c === '\t').join('');
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  await img.decode();
  // Safari says the image is ready before the pictures and fonts in it are.
  await new Promise((r) => setTimeout(r, 120));
  return img;
}
