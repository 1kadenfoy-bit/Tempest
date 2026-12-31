// Area: maps
import { expect, test, type Page, openMapOptions } from './fixtures';

// 3D terrain, the compass and 3D buildings. Nothing here waits for the
// forecast: the lean and the draped layers work without it. Screenshots go to test-results/screens/3d-*.png.
//
// TEMPEST_3D_MEASURE=1 also runs the frame-time measurement for
// docs/spikes/3d-terrain.md (slow under the software GPU).

test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

type MapHandle = {
  getTerrain(): unknown;
  getPitch(): number;
  getBearing(): number;
  getZoom(): number;
  getLayer(id: string): { implementation?: Record<string, unknown> } | undefined;
  getLayoutProperty(layer: string, name: string): unknown;
  jumpTo(o: object): void;
  triggerRepaint(): void;
  isMoving(): boolean;
  loaded(): boolean;
  areTilesLoaded(): boolean;
  queryRenderedFeatures(o: object): unknown[];
  on(e: string, f: () => void): void;
  off(e: string, f: () => void): void;
  once(e: string): Promise<unknown>;
};
type Win = { tempestMap: MapHandle };
const onMap = <T>(page: Page, fn: (m: MapHandle, arg: unknown) => T, arg: unknown = null) =>
  page.evaluate(({ src, a }) => {
    const m = (window as unknown as Win).tempestMap;
    return new Function('m', 'a', `return (${src})(m, a)`)(m, a) as T;
  }, { src: fn.toString(), a: arg });

async function mapReady(page: Page) {
  await page.waitForFunction(() => (window as unknown as Win).tempestMap?.loaded() && document.body.dataset.idle === 'true', null, { timeout: 60_000 });
}
/** Waits until the map has drawn another frame. */
const nextFrame = (page: Page) => onMap(page, (m) => { const drawn = m.once('render').then(() => undefined); m.triggerRepaint(); return drawn; });
async function settle(page: Page) {
  // A jump asks for its map pieces only when the next frame is drawn; until then the map still says all are there.
  await nextFrame(page);
  await page.waitForFunction(() => {
    const m = (window as unknown as Win).tempestMap;
    return !m.isMoving() && m.areTilesLoaded();
  }, null, { timeout: 60_000 });
  await page.waitForTimeout(800);
  // And one more frame, so what was just loaded is drawn.
  await nextFrame(page);
}
// The open map panel (a closing one can still be in the page for a moment).
const mapPanel = (page: Page) => page.locator('.panel[data-open="true"][aria-label="Map options"]');
/** Press a button in the map panel, then close it. */
async function toggle(page: Page, name: string) {
  await openMapOptions(page);
  const panel = mapPanel(page);
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name, exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}

// The 2D and 3D switch is gone, and the map leans with the zoom (Kaden, Dec 23 2026: the map is always in 3D, like the mockup). This test
// used to press the switch. On a machine without a graphics chip the map stays flat; `?3d` draws it in 3D there.
test('always 3D: the map leans, the compass turns it north up, and leans it back from straight down', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34&3d');
  await mapReady(page);

  await expect(page.locator('body')).toHaveAttribute('data-terrain3d', 'true');
  expect(await onMap(page, (m) => m.getTerrain())).not.toBeNull();
  await openMapOptions(page);
  const panel = mapPanel(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: /^(2D|3D terrain)$/ })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: '3D buildings' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // Closer in the map leans more; the lean asked for outright is kept.
  await onMap(page, (m) => m.jumpTo({ center: [-122.96, 49.37], zoom: 11.6, bearing: 35 }));
  await settle(page);
  expect(await onMap(page, (m) => m.getPitch())).toBeGreaterThan(30);
  // A reference picture only (no check reads it). Under GitHub's software GPU
  // one tilted frame takes about a minute, which pushed this test past its
  // limit; it is taken everywhere else.
  if (!process.env.CI) await page.screenshot({ path: 'test-results/screens/3d-terrain.png' });

  // The compass turns the map north up and is then gone (Kaden, Dec 24 2026: fewer buttons on the map). Until then it
  // stayed, and a second press looked straight down. Straight down, it is there to lean the map back.
  const compass = page.locator('#reset-view');
  await expect(compass).toHaveAttribute('aria-label', 'Turn north up');
  await compass.click();
  await page.waitForFunction(() => { const m = (window as unknown as Win).tempestMap; return m.getBearing() === 0 && m.getPitch() > 30; });
  await expect(compass).toBeHidden();
  await onMap(page, (m) => m.jumpTo({ pitch: 0 }));
  await expect(compass).toHaveAttribute('aria-label', 'Lean the map back');
  await compass.click();
  await page.waitForFunction(() => (window as unknown as Win).tempestMap.getPitch() > 30);
  expect(errors).toEqual([]);
});

test('without a graphics chip the map stays flat, and the rest of the app is the same', async ({ page }) => {
  await page.goto('/?insets=47,34');
  await mapReady(page);
  await expect(page.locator('body')).toHaveAttribute('data-terrain3d', 'false');
  expect(await onMap(page, (m) => m.getTerrain())).toBeNull();
  await expect(page.locator('#reset-view')).toBeHidden();
  await expect(page.locator('#layer-button')).toBeVisible();
});

test('3D buildings: downtown Vancouver, raised by height', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34&3d');
  await mapReady(page);
  // On from the start, and the switch hides and shows them (Kaden, Dec 24 2026: "cities need to be improved"; Maps rule 50).
  // Until then they were off, and this test switched them on.
  const shown = () => onMap(page, (m) => Boolean(m.getLayer('buildings-3d')) && m.getLayoutProperty('buildings-3d', 'visibility') !== 'none');
  expect(await shown()).toBe(true);
  await toggle(page, '3D buildings');
  expect(await shown()).toBe(false);
  await toggle(page, '3D buildings');
  expect(await shown()).toBe(true);
  await onMap(page, (m) => m.jumpTo({ center: [-123.1195, 49.2835], zoom: 15.5, pitch: 60, bearing: -30 }));
  await settle(page);
  // From zoom 15 the walls, which have windows, are a layer of their own (Kaden, Dec 24 2026: more real buildings, with windows).
  const n = await onMap(page, (m) => m.queryRenderedFeatures({ layers: ['buildings-walls'] }).length);
  expect(n).toBeGreaterThan(20);
  await page.screenshot({ path: 'test-results/screens/3d-buildings.png' });
  // Also from much further out (Kaden, Dec 22 2026: "make them visible at a higher height"; they began at zoom 14).
  await onMap(page, (m) => m.jumpTo({ center: [-123.1195, 49.2835], zoom: 12, pitch: 60 }));
  await settle(page);
  expect(await onMap(page, (m) => m.queryRenderedFeatures({ layers: ['buildings-3d'] }).length)).toBeGreaterThan(20);
  // In winter the roofs are white with the ground (Kaden, Dec 27 2026: "Like a snowy room dry roof or dry roof"; Maps rule 72).
  await openMapOptions(page);
  await mapPanel(page).getByRole('button', { name: 'Winter', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-roof-snow', '1');
  expect(errors).toEqual([]);
});

test('report: temperature fill on 3D terrain, and frame times', async ({ page }) => {
  // Needs the forecast (map files; no point API), so only on request.
  test.skip(!process.env.TEMPEST_3D_MEASURE, 'report and measurement only on request');
  test.setTimeout(900_000);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('tempest.prefs.v1', JSON.stringify({ layer: 'temperature' }));
  });
  await page.goto('/?insets=47,34&3d');
  await mapReady(page);
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 300_000 });
  const results: Record<string, unknown> = {};
  await onMap(page, (m) => m.jumpTo({ center: [-122.96, 49.37], zoom: 11.6 }));
  await settle(page);
  results['straight down, turning'] = await measureAt(page, 'turn', 0);
  results['straight down, fill changing'] = await measureAt(page, 'fill', 0);
  results['3D 55°, turning'] = await measureAt(page, 'turn', 55);
  results['3D 55°, fill changing'] = await measureAt(page, 'fill', 55);

  // The picture: north from above Seymour towards the Sea to Sky peaks.
  await onMap(page, (m) => m.jumpTo({ center: [-123.0, 49.47], zoom: 10.7, pitch: 60, bearing: -15 }));
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => document.body.dataset.idle === 'true', null, { timeout: 120_000 });
  await settle(page);
  await page.waitForTimeout(4000);
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/3d-terrain-fill.png' });

  // Without a fill.
  await onMap(page, (m) => { (m.getLayer('temperature-grid')!.implementation as { visible: boolean }).visible = false; });
  results['3D 55°, no fill, turning'] = await measureAt(page, 'turn', 55);
  console.log(`3D-MEASURE ${JSON.stringify(results)}`);
});

/**
 * Frames while the camera turns (every frame redrawn), or while the fill
 * itself changes every frame (draped tiles redrawn, as during a time change):
 * wall time between frames, and draped-tile draws per frame.
 */
function measureAt(page: Page, mode: string, pitch: number) {
  return onMap(page, async (m, a) => {
    type Draw = (gl: WebGL2RenderingContext, ...rest: unknown[]) => void;
    const fill = m.getLayer('temperature-grid')!.implementation as unknown as Record<string, Draw> & { drape: { changed(map: unknown): void } };
    const o = a as { mode: string; pitch: number };
    // Each fill draw, timed to completion: a one-pixel read before and after
    // waits for the GPU (gl.finish alone does not in Chromium).
    const px = new Uint8Array(4);
    const sync = (gl: WebGL2RenderingContext) => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const calls: Record<string, number[]> = { render: [], renderToTerrainTile: [] };
    let frameFill = 0;
    let frameTiles = 0;
    const origs: Record<string, Draw> = {};
    for (const name of ['render', 'renderToTerrainTile']) {
      const orig = fill[name]!;
      origs[name] = orig;
      fill[name] = function (this: unknown, gl: WebGL2RenderingContext, ...rest: unknown[]) {
        sync(gl);
        const t0 = performance.now();
        orig.call(this, gl, ...rest);
        sync(gl);
        const ms = performance.now() - t0;
        calls[name]!.push(ms);
        frameFill += ms;
        if (name === 'renderToTerrainTile') frameTiles++;
      };
    }
    const frames: number[] = [];
    const fillMs: number[] = [];
    const tiles: number[] = [];
    let last = performance.now();
    let i = 0;
    const N = 25;
    await new Promise<void>((done) => {
      const step = () => {
        const t = performance.now();
        if (i > 0) { frames.push(t - last); fillMs.push(frameFill); tiles.push(frameTiles); }
        last = t; frameFill = 0; frameTiles = 0;
        if (++i > N) { m.off('render', step); done(); return; }
        if (o.mode === 'turn') m.jumpTo({ center: [-122.96, 49.37], zoom: 11.6, pitch: o.pitch, bearing: i * 2 });
        else fill.drape.changed(m);
      };
      m.on('render', step);
      m.jumpTo({ center: [-122.96, 49.37], zoom: 11.6, pitch: o.pitch, bearing: 0 });
    });
    for (const name in origs) fill[name] = origs[name]!;
    const med = (x: number[]) => { if (!x.length) return null; const y = [...x].sort((p, q) => p - q); return Math.round(y[y.length >> 1]! * 10) / 10; };
    const mean = (x: number[]) => Math.round((x.reduce((p, q) => p + q, 0) / Math.max(1, x.length)) * 10) / 10;
    return {
      frameMsMedian: med(frames),
      fillMsPerFrameMean: mean(fillMs),
      flatDrawMsMedian: med(calls.render!),
      tileDrawMsMedian: med(calls.renderToTerrainTile!),
      tileDrawsPerFrameMean: mean(tiles),
    };
  }, { mode, pitch });
}

// The sun on the whole globe (Maps rules 26 and 27, globe task 7, Dec 4). Zoomed out,
// the night follows each place's own sun: the night picture is on, dark where it is
// night and clear where it is day. Close in, the even wash of the middle of the
// screen is as before. The recorded weather's clock is 07:00 UTC: night in BC,
// day in India.
test('sun on the globe: the night side darkens zoomed out; close in the wash is as before', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34&map=sun:on');
  await mapReady(page);

  // Close in (zoom 11): the even night wash, and no night picture.
  await expect.poll(() => onMap(page, (m) => (m as unknown as { getPaintProperty(l: string, p: string): number }).getPaintProperty('sun-night', 'background-opacity'))).toBeGreaterThan(0.3);
  expect(await onMap(page, (m) => (m as unknown as { getLayer(id: string): { maxzoom?: number } }).getLayer('sun-night-globe')?.maxzoom)).toBe(8);

  // Zoomed out to the globe: the night picture, worked out for the whole world.
  await onMap(page, (m) => m.jumpTo({ center: [-60, 35], zoom: 1.5, pitch: 0, bearing: 0 }));
  await settle(page);
  type Src = { image?: HTMLCanvasElement | null };
  const read = () => onMap(page, (m, places) => {
    const src = (m as unknown as { getSource(id: string): Src }).getSource('sun-night-globe');
    const img = src?.image;
    if (!img || !('getContext' in img)) return null;
    const g = img.getContext('2d')!;
    // A place's cell on the flat (Web Mercator) world the picture covers.
    return (places as [number, number][]).map(([lng, lat]) => {
      const s = Math.sin((lat * Math.PI) / 180);
      const x = Math.floor(((lng + 180) / 360) * img.width);
      const y = Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * img.height);
      return g.getImageData(x, y, 1, 1).data[3];
    });
  }, [[-123.1, 49.3], [77.2, 28.6]]);
  await expect.poll(read).not.toBeNull();
  const [vancouver, delhi] = (await read())!;
  expect(vancouver).toBe(255); // night
  expect(delhi).toBe(0); // day
  expect(await onMap(page, (m) => (m as unknown as { getLayoutProperty(l: string, p: string): string }).getLayoutProperty('sun-night-globe', 'visibility'))).toBe('visible');
  await page.screenshot({ path: 'test-results/screens/3d-globe-night.png' });

  // The sun switch off: no night anywhere.
  await openMapOptions(page);
  await expect(mapPanel(page)).toBeVisible();
  await page.click('#sun-switch');
  await page.keyboard.press('Escape');
  await expect(mapPanel(page)).toBeHidden();
  expect(await onMap(page, (m) => (m as unknown as { getLayoutProperty(l: string, p: string): string }).getLayoutProperty('sun-night-globe', 'visibility'))).toBe('none');
  expect(errors).toEqual([]);
});
