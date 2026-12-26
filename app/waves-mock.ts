// Scratch: the wave picture on the map, and the cards only this layer has.
import { S, app } from './state';
import { D, at, colorOf, compass, f1, rgbOf, pale, surf, waves } from '../layers/waves';
import { canvasBox, canvasFont, css, el } from './shell/dom';
import { drawArrow } from './shell/bars';
import { axis } from './shell/cards-grid';
import { eyeOf, makeSea, parts, type Sea } from './waves-3d';
const Q = new URLSearchParams(location.search), WIND2 = Q.has('windy');
let sea: Uint8Array, lake: Uint8Array, world: Uint8Array, box: number[], ln: number[]; const NA = 385, NO = 534;
let sg = [55.3, -138, 0.02, 0.03, NA, NO, 17];
export async function setupWaves() {
  const n = WIND2 ? 'lakewindy' : 'lake';
  const [j, l, a, b, c] = await Promise.all([fetch('/waves/sea.json').then((r) => r.json()), fetch(`/waves/${n}.json`).then((r) => r.json()), ...['sea', n, 'world'].map((x) => fetch(`/waves/${x}.bin`).then((r) => r.arrayBuffer()))]);
  sea = new Uint8Array(a!); lake = new Uint8Array(b!); world = new Uint8Array(c!); sg = j.grid; box = l.box; ln = l.n;
  near = await fetch(`/waves/water-${Q.get('water') ?? 'sea'}.json`).then((r) => r.json()); Object.assign(D, { t0: Date.parse(j.t0), m0: Date.parse(j.m0), sea: Q.get('pin') ? { ...j.sites, pin: j.sites[Q.get('pin')!] } : j.sites, wind: j.sites.wind, buoy: j.buoy, lake: l.sites, at: Q.get('water') ?? 'sea', ready: true });
  buoys(); (window as never as { waves: unknown }).waves = { S, D, draw, field, set: (v: string) => app.setLayerSetting(waves, 'shown', v), app, layer: waves, crests, seeds, three, sea3d, seaNow };
  S.map.on('moveend', () => setTimeout(draw, 60)); tick(); setInterval(tick, 400);
}
let key = '';
export function tick() {
  D.cursor = S.cursor.time?.getTime() ?? Date.now(); D.shown = String(app.settingsFor(waves).shown ?? 'all');
  if (S.map.getLayer('waves')) S.map.setLayoutProperty('waves', 'visibility', S.active === waves ? 'visible' : 'none');
  if (S.active === waves) { const age = document.querySelector('#run-age'); if (age && !age.textContent?.startsWith(' ')) age.textContent = D.at === 'sea' ? ' 5 AM run · 3 h old' : ' From 5 AM wind · 3 h old'; const b = document.querySelector('#model-pill-label'); if (b) b.textContent = D.at === 'sea' ? 'RDWPS' : 'HRDPS'; }
  const k = [D.cursor, D.shown, S.active.id].join(); if (k !== key && S.active === waves) { key = k; app.renderReadout(); S.scrubber.refresh(); draw(); }
}
/** Height, period and direction at a place, or null on land and where nothing is known. */
export function field(lng: number, lat: number, wide = S.map.getZoom() < 4.6): [number, number, number] | null {
  const f = Math.max(0, Math.min(16, (D.cursor - D.m0) / 10_800_000)), k = Math.round(f);
  const read = (d: Uint8Array, off: number, W: number, HH: number, u: number, v: number, sc: [number, number, number], less: number): [number, number, number] | null => {
    const i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, n = W * HH; let w = 0, h = 0, p = 0, x = 0, y = 0;
    for (const [a, b, q] of [[0, 0, (1 - s) * (1 - t)], [1, 0, s * (1 - t)], [0, 1, (1 - s) * t], [1, 1, s * t]] as const) {
      const X = Math.min(W - 1, Math.max(0, i + a)), Y = Math.min(HH - 1, Math.max(0, j + b)), o = off + Y * W + X; if (!d[o]) continue;
      const c = (d[o + 2 * n]! * 1.5 * Math.PI) / 180; w += q; h += q * (d[o]! - less) * sc[0]; p += q * d[o + n]! * sc[1]; x += q * Math.sin(c); y += q * Math.cos(c);
    }
    return w > 0.02 ? [h / w, p / w, Math.atan2(x, y)] : null;
  };
  if (wide) return read(world, 0, 1440, 721, (((lng + 180) % 360) + 360) % 360 * 4, (90 - lat) * 4, [1 / 15, 0.1, 1], 1);
  if (D.at === 'lake' && lng > box[0]! && lng < box[2]! && lat > box[1]! && lat < box[3]!) {
    const [w, h] = ln as [number, number], u = ((lng - box[0]!) / (box[2]! - box[0]!)) * w - 0.5, v = ((box[3]! - lat) / (box[3]! - box[1]!)) * h - 0.5, r = read(lake, k * 3 * w * h, w, h, u, v, [1 / 200, 1 / 30, 1], 1);
    if (r) return r;
  }
  const u = (lng - sg[1]!) / sg[3]!, v = (sg[0]! - lat) / sg[2]!; if (u < 0 || v < 0 || u > sg[5]! - 1 || v > sg[4]! - 1) return null;
  const n = sg[4]! * sg[5]!; return read(sea, k * 6 * n + (D.shown === 'swell' ? 3 * n : 0), sg[5]!, sg[4]!, u, v, [1 / 20, 0.1, 1], 1);
}
const cv = document.createElement('canvas');
/** Water of the base map on screen, as a mask. */
function waterMask(w: number, h: number, R: number) {
  const m = S.map, c = document.createElement('canvas'); c.width = w * R; c.height = h * R; const g = c.getContext('2d')!; g.scale(R, R);
  const src = m.getLayer('water') as unknown as { source: string; sourceLayer: string };
  for (const f of m.querySourceFeatures(src.source, { sourceLayer: src.sourceLayer ?? 'water' })) {
    const q = f.geometry; if (q.type !== 'Polygon' && q.type !== 'MultiPolygon') continue;
    for (const poly of q.type === 'Polygon' ? [q.coordinates] : q.coordinates) {
      const p = new Path2D(); for (const ring of poly) { ring.forEach((k, i) => { const z = m.project(k as [number, number]); if (i) p.lineTo(z.x, z.y); else p.moveTo(z.x, z.y); }); p.closePath(); }
      g.fill(p, 'evenodd');
    }
  }
  return c;
}
let mask: HTMLCanvasElement;
export let last: { w: number; h: number } = { w: 0, h: 0 };
export function draw(withCrests = !document.body.dataset.nocrests) {
  if (!D.ready || S.active !== waves || !S.mapReady) return;
  if (S.map.getZoom() < 4.6) { drawWorld(); return; }
  if (document.body.dataset.sea3d) { drawNear(); return; }
  const m = S.map, w = m.getContainer().clientWidth, h = m.getContainer().clientHeight, R = 2; cv.width = w * R; cv.height = h * R; last = { w, h };
  const g = cv.getContext('2d')!; const N = 4, lw = Math.ceil(w / N), lh = Math.ceil(h / N), low = document.createElement('canvas'); low.width = lw; low.height = lh;
  const lx = low.getContext('2d')!, im = lx.createImageData(lw, lh);
  for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) { const q = m.unproject([(x + 0.5) * N, (y + 0.5) * N]), f = field(q.lng, q.lat); if (!f) continue; const c = rgbOf(f[0]), o = (y * lw + x) * 4; im.data[o] = c[0]!; im.data[o + 1] = c[1]!; im.data[o + 2] = c[2]!; im.data[o + 3] = 255; }
  // Out over the shore a little, so the coast cuts it, not the squares of the model.
  for (let k = 0; k < (D.at === 'lake' ? 2 : 3); k++) { const a = im.data.slice(); for (let y = 1; y < lh - 1; y++) for (let x = 1; x < lw - 1; x++) { const o = (y * lw + x) * 4; if (a[o + 3]) continue; for (const d of [4, -4, lw * 4, -lw * 4]) if (a[o + d + 3]) { for (let c = 0; c < 4; c++) im.data[o + c] = a[o + d + c]!; break; } } }
  lx.putImageData(im, 0, 0);
  g.scale(R, R); g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.globalAlpha = 0.88; g.drawImage(low, 0, 0, lw * N, lh * N); g.globalAlpha = 1;
  if (withCrests) crests(g, w, h, 0);
  g.globalCompositeOperation = 'destination-in'; mask = waterMask(w, h, R); g.drawImage(mask, 0, 0, w, h); g.restore();
  if (m.getLayer('waves')) { m.removeLayer('waves'); m.removeSource('waves'); }
  const p0 = m.unproject([0, 0]), p1 = m.unproject([w, 0]), p2 = m.unproject([w, h]), p3 = m.unproject([0, h]), first = m.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  m.addSource('waves', { type: 'canvas', canvas: cv, animate: false, coordinates: [[p0.lng, p0.lat], [p1.lng, p1.lat], [p2.lng, p2.lat], [p3.lng, p3.lat]] } as never);
  m.addLayer({ id: 'waves', type: 'raster', source: 'waves', paint: { 'raster-opacity': 1, 'raster-fade-duration': 0 } }, first);
  document.body.dataset.wavesDrawn = String(Date.now());
}
/** Zoomed right out the map is a ball, so the picture is laid over the whole world at once. */
function drawWorld() {
  const m = S.map, Z = 2048, c = document.createElement('canvas'); c.width = c.height = Z * 2; const g = c.getContext('2d')!, N = 4, L = Z / N;
  const lngAt = (x: number) => (x / Z) * 360 - 180, latAt = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / Z))) * 180) / Math.PI;
  const low = document.createElement('canvas'); low.width = low.height = L; const lx = low.getContext('2d')!, im = lx.createImageData(L, L);
  for (let y = 0; y < L; y++) { const la = latAt((y + 0.5) * N); for (let x = 0; x < L; x++) { const f = field(lngAt((x + 0.5) * N), la, true); if (!f) continue; const q = rgbOf(f[0]), o = (y * L + x) * 4; im.data[o] = q[0]!; im.data[o + 1] = q[1]!; im.data[o + 2] = q[2]!; im.data[o + 3] = 255; } }
  for (let k = 0; k < 2; k++) { const a = im.data.slice(); for (let y = 1; y < L - 1; y++) for (let x = 1; x < L - 1; x++) { const o = (y * L + x) * 4; if (a[o + 3]) continue; for (const d of [4, -4, L * 4, -L * 4]) if (a[o + d + 3]) { for (let q = 0; q < 4; q++) im.data[o + q] = a[o + d + q]!; break; } } }
  lx.putImageData(im, 0, 0); g.scale(2, 2); g.globalAlpha = 0.9; g.imageSmoothingQuality = 'high'; g.drawImage(low, 0, 0, Z, Z);
  g.lineCap = 'round'; g.strokeStyle = '#fff'; let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), step = 26;
  for (let y = 0; y < Z; y += step) for (let x = 0; x < Z; x += step) { const X = x + rnd() * step, Y = y + rnd() * step, life = rnd(), f = field(lngAt(X), latAt(Y), true); if (!f) continue; const go = f[2] + Math.PI, len = 3 + f[1] * 0.55, nx = Math.cos(go), ny = Math.sin(go), b = len * 0.44; g.globalAlpha = Math.sin(life * Math.PI) * Math.min(0.95, 0.42 + f[0] * 0.12); g.lineWidth = Math.min(2.2, 1 + f[0] * 0.16); g.beginPath(); g.moveTo(X - nx * len, Y - ny * len); g.quadraticCurveTo(X + Math.sin(go) * b, Y - Math.cos(go) * b, X + nx * len, Y + ny * len); g.stroke(); }
  const k = document.createElement('canvas'); k.width = k.height = Z * 2; const kg = k.getContext('2d')!; kg.scale(2, 2); const src = m.getLayer('water') as unknown as { source: string; sourceLayer: string };
  for (const f of m.querySourceFeatures(src.source, { sourceLayer: src.sourceLayer ?? 'water' })) { const q = f.geometry; if (q.type !== 'Polygon' && q.type !== 'MultiPolygon') continue;
    for (const poly of q.type === 'Polygon' ? [q.coordinates] : q.coordinates) { const p = new Path2D(); for (const ring of poly) { ring.forEach((z, i) => { const r = (z[1]! * Math.PI) / 180, X = ((z[0]! + 180) / 360) * Z, Y = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * Z; if (i) p.lineTo(X, Y); else p.moveTo(X, Y); }); p.closePath(); } kg.fill(p, 'evenodd'); } }
  g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.drawImage(k, 0, 0, Z, Z);
  if (m.getLayer('waves')) { m.removeLayer('waves'); m.removeSource('waves'); }
  const t = latAt(0), first = m.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  m.addSource('waves', { type: 'canvas', canvas: c, animate: false, coordinates: [[-180, t], [180, t], [180, -t], [-180, -t]] } as never);
  m.addLayer({ id: 'waves', type: 'raster', source: 'waves', paint: { 'raster-opacity': 1, 'raster-fade-duration': 0 } }, first);
}
/** Close in the map leans, so the colours are laid over the country around, not over the screen. */
let near: number[][][][][] = [[], []];
function boxMask(R: number, Z: number) {
  const m = S.map, c = m.getCenter(), k = document.createElement('canvas'); k.width = k.height = Z; const g = k.getContext('2d')!, ux = Z / (2 * R), kx = 111320 * Math.cos((c.lat * Math.PI) / 180), src = m.getLayer('water') as unknown as { source: string; sourceLayer: string };
  g.fillStyle = '#fff'; g.beginPath(); g.rect(0, 0, Z, Z); g.clip(); const y0 = Math.asinh(Math.tan((c.lat * Math.PI) / 180)), ky = 6378137 * Math.cos((c.lat * Math.PI) / 180);
  // The far country's coarse outline first, then the near one's own over it.
  void src; { for (const poly of near[R > 9000 ? 0 : 1]!) { const p = new Path2D(); for (const ring of poly) { ring.forEach((z, i) => { const X = Z / 2 + (z[0]! - c.lng) * kx * ux * 1.00112, Y = Z / 2 - (Math.asinh(Math.tan((z[1]! * Math.PI) / 180)) - y0) * ky * ux; if (i) p.lineTo(X, Y); else p.moveTo(X, Y); }); p.closePath(); } g.fill(p, 'evenodd'); } }
  return k;
}
function drawNear() {
  const m = S.map, c = m.getCenter(), R = 14000, Z = 1400, k = boxMask(R, Z), low = document.createElement('canvas'); low.width = low.height = 140; const lx = low.getContext('2d')!, im = lx.createImageData(140, 140), kx = 111320 * Math.cos((c.lat * Math.PI) / 180), dx = R / kx, dy = R / 111320;
  for (let y = 0; y < 140; y++) for (let x = 0; x < 140; x++) { let f = null; for (const r of [0, 1, 2, 3, 5]) { for (const [a, b] of r ? [[r, 0], [-r, 0], [0, r], [0, -r]] : [[0, 0]]) { f = field(c.lng + ((x + a! + 0.5) / 70 - 1) * dx, c.lat - ((y + b! + 0.5) / 70 - 1) * dy, false); if (f) break; } if (f) break; } if (!f) continue; im.data.set([...rgbOf(f[0]), 255], (y * 140 + x) * 4); }
  lx.putImageData(im, 0, 0); const o = document.createElement('canvas'); o.width = o.height = Z; const g = o.getContext('2d')!; g.globalAlpha = 0.88; g.drawImage(low, 0, 0, Z, Z); g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.drawImage(k, 0, 0);
  if (m.getLayer('waves')) { m.removeLayer('waves'); m.removeSource('waves'); } const first = m.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  m.addSource('waves', { type: 'canvas', canvas: o, animate: false, coordinates: [[c.lng - dx, c.lat + dy], [c.lng + dx, c.lat + dy], [c.lng + dx, c.lat - dy], [c.lng - dx, c.lat - dy]] } as never); m.addLayer({ id: 'waves', type: 'raster', source: 'waves', paint: { 'raster-opacity': 1, 'raster-fade-duration': 0 } }, first);
}
export const three: { larger: number; t: number; flat: number; R: number; big: number; level: number; m: number[]; eye: number[]; shore?: HTMLCanvasElement; sea?: Sea; layer?: unknown } = { larger: 3, t: 0, flat: 0, R: 4500, big: 1, level: 0, m: [], eye: [] };
/** How the sea is now at the pin. */
export function seaNow(): Sea { const x = at(D.cursor)!, i = Math.max(0, Math.min(48, Math.round((D.cursor - D.m0) / 3.6e6))), c = rgbOf(x.h).map((v) => v / 255) as [number, number, number]; return { trains: x.parts.sort((a, b) => b.h - a.h).slice(0, 2).map((p) => ({ h: p.h, t: p.t, d: p.d })), hs: x.h, wind: D.at === 'lake' ? x.wind : D.wind[0]![i]! * 3.6, dir: x.d, color: c }; }
export function sea3d() {
  const m = S.map, c = m.getCenter(), R = three.R, k = boxMask(R, 1024), s = document.createElement('canvas'); s.width = s.height = 1024; const g = s.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024); g.globalCompositeOperation = 'lighter';
  const pic = (blur: number, col: string) => { const t = document.createElement('canvas'); t.width = t.height = 1024; const q = t.getContext('2d')!; q.fillStyle = '#000'; q.fillRect(0, 0, 1024, 1024); q.filter = blur ? `blur(${(blur / (2 * R)) * 1024}px)` : 'none'; q.drawImage(k, 0, 0); q.filter = 'none'; q.globalCompositeOperation = 'multiply'; q.fillStyle = col; q.fillRect(0, 0, 1024, 1024); g.drawImage(t, 0, 0); };
  pic(0, '#f00'); pic(26 * Math.min(1, R / 3000), '#0f0'); pic(150 * Math.min(1, R / 3000), '#00f'); three.shore = s; three.sea = seaNow();
  if (m.getLayer('sea-3d')) m.removeLayer('sea-3d');
  let own: ReturnType<typeof makeSea>, tex: WebGLTexture; const ox = (c.lng + 180) / 360, oy = (1 - Math.asinh(Math.tan((c.lat * Math.PI) / 180)) / Math.PI) / 2, unit = 1 / (40075016.686 * Math.cos((c.lat * Math.PI) / 180));
  m.addLayer({ id: 'sea-3d', type: 'custom', renderingMode: '3d', onAdd(_m: unknown, gl: WebGL2RenderingContext) { own = makeSea(gl, R); tex = own.tex(s); }, render(gl: WebGL2RenderingContext, o: { defaultProjectionData: { mainMatrix: ArrayLike<number>; fallbackMatrix: ArrayLike<number> }; shaderData: { define: string } }) {
    const d = o.defaultProjectionData, M = Array.from(/GLOBE/.test(o.shaderData.define) ? d.fallbackMatrix : d.mainMatrix), T = new Array(16); for (let r = 0; r < 4; r++) { T[r] = M[r]! * unit; T[4 + r] = M[4 + r]! * unit; T[8 + r] = M[8 + r]! * unit; T[12 + r] = M[12 + r]! + M[r]! * ox + M[4 + r]! * oy + M[8 + r]! * three.level * unit; }
    three.m = T; three.eye = eyeOf(T); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -40);
    const sea = three.sea!; own.draw(sea, parts(sea, three.big), tex, { m: T, eye: three.eye as [number, number, number], big: three.big, larger: three.larger, flat: three.flat, w: gl.drawingBufferWidth, h: gl.drawingBufferHeight, t: three.t, light: [-0.45, 0.4, 0.8], haze: [0.8, 0.87, 0.93] }); gl.disable(gl.POLYGON_OFFSET_FILL); } } as never, m.getStyle().layers.find((l) => l.type === 'symbol')?.id);
}
/** Crests: short curved lines across the way the waves go; longer and wider apart for a longer period, stronger for higher waves. */
export function crests(g: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const style = document.body.dataset.wstyle; if (style === 'arrows' || style === 'numbers') { others(g, w, h, style); return; }
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), step = D.at === 'lake' ? 17 : 27; g.lineCap = 'round';
  for (let y = 0; y < h + step; y += step) for (let x = 0; x < w + step; x += step) {
    const px = x + (rnd() - 0.5) * step * 0.9, py = y + (rnd() - 0.5) * step * 0.9, ph = rnd(), q = S.map.unproject([px, py]), f = field(q.lng, q.lat); if (!f) continue;
    const [H, T, d] = f, life = (ph + t) % 1, go = d + Math.PI, run = (life - 0.5) * (8 + T * 1.6), X = px + Math.sin(go) * run, Y = py - Math.cos(go) * run, len = (D.at === 'lake' ? 3 : 4) + T * (D.at === 'lake' ? 1.6 : 0.62);
    const nx = Math.cos(go), ny = Math.sin(go), bend = len * 0.22; g.globalAlpha = Math.sin(life * Math.PI) * Math.min(0.95, 0.42 + H * 0.12);
    g.strokeStyle = '#fff'; g.lineWidth = Math.min(2.4, 1.1 + H * 0.16); g.beginPath(); g.moveTo(X - nx * len, Y - ny * len); g.quadraticCurveTo(X + Math.sin(go) * bend * 2, Y - Math.cos(go) * bend * 2, X + nx * len, Y + ny * len); g.stroke();
  }
  g.globalAlpha = 1;
}
type X = NonNullable<ReturnType<typeof at>>;
const head = (t: string, m?: string) => { const h = el('div', 'card-head'); h.append(el('span', 'card-title', t)); if (m) h.append(el('span', 'card-meta', m)); return h; };
const dirBox = (d: number, color: string) => canvasBox('', 40, (g, w, h) => { g.fillStyle = color; g.beginPath(); g.roundRect(0, 0, w, h, 10); g.fill(); drawArrow(g, w / 2, h / 2, d, '#0E1B24', 10, '#fff'); });
export function renderWaveCard(c: { kind: string; title: string } & Record<string, never>): HTMLElement | null {
  const x = (c as never as { x: X }).x, card = el('div', 'card');
  if (c.kind === 'wave-list') {
    card.append(head(c.title));
    for (const p of [...x.parts].sort((a, b) => b.h - a.h)) {
      const row = el('div', 'cloud-row'), mid = el('div'), right = el('div');
      mid.append(el('span', 'cloud-name', p.name), el('span', 'cloud-high', `from ${compass(p.d)} · ${p.far ? 'from storms far away' : 'made by the wind here'}`));
      right.append(el('span', 'cloud-cover', `${f1(p.h)} m`), el('span', 'cloud-thick', `${Math.round(p.t)} s`));
      row.append(dirBox(p.d, p.far ? colorOf(x.h) : pale(x.h)), mid, right); card.append(row);
    }
    card.append(el('div', 'cloud-empty', `Together ${f1(x.h)} m, not the sum: crests rarely land on each other.`));
    return card;
  }
  if (c.kind === 'surf') {
    const k = c as never as { names: [string, number][]; cells: { color: string; say?: string }[][]; start: Date; end: Date; times: Date[]; binHours: number; cursor: Date }, L = 76, RH = 34, span = k.end.getTime() - k.start.getTime();
    card.append(head(c.title, 'm, where they break'));
    card.append(canvasBox('card-canvas', k.names.length * RH, (g, w, h) => {
      const X = (t: number) => L + ((t - k.start.getTime()) / span) * (w - L);
      g.save(); k.names.forEach(([n], r) => { g.fillStyle = css('--ink'); g.font = canvasFont(700, 12, 'body'); g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(n, 0, r * RH + RH / 2 - 1); });
      g.beginPath(); g.rect(L, 0, w - L, h); g.clip();
      k.names.forEach((_n, r) => k.times.forEach((t, i) => { const q = k.cells[r]![i]!; if (!q.color) return; const a = X(t.getTime()), b = X(t.getTime() + k.binHours * 3.6e6); g.fillStyle = q.color; g.beginPath(); g.roundRect(a + 1, r * RH + 1, b - a - 2, RH - 3, 4); g.fill(); if (b - a > 13 && q.say) { g.fillStyle = Number(q.say) > 1.6 ? '#fff' : '#0E1B24'; g.font = canvasFont(700, 12); g.textAlign = 'center'; g.fillText(String(Math.round(Number(q.say))), (a + b) / 2, r * RH + RH / 2); } }));
      const cx = X(k.cursor.getTime()); g.strokeStyle = css('--ink'); g.lineWidth = 1.5; g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, h); g.stroke(); g.restore();
    }), axis(k.start, k.end, L, 0));
    const i = Math.max(0, Math.min(48, Math.round((k.cursor.getTime() - D.m0) / 3.6e6))), sp = Math.round(D.wind[0]![i]! * 3.6), dd = D.wind[1]![i]!, f = document.createElement('div'); f.className = 'wave-facts';
    const on = Math.cos(((dd - 233) * Math.PI) / 180), say = on > 0.4 ? 'onshore, messy' : on < -0.4 ? 'offshore, clean' : 'across the beach';
    for (const [a, b] of [['Wind at the beach', `${sp} km/h ${compass(dd)}, ${say}`], ['Tide', 'from the Tide layer']] as const) { const q = el('div'); q.append(el('span', 'cloud-high', a), el('span', 'cloud-name', b)); f.append(q); }
    card.append(f); return card;
  }
  if (c.kind === 'buoy') {
    const k = c as never as { start: Date; end: Date }, v = D.sea.buoy!.v.h!, last = D.buoy[0]!;
    card.append(head(c.title, 'measured and forecast, m'));
    card.append(canvasBox('card-canvas', 120, (g, w, h) => {
      const span = k.end.getTime() - k.start.getTime(), X = (t: number) => ((t - k.start.getTime()) / span) * w, mx = 9, Y = (q: number) => h - 6 - (q / mx) * (h - 14);
      g.strokeStyle = css('--stroke'); g.lineWidth = 1; g.font = canvasFont(600, 12); g.textBaseline = 'middle';
      for (const q of [2, 4, 6, 8]) { g.beginPath(); g.moveTo(0, Y(q)); g.lineTo(w, Y(q)); g.stroke(); }
      g.strokeStyle = '#7A35A8'; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath(); v.forEach((q, i) => g.lineTo(X(D.t0 + i * 3.6e6), Y(q))); g.stroke();
      for (const [t, q] of D.buoy) { const px = X(Date.parse(t)); if (px < 0) continue; g.beginPath(); g.arc(px, Y(q), 4.5, 0, 7); g.fillStyle = css('--card'); g.fill(); g.beginPath(); g.arc(px, Y(q), 3.4, 0, 7); g.fillStyle = '#F0502A'; g.fill(); }
      for (const q of [4, 8]) { g.strokeStyle = css('--card'); g.lineWidth = 4; g.strokeText(String(q), 0, Y(q)); g.fillStyle = css('--ink-2'); g.fillText(String(q), 0, Y(q)); }
    }), axis(k.start, k.end, 0, 0));
    const key = el('div', 'wave-key'); key.innerHTML = '<i style="background:#F0502A;border-radius:9px;width:8px;height:8px"></i>Measured<i style="background:#7A35A8;width:16px;height:3px;border-radius:2px"></i>Forecast'; card.append(key, el('div', 'cloud-empty', `Last reading ${f1(last[1])} m, 8 AM. The buoy is 22 km south of the pin.`)); return card;
  }
  if (c.kind === 'lake-why') {
    card.append(head(c.title)); const g = el('div', 'sum-acts');
    for (const [a, b, u, n] of [['Wind', String(Math.round(x.wind)), 'km/h', `from ${compass(x.d)}`], ['For', String(x.hours), 'h', 'blowing steadily'], ['Over', f1(x.fetch), 'km', 'of open water']] as const) { const q = el('div', 'sum-act'), v = el('span', 'sum-act-value', b); v.append(el('span', 'sum-act-unit', ` ${u}`)); q.append(el('span', 'sum-act-label', a), v, el('span', 'sum-act-note', n)); g.append(q); }
    card.append(g); return card;
  }
  if (c.kind === 'fetch') {
    const rose = (c as never as { rose: number[] }).rose; card.append(head(c.title, 'km each way from the pin'));
    card.append(canvasBox('card-canvas', 190, (g, w, h) => {
      const cx = w / 2, cy = h / 2, mx = Math.max(...rose), R = h / 2 - 20;
      for (const q of [0.5, 1]) { g.strokeStyle = css('--stroke'); g.beginPath(); g.arc(cx, cy, R * q, 0, 7); g.stroke(); }
      rose.forEach((v, i) => { const a = ((i * 10 - 90 - 4.2) * Math.PI) / 180, b = ((i * 10 - 90 + 4.2) * Math.PI) / 180, on = Math.abs(((i * 10 - x.d + 540) % 360) - 180) <= 5; g.fillStyle = on ? css('--accent') : '#5FAEE3'; g.globalAlpha = on ? 1 : 0.55; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, Math.max(3, (v / mx) * R), a, b); g.fill(); });
      g.globalAlpha = 1; g.font = canvasFont(700, 12, 'body'); g.fillStyle = css('--ink-2'); g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const [t, a] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]] as const) g.fillText(t, cx + Math.sin((a * Math.PI) / 180) * (R + 11), cy - Math.cos((a * Math.PI) / 180) * (R + 11));
    }), el('div', 'cloud-empty', `The wind now comes over ${f1(x.fetch)} km of water. The longest way is ${Math.round(Math.max(...rose))} km.`)); return card;
  }
  return null;
}
void surf; void colorOf;

function others(g: CanvasRenderingContext2D, w: number, h: number, style: string) {
  const step = style === 'arrows' ? 34 : 58;
  for (let j = 0; j * step < h; j++) for (let i = 0; i * step < w + step; i++) {
    const X = i * step + (j % 2 ? step / 2 : 0), Y = j * step + 10, q = S.map.unproject([X, Y]), f = field(q.lng, q.lat); if (!f) continue;
    if (style === 'arrows') { drawArrow(g, X, Y, (f[2] * 180) / Math.PI, '#fff', 4 + Math.min(9, f[0])); continue; }
    g.font = "700 14px 'Archivo', sans-serif"; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(14,27,36,.6)'; g.strokeText(f1(f[0]), X, Y); g.fillStyle = '#fff'; g.fillText(f1(f[0]), X, Y);
  }
}
/** For the board that moves: where each crest starts and what it needs, over water only. */
export function seeds() {
  const { w, h } = last, x = mask.getContext('2d')!.getImageData(0, 0, mask.width, mask.height).data, out: number[][] = []; let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), step = 27;
  for (let y = 0; y < h; y += step) for (let a = 0; a < w; a += step) { const px = a + (rnd() - 0.5) * step * 0.9, py = y + (rnd() - 0.5) * step * 0.9, q = S.map.unproject([px, py]), f = field(q.lng, q.lat); if (!f || px < 0 || py < 0 || !x[(Math.round(py * 2) * mask.width + Math.round(px * 2)) * 4 + 3]) continue; out.push([Math.round(px), Math.round(py), +f[0].toFixed(1), +f[1].toFixed(1), +f[2].toFixed(2)]); }
  return out;
}

const BUOYS: [number, number, number, string][] = [[48.84, -126, 5.4, 'La Perouse Bank'], [49.34, -123.73, 1.3, 'Halibut Bank'], [49.91, -124.98, 1.2, 'Sentry Shoal'], [49.74, -127.93, 7.1, 'South Brooks'], [50.87, -129.92, 10.3, 'East Dellwood'], [51.38, -128.77, 5.4, 'West Sea Otter'], [52.42, -129.79, 4.7, 'South Hecate'], [51.83, -131.22, 7.2, 'South Moresby'], [49.02, -123.43, 0.9, 'S. Georgia Strait'], [49.3, -123.36, 0.7, 'English Bay'], [48.332, -123.179, 1.4, 'New Dungeness'], [47.351, -124.741, 4.7, 'Cape Elizabeth']];
async function buoys() {
  const { maplibregl } = await import('./map/maplibre');
  for (const [la, lo, h, n] of BUOYS) { const e = el('div', 'wave-buoy'); const c = el('b', '', f1(h)); c.style.background = colorOf(h); c.style.color = h < 1.2 ? '#0E1B24' : '#fff'; e.append(c, el('span', '', n)); new maplibregl.Marker({ element: e, anchor: 'bottom' }).setLngLat([lo, la]).addTo(S.map); }
}
