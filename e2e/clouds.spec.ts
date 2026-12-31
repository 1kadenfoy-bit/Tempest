// Area: weather
// The Clouds layer (Kaden, Dec 22, 2026): its card at the pin, the clouds drawn
// on the map (flat, 3D and on the globe), and the See-through button that
// always lets the ground be seen.
//
// No recorded set holds the humidity by height, so the pin's answer is made up
// here in the point service's own shape, and the map's clouds are handed to the
// layer's drawing: a full overcast over the whole view.
import { aboveLocate, expect, test, type Page, pickLayer } from './fixtures';

const SEYMOUR = { lng: -122.948, lat: 49.3895 };
test.use({ serviceWorkers: 'block' });

/** Humid from 600 to 1,700 m for the first 24 hours, then dry; thin high cloud throughout. */
function airAnswer(url: URL) {
  const at = (key: string) => Date.parse(`${url.searchParams.get(key)}Z`);
  const time: number[] = [];
  for (let t = at('start_hour'); t <= at('end_hour'); t += 3_600_000) time.push(t / 1000);
  const hourly: Record<string, number[]> = { time };
  for (const name of url.searchParams.get('hourly')!.split(',')) {
    // The app also asks for the humidity at 2 m since the clouds start where the lowest air condenses (Kaden, Dec 25, 2026).
    if (name === 'relative_humidity_2m') { hourly[name] = time.map(() => 70); continue; }
    const [, kind, p] = /^(.*)_(\d+)hPa$/.exec(name)!;
    const z = 44_330 * (1 - (Number(p) / 1013.25) ** 0.1903);
    hourly[name] = time.map((_, i) => {
      if (kind === 'geopotential_height') return z;
      if (kind === 'temperature') return Math.max(-55, 6 - z * 0.0062);
      if (z > 600 && z < 1700) return i < 24 ? 100 : 30;
      return z > 7500 && z < 9500 ? 65 : 30;
    });
  }
  return { latitude: SEYMOUR.lat, longitude: SEYMOUR.lng, hourly };
}

async function open(page: Page, query = '') {
  await page.route(/api\.open-meteo\.com\/v1\/forecast.*relative_humidity_450hPa/, (r) => r.fulfill({
    contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(airAnswer(new URL(r.request().url()))),
  }));
  await page.addInitScript((pin) => {
    if (!localStorage.getItem('tempest.prefs.v1')) localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: { ...pin, label: 'Mount Seymour' } }));
  }, SEYMOUR);
  await page.goto(`/?insets=47,34${query}`);
  await pickLayer(page, 'Clouds');
}

type Volume = { bbox: number[]; nx: number; ny: number; data: Uint8Array; any: boolean };
type Clouds = { setVolume(v: Volume | null): void; pictures: number };
type MapWindow = { tempestMap: { getLayer(id: string): { implementation: Clouds }; jumpTo(v: object): void; loaded(): boolean; areTilesLoaded(): boolean } };

/** Solid cloud from 1 to 3 km over a wide box, or none. */
const cover = (page: Page, on: boolean) => page.evaluate((full) => {
  const layer = (window as unknown as MapWindow).tempestMap.getLayer('clouds').implementation;
  if (!full) { layer.setVolume(null); return; }
  const nx = 8, ny = 8, slices = 40;
  const data = new Uint8Array(nx * ny * slices * 2);
  for (let s = 3; s < 10; s++) for (let i = 0; i < nx * ny; i++) data[(s * nx * ny + i) * 2] = 255;
  layer.setVolume({ bbox: [-160, 10, -80, 75], nx, ny, data, any: true });
}, on);

/** How bright the open map is, 0 to 255. */
async function light(page: Page, clip = { x: 20, y: 130, width: 280, height: 90 }) {
  await page.waitForTimeout(700);
  const shot = await page.screenshot({ clip });
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
    c.drawImage(img, 0, 0);
    const d = c.getImageData(0, 0, img.width, img.height).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
    return sum / (d.length / 4);
  }, shot.toString('base64'));
}

test('Clouds: the card at the pin shows cover, heights and when the pin is in cloud', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await expect(page.locator('body')).toHaveAttribute('data-clouds-pin', 'ready', { timeout: 60_000 });
  await expect(page.locator('#sheet')).toContainText('Overcast');
  await expect(page.locator('#sheet')).toContainText('Lowest cloud');
  await expect(page.locator('#sheet')).toContainText('Pin in cloud, next 24 h');
  await expect(page.locator('#chart-caption')).toContainText('Each bar: 3 h, % of the sky covered, split by height');
  await expect(page.locator('.pin-readout')).toContainText('In cloud');
  await page.click('#sheet-handle');
  // Not the side view: it is read from the map files, which no set holds.
  for (const title of ['Cloud heights', 'Clouds here now', 'Along the route']) await expect(page.locator('#sheet')).toContainText(new RegExp(title, 'i'));
  // Along the route the clouds stand over the ground like in the side view (Kaden, Dec 25, 2026), the heights beside them.
  await expect(page.locator('.along-route')).toContainText('yellow ground = you are in cloud');
  await expect(page.locator('.along-route .along-marks')).toHaveCount(1);
  // A solid sheet 500 m deep, resting on the pin's own ground.
  await expect(page.locator('#sheet')).toContainText('Stratus1,300 to 1,800 m');
  // A day on, the low cloud is gone.
  // The card has finished sliding up first: a slow machine is still moving it here, and the drag would miss the chart.
  await page.locator('#sheet').evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
  const c = (await page.locator('#chart').boundingBox())!;
  await page.mouse.move(c.x + c.width * 0.85, c.y + 30);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width * 0.25, c.y + 30, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('.pin-readout')).not.toContainText('In cloud');
  await expect(page.locator('#sheet')).not.toContainText('Stratus1');
  expect(errors).toEqual([]);
});

for (const [name, query, view] of [
  ['flat', '', { center: [-122.95, 49.4], zoom: 9.5 }],
  ['tilted', '', { center: [-122.95, 49.4], zoom: 10.5, pitch: 50 }],
  ['on the globe', '&globe', { center: [-122, 45], zoom: 3 }],
] as const) {
  test(`Clouds ${name}: an overcast covers the map, and See-through shows the ground again`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, query);
    await page.evaluate((v) => (window as unknown as MapWindow).tempestMap.jumpTo(v), view);
    await page.waitForFunction(() => { const m = (window as unknown as MapWindow).tempestMap; return m.loaded() && m.areTilesLoaded(); }, undefined, { timeout: 60_000 });
    // The recorded weather has no clouds for the map: wait for that answer before handing some over.
    await expect(page.locator('body')).toHaveAttribute('data-clouds', /none|error/, { timeout: 60_000 });
    const clear = await light(page);
    await cover(page, true);
    await expect.poll(() => light(page), { timeout: 30_000 }).toBeGreaterThan(clear + 40);
    const solid = await light(page);

    const button = page.locator('#clouds-through');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    // The tap asks the recorded weather again, which has none and takes the clouds away: hand them over once more.
    await expect(page.locator('body')).toHaveAttribute('data-clouds', /none|error/, { timeout: 60_000 });
    await cover(page, true);
    await expect.poll(() => light(page), { timeout: 30_000 }).toBeLessThan(clear + (solid - clear) * 0.45);
    // Still there as a veil.
    expect(await light(page)).toBeGreaterThan(clear + 3);

    // Nothing is drawn again while nothing changes.
    const made = () => page.evaluate(() => (window as unknown as MapWindow).tempestMap.getLayer('clouds').implementation.pictures);
    const before = await made();
    await page.waitForTimeout(1000);
    expect((await made()) - before).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}

test('Clouds in 3D: See-through clears a round space round the camera, and the clouds behind it stand', async ({ page }) => {
  // Kaden, Dec 24, 2026: "Maybe there is like a clear cylinder that's around the camera that cuts the clouds. That way you can see the clouds heights".
  // Kaden, Dec 27, 2026: it "pushes the clouds to far away", so the space ends a little past the nearest ground on screen, where it went past the middle of the map before.
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, '&3d');
  await page.evaluate(() => (window as unknown as MapWindow).tempestMap.jumpTo({ center: [-122.95, 49.4], zoom: 10, pitch: 56 }));
  await page.waitForFunction(() => { const m = (window as unknown as MapWindow).tempestMap; return m.loaded() && m.areTilesLoaded(); }, undefined, { timeout: 90_000 });
  await expect(page.locator('body')).toHaveAttribute('data-clouds', /none|error/, { timeout: 60_000 });
  // Near the camera, and beyond the clear space.
  const near = { x: 245, y: 440, width: 65, height: 60 }, far = { x: 90, y: 240, width: 200, height: 40 };
  const clear = [await light(page, near), await light(page, far)] as const;
  await cover(page, true);
  await expect.poll(() => light(page, near), { timeout: 30_000 }).toBeGreaterThan(clear[0] + 40);
  await page.click('#clouds-through');
  await expect(page.locator('body')).toHaveAttribute('data-clouds', /none|error/, { timeout: 60_000 });
  await cover(page, true);
  await expect.poll(() => light(page, far), { timeout: 30_000 }).toBeGreaterThan(clear[1] + 40);
  expect(Math.abs(await light(page, near) - clear[0])).toBeLessThan(15);
  expect(errors).toEqual([]);
});

test('Clouds: See-through is remembered, and is also in the layer settings', async ({ page }) => {
  await open(page);
  await aboveLocate(page, '#clouds-through');
  await page.click('#clouds-through');
  await page.reload();
  await expect(page.locator('#layer-name')).toHaveText('Clouds');
  await expect(page.locator('#clouds-through')).toHaveAttribute('aria-pressed', 'true');
  await pickLayer(page, 'Temperature');
  await expect(page.locator('#clouds-through')).toBeHidden();
});

test('Clouds see-through: where the clouds read end is not outlined like a cloud', async ({ page }) => {
  // Kaden, Dec 24, 2026: "There is a weird line that appears in the background when you tilt the camera closer to horizon".
  await open(page);
  await page.evaluate(() => (window as unknown as MapWindow).tempestMap.jumpTo({ center: [-122.95, 49.4], zoom: 9.5 }));
  await page.waitForFunction(() => { const m = (window as unknown as MapWindow).tempestMap; return m.loaded() && m.areTilesLoaded(); }, undefined, { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-clouds', /none|error/, { timeout: 60_000 });
  await page.locator('#clouds-through').click();
  // The picture's own numbers across the screen: a solid overcast that stops in the middle of the view.
  const outline = await page.evaluate(async () => {
    const map = (window as unknown as MapWindow).tempestMap as unknown as import('maplibre-gl').Map;
    const layer = map.getLayer('clouds') as unknown as { implementation: Clouds };
    const nx = 8, ny = 8, data = new Uint8Array(nx * ny * 40 * 2);
    for (let s = 3; s < 10; s++) for (let i = 0; i < nx * ny; i++) data[(s * nx * ny + i) * 2] = 255;
    const row = () => new Promise<number[]>((done) => {
      map.once('render', () => {
        const gl = map.getCanvas().getContext('webgl2')!, w = gl.drawingBufferWidth, px = new Uint8Array(w * 4);
        gl.readPixels(0, Math.round(gl.drawingBufferHeight * 0.55), w, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        done(Array.from({ length: w }, (_, i) => px[i * 4 + 1]!));
      });
      map.triggerRepaint();
    });
    layer.implementation.setVolume(null);
    const clear = await row();
    layer.implementation.setVolume({ bbox: [-123.95, 48.4, -122.95, 50.4], nx, ny, data, any: true });
    const covered = await row();
    const more = covered.map((v, i) => v - clear[i]!), n = more.length;
    return { inside: Math.max(...more.slice(0, Math.round(n * 0.2))), edge: Math.max(...more.slice(Math.round(n * 0.25), Math.round(n * 0.6))) };
  });
  expect(outline.inside).toBeGreaterThan(5);
  expect(outline.edge).toBeLessThanOrEqual(outline.inside + 6);
});
