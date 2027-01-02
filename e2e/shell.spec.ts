// Area: interface
import { expect, test, type Page, openFind, openMapLayer, openMapOptions, pickLayer } from './fixtures';

// Mt Seymour area, where the v8 screens place "You · 1,180 m".
const YOU = { latitude: 49.3895, longitude: -122.948 };
// Artboard safe areas (47 px status bar, 34 px home indicator).
const HOME = '/?insets=47,34';

test.use({ geolocation: YOU, permissions: ['geolocation'] });
// No live weather alerts: a real one would add the badge and change the pictures.
test.beforeEach(async ({ context }) => {
  await context.route('**/collections/weather-alerts/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ type: 'FeatureCollection', features: [], numberMatched: 0, numberReturned: 0 }) }));
});

type MapHandle = {
  getLayoutProperty(layer: string, prop: string): string;
  jumpTo(o: object): void;
  queryRenderedFeatures(): unknown[];
  loaded(): boolean;
  isMoving(): boolean;
  areTilesLoaded(): boolean;
};
const onMap = <T>(page: Page, fn: (m: MapHandle, arg: string) => T, arg = '') =>
  page.evaluate(({ src, a }) => {
    const m = (window as unknown as { tempestMap: MapHandle }).tempestMap;
    return new Function('m', 'a', `return (${src})(m, a)`)(m, a) as T;
  }, { src: fn.toString(), a: arg });

async function ready(page: Page) {
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 45_000 });
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: 90_000 });
  await page.waitForFunction(() => document.body.dataset.idle === 'true');
}

/** For tests of the shell alone: the map and run are in, the pin's forecast need not be (the point service can be slow or refuse). */
async function mapReady(page: Page) {
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 45_000 });
  await expect(page.locator('body')).toHaveAttribute('data-run', 'ready', { timeout: 60_000 });
  await page.waitForFunction(() => document.body.dataset.idle === 'true');
}

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

test('home: shell sits where the v8 template puts it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(HOME);
  await ready(page);

  // Positions follow the always-3D mockup since Dec 23 2026 (Kaden: "make the current app have the same
  // scheme"): everything floats 12 px from the edges. Since Dec 24 2026 the card is at the very bottom with one row
  // of buttons above it (Kaden: "this card should be at the very bottom", "there should be less buttons on the main page").
  // The top row: 12 from the sides, 8 below the 47 px status bar, 56 tall: notifications, the layer pill, map options
  // (Kaden, Dec 24 2026: "Move the notification icon back to the left of the layer selection"; Dec 25: "move the map
  // layers (like overlays for the map) beside the weather layer right. Move the search down … below to locate button").
  expect(await box(page, '.topbar')).toMatchObject({ x: 12, y: 55, width: 366, height: 56 });
  // Card down: the time, the place, the big number with two facts, the thin line of the layer's colours, and the bars with
  // their line, from edge to edge. 18 px taller since the colours came from the pill to the card (Kaden, Dec 24 2026:
  // "I don't like the location of the gradient indicator").
  await expect.poll(async () => Math.round((await box(page, '#sheet')).y), { timeout: 5_000 }).toBe(844 - 330);
  expect(await box(page, '#sheet')).toMatchObject({ x: 0, width: 390 });
  expect(await box(page, '#alert-badge')).toMatchObject({ x: 12, y: 55, width: 56, height: 56 });
  expect(await box(page, '.layer-title')).toMatchObject({ x: 12 + 56 + 8, y: 55, width: 366 - 2 * 64, height: 56 });
  expect(await box(page, '#map-layers')).toMatchObject({ x: 390 - 12 - 56, y: 55, width: 56, height: 56 });
  // At the right above it, nothing else in the row: search, 10 above the card, and your location over it.
  await expect.poll(async () => { const l = await box(page, '#search-button'); return Math.round(l.y + l.height); }, { timeout: 5_000 }).toBe(844 - 340);
  const [search, locate] = [await box(page, '#search-button'), await box(page, '#locate')];
  for (const b of [search, locate]) expect(b).toMatchObject({ x: 390 - 12 - 56, width: 56, height: 56 });
  expect(Math.round(search.y - locate.y - locate.height)).toBe(10);
  // The pin's label is the value and the name; the height is on the card and the height tag
  // (Kaden, Dec 23 2026: "make the current app have the same scheme" as the always-3D mockup).
  await expect(page.locator('.pin-readout .value-chip')).not.toBeEmpty();
  await expect(page.locator('.pin-readout')).not.toContainText('You');
  // The readout stays inside the screen.
  const r = await box(page, '.pin-readout');
  expect(r.x).toBeGreaterThanOrEqual(8);
  expect(r.x + r.width).toBeLessThanOrEqual(390 - 8 + 1);
  await expect(page.locator('#place-text')).toContainText(/Your location · [\d,]+ m/);
  await page.screenshot({ path: 'test-results/screens/m1-home.png' });
  expect(errors).toEqual([]);
});

test('precipitation: top bar, readout, summary and fills', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await expect(page.locator('#layer-name')).toHaveText('Precipitation');
  // On Auto the button names the model the pin's forecast comes from (Kaden, Dec 24 2026: the card should say its source).
  await expect(page.locator('#model-pill')).toHaveText('HRDPS');
  // How old the data is, then when the next run is due (Auto picks the best model for each time).
  await expect(page.locator('#run-age')).toHaveText(/^(new|\d+ [hd] old) · next (in \d+ (h|min)|any minute now|late ≈ \d+ h)/);
  // Snow in cm/h, rain and mixed in mm/h (Kaden, Dec 24 2026; snow was in mm/h of water).
  await expect(page.locator('.pin-readout strong')).toHaveText(/^(\d+\.\d mm\/h (rain|mixed)|\d+(\.\d)? cm\/h snow|Dry)$/);
  await expect(page.locator('#summary-before-label')).toHaveText(/^(Last \d+ h|\d+ h before|Since \w{3} \d+(:\d\d)? [AP]M)(\nobserved)?$/);
  await expect(page.locator('#summary-after-label')).toHaveText(/^(Next \d+ h|\d+ h after|Until \w{3} \d+(:\d\d)? [AP]M)$/);
  await expect(page.locator('#summary-after')).toHaveText(/(mm|cm|Dry)/);
  await expect(page.locator('.legend')).toContainText('0.1 to 6+ mm/h');
  // The app's own renderer draws the fill (M3).
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 30_000 });
  expect(await page.evaluate(() => Boolean((window as unknown as { tempestMap: { getLayer(id: string): unknown } }).tempestMap.getLayer('precip-grid')))).toBe(true);
  await page.screenshot({ path: 'test-results/screens/m2-home.png' });
});

// The map's own colours. "Yes make the map like the mock up" (Kaden, Dec 23 2026): the ground keeps its natural
// colours under every layer. This test used to check that every layer but Routes turned the map grey, and that Routes
// was the first tile; Routes is now the Find and Trips pages, which show the map with no weather on it.
test('the ground keeps its natural colours under the weather; Find shows it with no weather', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(HOME);
  await mapReady(page);
  await expect(page.locator('#layer-name')).toHaveText('Precipitation');
  const paint = () => page.evaluate(() => {
    const m = (window as unknown as { tempestMap: { getPaintProperty(l: string, p: string): unknown } }).tempestMap;
    return { forest: String(m.getPaintProperty('zone_forest', 'fill-color')), water: String(m.getPaintProperty('water', 'fill-color')) };
  });
  const rgb = (c: string) => (c.startsWith('#') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : (c.match(/[\d.]+/g) ?? []).map(Number));
  const natural = async () => {
    const { forest, water } = await paint();
    expect(rgb(forest)[1], `green forest: ${forest}`).toBeGreaterThan(rgb(forest)[0]! + 20);
    expect(rgb(water)[2], `blue water: ${water}`).toBeGreaterThan(rgb(water)[0]! + 20);
  };
  await natural();

  // The Layers window lists the weather layers, each with its icon, and not the map alone.
  await page.click('#layer-button');
  const menu = page.getByRole('dialog', { name: 'Layers' });
  // The plain map comes first (Kaden, Dec 24 2026: a map with no weather, as a layer of its own), then Summary beside it
  // (Kaden, Jan 1 2027: the layers stand in groups, Overview first).
  await expect(menu.locator('.layer-tile').first()).toHaveText('Map');
  await expect(menu.locator('.layer-tile').nth(1)).toHaveText('Summary');
  await expect(menu.locator('.layer-tile').first().locator('svg')).toHaveCount(1);
  await expect(menu.getByRole('button', { name: 'Routes' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  await openFind(page);
  await expect(page.locator('body')).toHaveAttribute('data-layer', 'routes');
  await natural();
  // The weather fills step aside: nothing of the precipitation layer is drawn, and the hikes stand in for the time bar.
  expect(await page.evaluate(() => document.body.dataset.fill)).toBe('');
  await expect(page.locator('#chart')).toBeHidden();
  await expect(page.locator('#layer-card')).toBeVisible();

  // Back from Find is the Map layer it was opened from, its card with the pin's place and the way to Find and Trips
  // (Kaden, Dec 25 2026: "Make the map layer in the weather layer do those jobs"); opening the app again starts on it too.
  await page.click('#trip-back');
  await expect(page.locator('#layer-name')).toHaveText('Map');
  await expect(page.locator('#place-text')).toBeVisible();
  await expect(page.locator('#open-trips')).toBeInViewport({ ratio: 1 });
  await page.click('#open-find');
  await page.reload();
  await mapReady(page);
  await expect(page.locator('#layer-name')).toHaveText('Map');
  // The weather's own cards have no such buttons.
  await pickLayer(page, 'Precipitation');
  await expect(page.locator('#open-find')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a sideways swipe on the layer pill goes to the next layer and back', async ({ page }) => {
  await page.goto(HOME);
  await mapReady(page);
  const swipe = async (dx: number) => {
    const b = await box(page, '#layer-button');
    await page.mouse.move(b.x + b.width / 2, b.y + 28);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + 28, { steps: 4 });
    await page.mouse.up();
  };
  // The row is the Layers window's own order, group by group (Kaden, Jan 1 2027: the layers stand in groups).
  await swipe(-90);
  await expect(page.locator('#layer-name')).toHaveText('Radar');
  await swipe(90);
  await expect(page.locator('#layer-name')).toHaveText('Precipitation');
  // The row goes round, past the plain map to the last layer, and a swipe opens nothing.
  for (const name of ['Avalanche', 'Snow', 'Summary', 'Map', 'Waves']) {
    await swipe(90);
    await expect(page.locator('#layer-name')).toHaveText(name);
  }
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('one cursor: drag the chart, Now, play', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  const time = page.locator('#cursor-time');
  const before = await time.textContent();
  const c = await box(page, '#chart');
  // Dragging left moves forward in time; the data slides under the needle.
  await page.mouse.move(c.x + c.width * 0.8, c.y + 30);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width * 0.3, c.y + 30, { steps: 10 });
  await page.mouse.up();
  await expect(time).not.toHaveText(before!);
  await expect(page.locator('#cursor-note')).toHaveText(/^in \d+ h$/);
  await page.click('#now-button');
  await expect(page.locator('#cursor-note')).toHaveText(/now|in 1 h|1 h ago/);
  const t0 = await time.textContent();
  await page.click('#play-button');
  await expect(time).not.toHaveText(t0!, { timeout: 3000 });
  await page.click('#play-button');
});

// Kaden's Round 5 card (Dec 15 2026): the window menu became the bar-size picker. Every bar keeps its
// width, so 1 h bars show a third of the time 3 h bars do. Round 5 board, second pass (Kaden, Dec 15 2026):
// no week strip, so the chart's own line ("Each bar: …") and its window say what the bars cover.
test('bar-size picker sets the chart span', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await expect(page.getByRole('button', { name: 'Bars of 3 h' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#chart-caption')).toContainText('3 h');
  const span = async () => {
    const [a, b] = (await page.locator('#week-box').getAttribute('aria-label'))!.replace('Window: ', '').split(' to ');
    return { a: a!, b: b! };
  };
  const before = await span();
  await page.getByRole('button', { name: 'Bars of 1 h' }).click();
  await expect(page.getByRole('button', { name: 'Bars of 1 h' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#chart-caption')).toContainText('1 h');
  await expect.poll(async () => (await span()).b, { timeout: 5_000 }).not.toBe(before.b);
  await page.reload();
  await ready(page);
  await expect(page.getByRole('button', { name: 'Bars of 1 h' })).toHaveAttribute('aria-pressed', 'true');
});

test('the map panel has no phone tests button (Kaden, Nov 22)', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await openMapOptions(page);
  await expect(page.getByRole('dialog', { name: 'Map' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Phone tests/ })).toHaveCount(0);
});

test('map panel grows from its button, switches terrain, and remembers', async ({ page }) => {
  await page.goto(HOME);
  await mapReady(page);
  await openMapOptions(page);
  const panel = page.getByRole('dialog', { name: 'Map' });
  await expect(panel).toBeVisible();
  await expect(page.locator('.scrim')).toHaveAttribute('data-open', 'true');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/screens/m1-map-panel.png' });

  const vis = () => onMap(page, (m) => m.getLayoutProperty('hillshade', 'visibility'));
  // Terrain and Satellite are on the map with no weather only, and Saved data wall, Water, Trees and Wind are gone (Kaden, Dec 22 2026: his
  // word). This test used to expect Terrain here; the Satellite test below checks it now.
  for (const name of ['Terrain', 'Satellite', 'Saved data wall', 'Water', 'Trees', 'Wind']) await expect(panel.getByRole('button', { name, exact: true })).toHaveCount(0);
  expect(await vis()).toBe('visible');
  // An overlay switch: Contour lines off.
  const contours = () => onMap(page, (m) => m.getLayoutProperty('contour-lines', 'visibility'));
  await panel.getByRole('button', { name: 'Contour lines' }).click();
  expect(await contours()).toBe('none');

  // Closes with a tap on the scrim (the panel is taller now, so tap its top edge).
  await page.locator('.scrim').click({ position: { x: 8, y: 8 } });
  await expect(panel).toBeHidden();

  // Remembered after a reload.
  await page.reload();
  await mapReady(page);
  expect(await contours()).toBe('none');
  await openMapOptions(page);
  await expect(page.getByRole('button', { name: 'Contour lines' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Contour lines' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toBeHidden();
});

// The map with no weather: the Map layer, Find and Trips.
test('Satellite is a choice on the map with no weather only (Kaden, Dec 22 2026)', async ({ page }) => {
  // EOX's tile service is answered here, so the tests ask it for nothing.
  const asked: string[] = [];
  const onePixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://tiles.maps.eox.at/**', (route) => { asked.push(route.request().url()); return route.fulfill({ contentType: 'image/png', body: onePixel, headers: { 'access-control-allow-origin': '*' } }); });
  await page.goto(HOME);
  await mapReady(page);
  const shown = () => onMap(page, (m) => m.getLayoutProperty('satellite-ground', 'visibility'));
  await openFind(page);
  await page.click('#map-layers');
  const panel = page.getByRole('dialog', { name: 'Map' });
  await expect(panel.getByRole('button', { name: 'Terrain', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(asked).toEqual([]);
  await panel.getByRole('button', { name: 'Satellite', exact: true }).click();
  expect(await shown()).toBe('visible');
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  // A weather layer goes back to the drawn ground; the Map layer brings the picture back.
  await openMapLayer(page);
  await pickLayer(page, 'Precipitation');
  await expect.poll(shown).toBe('none');
  await openMapLayer(page);
  await expect.poll(shown).toBe('visible');
});

test('sheet pulls up under the top bar and back down', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'up');
  // 16 below the top bar: 55 + 56 + 16 = 127 on the artboard (waits for the slide to finish).
  await expect.poll(async () => Math.round((await box(page, '#sheet')).y), { timeout: 5_000 }).toBe(127);
  // Round 5 board (Kaden, Dec 15 2026): the place line at the top of the card names the pin; no subject line below.
  await expect(page.locator('#place-text')).toContainText('Your location');
  await page.screenshot({ path: 'test-results/screens/m1-sheet-up.png' });

  // Drag the handle down to collapse.
  const h = await box(page, '#sheet-handle');
  await page.mouse.move(h.x + h.width / 2, h.y + 10);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2, h.y + 200, { steps: 8 });
  await page.mouse.move(h.x + h.width / 2, h.y + 450, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'collapsed');
});

test('sheet tucks away to its handle and comes back', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  const h = await box(page, '#sheet-handle');
  await page.mouse.move(h.x + h.width / 2, h.y + 10);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2, h.y + 150, { steps: 8 });
  await page.mouse.move(h.x + h.width / 2, h.y + 320, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'tucked');
  // Only the handle shows, at the bottom of the screen, with the round buttons over it (Kaden, Dec 24 2026: the card
  // goes at the very bottom; waits for the slide to finish).
  await expect.poll(async () => Math.round((await box(page, '#sheet')).y), { timeout: 5_000 }).toBe(844 - 46);
  await expect(page.locator('#locate')).toBeInViewport({ ratio: 1 });
  // The buttons follow the sheet down.
  await expect.poll(async () => { const l = await box(page, '#search-button'); return Math.round(l.y + l.height); }, { timeout: 5_000 }).toBe(844 - 46 - 10);
  await page.screenshot({ path: 'test-results/screens/m1-sheet-tucked.png' });
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'collapsed');
});

test('the window row stays when the sheet is pulled up', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'up');
  await expect(page.locator('.window-row')).toBeVisible();
});

test('North Shore has the finest map detail (zoom 15)', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  // Lonsdale Quay, North Vancouver.
  await onMap(page, (m) => m.jumpTo({ center: [-123.081, 49.31], zoom: 15.5 }));
  await page.waitForTimeout(500);
  // The map's pieces at this zoom have arrived (data-idle alone was set on opening and stays set:
  // on a slow machine the count was taken before the zoom-15 pieces came, Dec 4).
  await page.waitForFunction(() => {
    const m = (window as unknown as { tempestMap: MapHandle }).tempestMap;
    return document.body.dataset.idle === 'true' && m.loaded() && !m.isMoving() && m.areTilesLoaded();
  }, undefined, { timeout: 60_000 });
  await page.waitForTimeout(1000);
  expect(await onMap(page, (m) => m.queryRenderedFeatures().length)).toBeGreaterThan(50);
  await page.screenshot({ path: 'test-results/screens/m1-north-shore-z15.png' });
});

test('a tap moves the pin; locate-me brings it back', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await page.mouse.click(120, 300);
  await expect(page.locator('#place-text')).not.toContainText('Your location');
  await expect(page.locator('#place-text')).toContainText(/ · [\d,]+ m/);
  await page.click('#locate');
  await expect(page.locator('#place-text')).toContainText('Your location');
});

test.describe('without location permission', () => {
  test.use({ permissions: [] });
  test('falls back to the last pin used, labelled as such', async ({ page, context }) => {
    await context.addInitScript(() => {
      localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: { lng: -123.08, lat: 49.37, label: '' } }));
    });
    await page.goto(HOME);
    await ready(page);
    await expect(page.locator('#place-text')).toContainText('Last pin used');
    // The pin names a place or the ground (rule 9), not "Last pin"; the sheet's place line carries the label.
    await expect(page.locator('.pin-readout .value-chip')).not.toBeEmpty();
    await expect(page.locator('.pin-readout')).not.toContainText('Last pin');
  });
});

test('zoom 14 outside the detail regions is filled by enlarging zoom 13', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  // Hope, BC: in the stored zoom-13 piece, outside the Sea to Sky detail file.
  await onMap(page, (m) => m.jumpTo({ center: [-121.442, 49.381], zoom: 14.5 }));
  await page.waitForTimeout(500);
  await page.waitForFunction(() => document.body.dataset.idle === 'true');
  await page.waitForTimeout(1500);
  const n = await onMap(page, (m) => m.queryRenderedFeatures().length);
  expect(n).toBeGreaterThan(20);
  await page.screenshot({ path: 'test-results/screens/m1-overzoom-hope.png' });
});

test('installable: manifest, icons and service worker', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'Tempest', display: 'standalone' });
  for (const icon of manifest.icons) expect((await page.request.get(`/${icon.src}`)).ok()).toBe(true);
  // Android cuts the icon to its own shape: one is drawn for that.
  expect(manifest.icons.filter((i: { purpose: string }) => i.purpose === 'maskable')).toHaveLength(1);
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toMatch(/\/$/);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors).toEqual([]);
});

test.describe('shell pixels (map hidden)', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-14T00:00:00Z')); // Fri 5 PM in BC
  });
  // Layout only: live values (place, elevation, times) are checked by the
  // tests above and can differ by a metre between machines.
  const live = (page: Page) => ({
    mask: ['#place-text', '#subject-place', '#cursor-time', '#cursor-note', '#subject-time', '#run-age', '.window-summary', '.chart-block', '.week'].map((s) => page.locator(s)),
    maxDiffPixelRatio: 0.01,
  });
  // Hide the map, and show one total per half (the weather decides how many
  // lines there are), so only layout is compared.
  const hideMap = async (page: Page) => {
    await page.addStyleTag({ content: '#map canvas, .maplibregl-marker, .maplibregl-ctrl { visibility: hidden !important; } .summary-main span:nth-child(n+2) { display: none; }' });
    await page.waitForTimeout(400);
  };

  test('collapsed', async ({ page }) => {
    await page.goto(HOME);
    await ready(page);
    await hideMap(page);
    await expect(page).toHaveScreenshot('shell-collapsed.png', live(page));
  });
  test('map panel', async ({ page }) => {
    await page.goto(HOME);
    await ready(page);
    await hideMap(page);
    await openMapOptions(page);
    // The panel grows open (Kaden's interface rules, Nov 26): wait until its animations end,
    // which takes longer than half a second on GitHub's slower machines.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    // Wait for the fonts before the frames that settle it. (It also waited for the Satellite tile, which
    // is on the Routes layer only since Dec 22 2026, Kaden's word; its picture no longer has to load first.)
    await page.evaluate(() => document.fonts.ready.then(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    // Round switches in groups since Jan 1 2027 (Kaden picked "Round buttons in groups").
    // The picture has the River gauges switch since Dec 26 2026 (Kaden: "the reading locations should be added like weather stations").
    await expect(page).toHaveScreenshot('shell-map-panel.png', live(page));
  });
  test('pulled up', async ({ page }) => {
    await page.goto(HOME);
    await ready(page);
    await hideMap(page);
    await page.click('#sheet-handle');
    await page.waitForTimeout(500);
    // The pulled-up sheet scrolls, and text in a scrolling layer is smoothed a
    // little differently on each machine (about 1.4% of pixels, all along text
    // edges, seen in CI). A layout change moves far more than 3%.
    // The detail cards hold live weather, and their heights follow it (a dry
    // day's cards are shorter), so no fixed picture of them holds from one day
    // to the next. The picture covers the shell down to where the cards begin;
    // the cards' order and content are checked by details.spec.ts.
    const l = live(page);
    const firstCard = await page.locator('.details > :not(.subject)').first().boundingBox();
    const clip = { x: 0, y: 0, width: 390, height: Math.round(firstCard?.y ?? 844) };
    await expect(page).toHaveScreenshot('shell-up.png', { ...l, clip, maxDiffPixelRatio: 0.03 });
  });
});

// Found Jan 1, 2027: an app left in the background came back on the hour it was left at, with its old numbers.
test('back on the screen hours later, the time and the numbers are the present ones; a time chosen by hand stays', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  const hour = () => page.evaluate(() => document.querySelector('#cursor-time')!.textContent);
  const later = async (hours: number) => {
    const now = await page.evaluate(() => Date.now());
    await page.clock.setFixedTime(new Date(now + hours * 3_600_000));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  };
  const before = await hour();
  await later(3);
  await expect(page.locator('#cursor-time')).not.toHaveText(before!);
  await expect(page.locator('#cursor-note')).toHaveText('now');
  // Moved on by hand: it stays there.
  const at = await hour(), chart = (await page.locator('#chart').boundingBox())!;
  await page.mouse.move(chart.x + 250, chart.y + chart.height / 2);
  await page.mouse.down();
  await page.mouse.move(chart.x + 130, chart.y + chart.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('#cursor-time')).not.toHaveText(at!);
  const chosen = await hour();
  await later(2);
  await page.waitForTimeout(500);
  await expect(page.locator('#cursor-time')).toHaveText(chosen!);
});
