// The climb, time and highest point of every hike, from the same terrain and by
// the same rules as the app (core/routes/route.ts), so the list and the trip page agree.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import { hoursAlong, routeSamples, totals } from '../../core/routes/route.ts';

const run = promisify(execFile);
/** The terrain's zoom: about 12 m a pixel in the south. */
const Z = 12, SIZE = 512, N = 2 ** Z;
const STEP_M = 25;
const px = (lng) => ((lng + 180) / 360) * N * SIZE;
const py = (lat) => { const r = lat * Math.PI / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N * SIZE; };

/** Fetches map pieces, a few dozen to a curl, two at a time: a polite pace for a free server. Missing ones are kept as empty files. */
export async function fetchAll(keys, dir, log) {
  mkdirSync(dir, { recursive: true });
  const want = keys.filter((k) => !existsSync(`${dir}/${k}.webp`));
  log(`${keys.length} terrain pieces, ${want.length} to fetch`);
  const lots = []; for (let i = 0; i < want.length; i += 60) lots.push(want.slice(i, i + 60));
  let done = 0;
  await Promise.all([0, 1].map(async () => {
    for (let lot; (lot = lots.pop());) {
      const args = ['-sS', '--retry', '3', '--retry-all-errors', '-m', '240', '-Z', '--parallel-max', '6', '-w', '%{http_code} %{filename_effective}\\n'];
      for (const k of lot) args.push('-o', `${dir}/${k}.part`, `https://tiles.mapterhorn.com/${k.replaceAll('_', '/')}.webp`);
      const { stdout } = await run('curl', args, { maxBuffer: 1 << 24 });
      for (const l of stdout.trim().split('\n')) {
        const [code, file] = l.split(' '), to = file.replace('.part', '.webp');
        if (code === '200') writeFileSync(to, readFileSync(file)); else if (code === '404' || code === '204') writeFileSync(to, ''); else throw new Error(`terrain: ${code} ${file}`);
        await run('rm', ['-f', file]);
      }
      done += lot.length; if (done % 1200 < 60) log(`${done} of ${want.length} pieces`);
    }
  }));
}

/** Pieces decoded in the browser: heights in metres, a few hundred kept. */
async function reader(dir) {
  const browser = await chromium.launch(), page = await browser.newPage(), kept = new Map();
  async function get(k) {
    if (kept.has(k)) { const v = kept.get(k); kept.delete(k); kept.set(k, v); return v; }
    const b = existsSync(`${dir}/${k}.webp`) ? readFileSync(`${dir}/${k}.webp`) : Buffer.alloc(0);
    let h = null;
    if (b.length) {
      const s = await page.evaluate(async (b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const bmp = await globalThis.createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
        const cv = new globalThis.OffscreenCanvas(bmp.width, bmp.height), ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(bmp, 0, 0);
        const p = ctx.getImageData(0, 0, bmp.width, bmp.height).data, rgb = new Uint8Array(bmp.width * bmp.height * 3);
        for (let i = 0; i < rgb.length / 3; i++) { rgb[3 * i] = p[4 * i]; rgb[3 * i + 1] = p[4 * i + 1]; rgb[3 * i + 2] = p[4 * i + 2]; }
        let out = ''; for (let i = 0; i < rgb.length; i += 32766) out += btoa(String.fromCharCode(...rgb.subarray(i, i + 32766)));
        return out;
      }, b.toString('base64'));
      const r = Buffer.from(s, 'base64');
      h = new Float32Array(r.length / 3);
      for (let i = 0; i < h.length; i++) h[i] = r[3 * i] * 256 + r[3 * i + 1] + r[3 * i + 2] / 256 - 32768;
    }
    kept.set(k, h);
    if (kept.size > 400) kept.delete(kept.keys().next().value);
    return h;
  }
  return { get, close: () => browser.close() };
}

/** The pieces a line needs, its slopes' 30 m either side included. */
export function piecesOf(line) {
  const out = new Set(), P = 4;
  for (let i = 0; i < line.length; i++) {
    const a = line[i], b = line[i + 1] ?? a, x0 = px(a[0]), y0 = py(a[1]), x1 = px(b[0]), y1 = py(b[1]);
    const k = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 200));
    for (let j = 0; j <= k; j++) { const x = x0 + (x1 - x0) * j / k, y = y0 + (y1 - y0) * j / k; for (const dx of [-P, P]) for (const dy of [-P, P]) out.add(`${Z}_${Math.floor((x + dx) / SIZE)}_${Math.floor((y + dy) / SIZE)}`); }
  }
  return out;
}

/** Sets climb (the whole trip), hours at a moderate pace, highest and start height on each hike. */
export async function climbs(hikes, dir, log) {
  const need = hikes.map((h) => [...piecesOf(h.line)]);
  await fetchAll([...new Set(need.flat())], dir, log);
  // Neighbours one after the other, so a piece is decoded once; in three parts at a time.
  const order = hikes.map((_, i) => i).sort((a, b) => (need[a][0] < need[b][0] ? -1 : 1));
  let n = 0;
  const part = Math.ceil(order.length / 3);
  await Promise.all([0, 1, 2].map(async (k) => {
    const R = await reader(dir);
    for (const i of order.slice(k * part, (k + 1) * part)) {
      const h = hikes[i], got = new Map();
      for (const k of need[i]) got.set(k, await R.get(k));
      if ([...got.values()].some((x) => !x)) continue;
      const pixel = (x, y) => { const v = got.get(`${Z}_${Math.floor(x / SIZE)}_${Math.floor(y / SIZE)}`); return v ? v[(((y % SIZE) + SIZE) % SIZE | 0) * SIZE + (x % SIZE | 0)] : NaN; };
      const heightAt = (lng, lat) => {
        const x = px(lng) - 0.5, y = py(lat) - 0.5, fx = x - Math.floor(x), fy = y - Math.floor(y);
        const q = [pixel(x, y), pixel(x + 1, y), pixel(x, y + 1), pixel(x + 1, y + 1)];
        return (q[0] * (1 - fx) + q[1] * fx) * (1 - fy) + (q[2] * (1 - fx) + q[3] * fx) * fy;
      };
      const { samples } = routeSamples(h.line, heightAt, STEP_M, false, true, h.shape), t = totals(samples);
      if (!Number.isFinite(t.up)) continue;
      h.climb = Math.round(t.up); h.high = Math.round(t.hi); h.hours = +hoursAlong(samples, 'hike', 'moderate').at(-1).toFixed(2);
      if (++n % 5000 === 0) log(`${n} of ${hikes.length} measured`);
    }
    await R.close();
  }));
  log(`${n} of ${hikes.length} hikes measured`);
}
