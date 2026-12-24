// Area: weather, effects
import type { Page } from '@playwright/test';
import { expect, pickLayer, test, openMapOptions } from './fixtures';
import { YOU, dragChart, jump, settled, steady } from './readings';

// The weather's own drawing on MapLibre's globe (docs/tasks/globe.md, task 3).
// The globe is on since task 5 (Maps rule 25); the hidden `?flat`
// switch draws the flat map to compare. Each check opens the same view
// on the flat map and on the globe, hides the base map so the weather colours
// are all that is drawn, and reads the colours at the same places on the
// ground (found with the map's own project(), which knows the globe). A
// colour in the wrong place, or none, differs from the flat map's there.
//
// The globe is fully round up to zoom 10 and turns into the flat map between
// zoom 10 and 11 (app/map/globe.ts, since Dec 4: the app's opening view, zoom
// 11, is flat, for speed). Zoomed in on the ball is zoom 10; zoom 10.5 is half
// way. (Until Dec 4 these were zoom 11 and 11.5, MapLibre's own globe; the
// boxes were halved in size with them, so they cover the same screen.)

test.use({ geolocation: YOU, permissions: ['geolocation'] });

type RGB = [number, number, number];
type Win = { tempestMap: import('maplibre-gl').Map };
interface View { center: [number, number]; zoom: number; pitch?: number }
interface Shot { readout: string | undefined; note: string | undefined; colours: (RGB | null)[]; bare: (RGB | null)[] }

/** Places on the ground: a lattice of n × n over a box (west, south, east, north). */
function lattice(box: [number, number, number, number], n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    out.push([box[0] + ((i + 0.5) / n) * (box[2] - box[0]), box[1] + ((j + 0.5) / n) * (box[3] - box[1])]);
  }
  return out;
}

/** The mean colour of 3 × 3 screen pixels at each place (null when off screen or off the ball). */
async function coloursAt(page: Page, places: [number, number][]): Promise<(RGB | null)[]> {
  await page.evaluate(() => new Promise<void>((resolve) => {
    const m = (window as unknown as Win).tempestMap;
    m.once('idle', () => resolve());
    m.triggerRepaint();
  }));
  const shot = await page.screenshot();
  if (process.env.GLOBE_SHOTS) (await import('node:fs')).writeFileSync(`${process.env.GLOBE_SHOTS}/${Date.now()}.png`, shot);
  const png = shot.toString('base64');
  return page.evaluate(async ({ png, places }) => {
    const m = (window as unknown as Win).tempestMap;
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    const canvas = m.getCanvas().getBoundingClientRect();
    // The picture may be sharper than the screen (device pixels).
    const k = c.width / window.innerWidth;
    return places.map(([lng, lat]) => {
      const p = m.project([lng, lat]);
      const x = Math.round((canvas.left + p.x) * k), y = Math.round((canvas.top + p.y) * k);
      if (x < 4 || y < 4 || x > c.width - 5 || y > c.height - 5) return null;
      // Behind the ball: project() still answers, but the place is not on screen.
      const back = m.unproject([p.x, p.y]);
      if (Math.abs(back.lng - lng) > 0.05 || Math.abs(back.lat - lat) > 0.05) return null;
      const sum: [number, number, number] = [0, 0, 0];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const o = ((y + dy) * c.width + (x + dx)) * 4;
        sum[0] += data[o]!; sum[1] += data[o + 1]!; sum[2] += data[o + 2]!;
      }
      return sum.map((v) => Math.round(v / 9)) as [number, number, number];
    });
  }, { png, places });
}

/**
 * A checkerboard of rain over a box: squares of `cols` × `rows`, rain in
 * every other one (6 mm/h, snow in the north half), none in the rest. Painted
 * straight into the precipitation layer, so the drawing is checked against a
 * known value at a known place whatever the recorded weather holds there.
 */
interface Checker { box: [number, number, number, number]; cols: number; rows: number }
const wet = (c: Checker, i: number, j: number) => (i + j) % 2 === 0;
/** Each square's middle, west to east, then south to north. */
const squares = (c: Checker): [number, number][] => Array.from({ length: c.cols * c.rows }, (_, k) => {
  const i = k % c.cols, j = Math.floor(k / c.cols);
  return [c.box[0] + ((i + 0.5) / c.cols) * (c.box[2] - c.box[0]), c.box[1] + ((j + 0.5) / c.rows) * (c.box[3] - c.box[1])] as [number, number];
});

async function paintChecker(page: Page, c: Checker) {
  const data: number[] = [];
  for (let j = 0; j < c.rows; j++) for (let i = 0; i < c.cols; i++) {
    // Kaden, Dec 15 2026 (Round 6): precipitation colours became smooth, and smooth snow at 4 mm/h is a deep violet
    // only just apart from the dark map; the checker paints 6 mm/h, where every ramp ends on its brightest colour.
    const rate = wet(c, i, j) ? 6 : 0;
    data.push(rate, j >= c.rows / 2 ? rate : 0);
  }
  await page.evaluate(({ c, data }) => {
    type Fill = { setShare(f: null): void; setFields(f: object[]): void };
    const layer = (window as unknown as Win).tempestMap.getLayer('precip-grid') as unknown as { implementation: Fill };
    layer.implementation.setShare(null);
    layer.implementation.setFields([{ gridKey: 'checker', bbox: c.box, nx: c.cols, ny: c.rows, data: new Float32Array(data) }]);
    // The app's own drawing of this view can still land after the map says it is ready (on the ball it came seconds
    // later, Dec 24 2026) and would wipe the squares: from here on the layer keeps them.
    layer.implementation.setShare = () => undefined;
    layer.implementation.setFields = () => undefined;
  }, { c, data });
  // The step's fade (a fifth of a second) ends before the pictures are taken.
  await page.waitForTimeout(500);
}

/**
 * Open the app (flat or on the globe), show a layer at a view, and read the
 * pin's value and the colours at `places`: with only the weather drawn, and
 * with nothing drawn (the bare background), so a test knows where the
 * weather has colour.
 */
async function shoot(page: Page, o: { globe: boolean; layer: string; view: View; places: [number, number][]; ahead?: number; terrain?: boolean; checker?: Checker }): Promise<Shot> {
  // The globe is on for everyone since task 5 (Maps rule 25); `?flat` draws the flat map to compare.
  // `?3d` draws the ground in 3D on a machine without a graphics chip (Kaden, Dec 23 2026: the map is always in 3D, like the mockup).
  await page.goto(`/?insets=47,34${o.globe ? '' : '&flat'}${o.terrain ? '&3d' : ''}`);
  await settled(page);
  // The globe's projection blends 'vertical-perspective' (the ball) into 'mercator' (flat).
  const projection = await page.evaluate(() => JSON.stringify((window as unknown as Win).tempestMap.getProjection()?.type ?? 'mercator'));
  expect(projection.includes('vertical-perspective'), `the projection ${projection}`).toBe(o.globe);
  await expect(page.locator('body')).toHaveAttribute('data-terrain3d', String(Boolean(o.terrain)));
  // Read through the field of view the limit below (WET) was measured with. Since Dec 23 2026 the ground in 3D is seen
  // through a wider one (Kaden: "make the map like the mock up"). Measured in both on Dec 24, the squares sit within 1 to
  // 2 px of their places either way; the blur in a dry square's middle is 74 at most here and up to 78 in the wider one.
  if (o.terrain) await page.evaluate(() => (window as unknown as Win).tempestMap.setVerticalFieldOfView(36.87));
  if (o.layer !== 'Precipitation') await pickLayer(page, o.layer);
  // Ahead in time first, then the view: the order e2e/consistency.spec.ts takes, so the recorded weather holds it.
  if (o.ahead) await dragChart(page, o.ahead);
  await jump(page, { pitch: 0, bearing: 0, ...o.view });
  await page.waitForTimeout(300);
  await settled(page);
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 90_000 });
  const read = await steady(page);
  if (o.checker) await paintChecker(page, o.checker);
  // Only the weather: every base map layer hidden (the background stays), and the page's controls.
  await page.addStyleTag({ content: 'body * { visibility: hidden !important; } #map, #map canvas { visibility: visible !important; }' });
  const fills = ['precip-grid', 'temperature-grid', 'wind-grid'];
  await page.evaluate((fills) => {
    const m = (window as unknown as Win).tempestMap;
    // Over the grey the ground had until Dec 23 2026. Kaden's natural ground ("make the map like the mock up")
    // is bluer, too near the snow's violet to tell wet from dry by the same measure (WET, below).
    m.setPaintProperty('background', 'background-color', '#494949');
    for (const l of m.getStyle().layers) if (l.type !== 'background' && !fills.includes(l.id)) m.setLayoutProperty(l.id, 'visibility', 'none');
  }, fills);
  const colours = await coloursAt(page, o.places);
  await page.evaluate((fills) => {
    const m = (window as unknown as Win).tempestMap;
    for (const id of fills) m.setLayoutProperty(id, 'visibility', 'none');
  }, fills);
  const bare = await coloursAt(page, o.places);
  return { readout: read.readout, note: read.note, colours, bare };
}

const far = (a: RGB, b: RGB) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/**
 * The globe's colours sit where the flat map's do: at each place the flat map
 * colours, the globe colours it too, within `tolerance` per channel. At least
 * `atLeast` places must have colour, so the check is never empty.
 */
function compare(flat: Shot, globe: Shot, atLeast: number, tolerance: number) {
  expect(globe.readout, 'the same value under the pin').toBe(flat.readout);
  expect(globe.note, 'the same hour').toBe(flat.note);
  const coloured: number[] = [];
  flat.colours.forEach((c, i) => {
    const b = flat.bare[i];
    if (c && b && far(c, b) > 12 && globe.colours[i] && globe.bare[i]) coloured.push(i);
  });
  expect(coloured.length, 'places the weather colours, on both maps').toBeGreaterThanOrEqual(atLeast);
  const misses = coloured.filter((i) => far(flat.colours[i]!, globe.colours[i]!) > tolerance);
  const detail = misses.map((i) => `${i}: flat ${flat.colours[i]!.join()} globe ${globe.colours[i]!.join()}`).join('\n');
  // A few places may sit on a sharp edge (a coast, a cliff's temperature): almost all must match.
  expect(misses.length, `places coloured differently on the globe:\n${detail}`).toBeLessThanOrEqual(Math.floor(coloured.length * 0.1));
}

const pinBox = (dLng: number, dLat: number): [number, number, number, number] => [YOU.longitude - dLng, YOU.latitude - dLat, YOU.longitude + dLng, YOU.latitude + dLat];

/** Far out (the whole ball shows at zoom 2; zoom 4.6 shows BC), and close in on the pin. */
const OUT: View = { center: [-124, 53.5], zoom: 4.6 };
const OUT_CHECKER: Checker = { box: [-133.5, 49, -115.5, 59], cols: 12, rows: 10 };
const BALL: View = { center: [-124, 53.5], zoom: 2.5 };
const BALL_CHECKER: Checker = { box: [-136, 48, -112, 60], cols: 6, rows: 4 };
const IN: View = { center: [YOU.longitude, YOU.latitude], zoom: 10 };
const IN_CHECKER: Checker = { box: pinBox(0.12, 0.07), cols: 8, rows: 6 };

/**
 * The checkerboard sits where it should on both maps: rain in the wet
 * squares' middles and none in the dry ones, and the globe's colour in each
 * square matches the flat map's.
 */
const WET = 75;
function checkChecker(c: Checker, flat: Shot, globe: Shot, atLeast: number) {
  expect(globe.readout, 'the same value under the pin').toBe(flat.readout);
  let seen = 0;
  const wrong: string[] = [];
  squares(c).forEach((_, k) => {
    const i = k % c.cols, j = Math.floor(k / c.cols);
    const [fc, fb, gc, gb] = [flat.colours[k], flat.bare[k], globe.colours[k], globe.bare[k]];
    if (!fc || !fb || !gc || !gb) return;
    seen++;
    const w = wet(c, i, j);
    // Wet is more than 75 levels from the bare map (24 until Dec 15, 2026). Kaden's Classic radar colours
    // (that day) make the lightest steps bright, so the blend a few px into a dry square's middle, which the
    // old ramp's near-background low end hid, now reads up to about 60 levels (most on the globe, at the
    // snow rows' edge); a wet square reads 90 or more. 75 sits between the two.
    if (w !== far(fc, fb) > WET) wrong.push(`square ${i},${j}: flat ${w ? 'dry' : 'wet'}`);
    if (w !== far(gc, gb) > WET) wrong.push(`square ${i},${j}: globe ${w ? 'dry' : 'wet'} (${gc.join()} over ${gb.join()})`);
    if (w && far(fc, gc) > 16) wrong.push(`square ${i},${j}: flat ${fc.join()}, globe ${gc.join()}`);
  });
  expect(seen, 'squares on screen on both maps').toBeGreaterThanOrEqual(atLeast);
  expect(wrong, 'squares drawn in the wrong place').toEqual([]);
}

test('globe, 2D: temperature zoomed in sits where the flat map puts it, on the ball and half way', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const places = lattice(pinBox(0.1, 0.06), 7);
  for (const zoom of [10, 10.5]) {
    const view: View = { center: [YOU.longitude, YOU.latitude], zoom };
    const flat = await shoot(page, { globe: false, layer: 'Temperature', view, places });
    const globe = await shoot(page, { globe: true, layer: 'Temperature', view, places });
    expect(flat.readout, 'a temperature under the pin').toMatch(/°/);
    compare(flat, globe, 30, 24);
  }
  expect(errors).toEqual([]);
});

test('globe, 2D: a checkerboard of rain zoomed out to the ball sits on its squares', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const places = squares(OUT_CHECKER);
  const flat = await shoot(page, { globe: false, layer: 'Precipitation', view: OUT, places, checker: OUT_CHECKER });
  const globe = await shoot(page, { globe: true, layer: 'Precipitation', view: OUT, places, checker: OUT_CHECKER });
  checkChecker(OUT_CHECKER, flat, globe, 60);
  // Out to the whole ball, with bigger squares: they still sit on their places (the flat map cannot zoom out this far).
  const ball = await shoot(page, { globe: true, layer: 'Precipitation', view: BALL, places: squares(BALL_CHECKER), checker: BALL_CHECKER });
  let seen = 0;
  squares(BALL_CHECKER).forEach((_, k) => {
    const i = k % BALL_CHECKER.cols, j = Math.floor(k / BALL_CHECKER.cols);
    const [c, b] = [ball.colours[k], ball.bare[k]];
    if (!c || !b) return;
    seen++;
    expect(far(c, b) > WET, `square ${i},${j} on the ball`).toBe(wet(BALL_CHECKER, i, j));
  });
  expect(seen, 'squares on the ball').toBeGreaterThanOrEqual(20);
  expect(errors).toEqual([]);
});

test('globe, 3D: colours draped over the terrain follow the ball, zoomed in and out', async ({ page }) => {
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const [view, checker, atLeast] of [[IN, IN_CHECKER, 30], [OUT, OUT_CHECKER, 60]] as const) {
    const places = squares(checker);
    const flat = await shoot(page, { globe: false, layer: 'Precipitation', view, places, checker, terrain: true });
    const globe = await shoot(page, { globe: true, layer: 'Precipitation', view, places, checker, terrain: true });
    checkChecker(checker, flat, globe, atLeast);
  }
  expect(errors).toEqual([]);
});

test('globe: the wind streaks and the clouds draw on the ball', async ({ page }) => {
  // About 2 minutes on the build machine, twice that on GitHub's.
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34&globe');
  await settled(page);
  // Clouds on (map panel), then the Wind layer, which turns the streaks on by itself (Effects rule 6).
  await openMapOptions(page);
  const panel = page.locator('.panel[data-open="true"][aria-label="Map options"]');
  await panel.getByRole('button', { name: 'Clouds', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await pickLayer(page, 'Wind');
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 90_000 });
  type Running = { setRunning(on: boolean): void };
  type Streaks = { tempestWind: Running & { frames: number; setVisible(on: boolean): void; setLook(l: object): void } };
  const frames = () => page.evaluate(() => (window as unknown as Streaks).tempestWind.frames);
  // Changed Dec 22, 2026 (Kaden: the clouds are the forecast's): the clouds no longer drift, so only the streaks are stopped. e2e/clouds.spec.ts checks the clouds on the ball.
  /** Stop or start the streaks moving, so the two pictures differ only by the streaks (and no frame is drawn while they are taken). */
  const still = (on: boolean) => page.evaluate((stop) => {
    (window as unknown as Streaks).tempestWind.setRunning(!stop);
  }, on);
  /**
   * Shows or hides the streaks, and waits until the map has drawn a frame
   * since (at least `ms`). The map's frames wait for the graphics chip since
   * Dec 11 (app/map/frame-pace.ts): on GitHub's software drawing, busy after
   * the tests before, that frame sometimes came after a fixed 0.8 s, and both
   * pictures still showed the streaks (main's runs, Dec 11).
   */
  const showStreaks = (on: boolean, ms: number) => page.evaluate(([show, wait]) => new Promise<void>((done) => {
    const w = (window as unknown as Streaks).tempestWind;
    const map = (window as unknown as { tempestMap: { once(e: string, f: () => void): void } }).tempestMap;
    let drawn = false, waited = false;
    const check = () => { if (drawn && waited) done(); };
    map.once('render', () => requestAnimationFrame(() => { drawn = true; check(); }));
    setTimeout(() => { waited = true; check(); }, wait);
    w.setVisible(show);
  }), [on, ms] as const);
  // Zoomed in on the ball, then far out: the streaks keep moving, and they are drawn on screen.
  for (const view of [IN, { center: [-123, 50], zoom: 3 }]) {
    await jump(page, view);
    const a = await frames();
    await expect.poll(async () => (await frames()) - a, { timeout: 60_000 }).toBeGreaterThan(10);
    // Bold streaks for the picture: with the streaks hidden, the map in view changes.
    await page.evaluate(() => (window as unknown as Streaks).tempestWind.setLook({ brightness: 1, widthPx: 6 }));
    await page.waitForTimeout(1500);
    await still(true);
    await page.waitForTimeout(800);
    const box = { x: 20, y: 140, width: 280, height: 280 };
    const on = await page.screenshot({ clip: box });
    await showStreaks(false, 800);
    const off = await page.screenshot({ clip: box });
    await page.evaluate(() => (window as unknown as Streaks).tempestWind.setVisible(true));
    await still(false);
    expect(on.equals(off), `streaks drawn at ${JSON.stringify(view)}`).toBe(false);
  }
  expect(errors).toEqual([]);
});
