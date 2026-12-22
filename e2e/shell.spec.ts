// Area: interface
import { expect, test, type Page } from './fixtures';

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

  // Top bar: 16 from the sides, 8 below the 47 px status bar, 56 tall.
  expect(await box(page, '.topbar')).toMatchObject({ x: 16, y: 55, width: 358, height: 56 });
  // Sheet: collapsed to 388 px including the 34 px bottom inset. Kaden's Round 5 board (Dec 15 2026): card
  // down holds the time, the place and bar size, the big number with two facts, and the bars with their line.
  await expect.poll(async () => Math.round((await box(page, '#sheet')).y), { timeout: 5_000 }).toBe(844 - 388);
  // Thumb buttons: 56 px, 16 from the right, stacked 16 above the sheet.
  await expect.poll(async () => { const l = await box(page, '#map-layers'); return Math.round(l.y + l.height); }, { timeout: 5_000 }).toBe(844 - 404);
  const layers = await box(page, '#map-layers');
  expect(layers).toMatchObject({ x: 390 - 16 - 56, width: 56, height: 56 });
  // Pin and readout describe your location with its elevation.
  await expect(page.locator('.pin-readout')).toContainText(/[\d,]+ m/);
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
  await expect(page.locator('#model-pill')).toHaveText('Auto');
  // How old the data is, then when the next run is due (Auto picks the best model for each time).
  await expect(page.locator('#run-age')).toHaveText(/^(new|\d+ [hd] old) · next (in \d+ (h|min)|any minute now|late ≈ \d+ h)/);
  await expect(page.locator('.pin-readout strong')).toHaveText(/^(\d+\.\d mm\/h (rain|mixed|snow)|Dry)$/);
  await expect(page.locator('#summary-before-label')).toHaveText(/^(Last \d+ h|\d+ h before|Since \w{3} \d+(:\d\d)? [AP]M)(\nobserved)?$/);
  await expect(page.locator('#summary-after-label')).toHaveText(/^(Next \d+ h|\d+ h after|Until \w{3} \d+(:\d\d)? [AP]M)$/);
  await expect(page.locator('#summary-after')).toHaveText(/(mm|cm|Dry)/);
  await expect(page.locator('.legend')).toContainText('0.1 to 6+ mm/h');
  // The app's own renderer draws the fill (M3).
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 30_000 });
  expect(await page.evaluate(() => Boolean((window as unknown as { tempestMap: { getLayer(id: string): unknown } }).tempestMap.getLayer('precip-grid')))).toBe(true);
  await page.screenshot({ path: 'test-results/screens/m2-home.png' });
});

// The map's own colours and the grey map (Kaden's interface rule 33, maps rules 14, 24 and 26; Dec 3).
// Kaden, Dec 12 2026: the Map layer is gone ("the route layer is all that's needed"), so the
// Routes layer, the one layer of the map alone, carries these checks; it has its card in place of the time bar.
test('the Routes layer shows the map in its own colours; every other layer turns the map grey', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(HOME);
  await mapReady(page);
  // The app still opens on precipitation, with the map grey and the water a grey blue.
  await expect(page.locator('#layer-name')).toHaveText('Precipitation');
  const paint = () => page.evaluate(() => {
    const m = (window as unknown as { tempestMap: { getPaintProperty(l: string, p: string): unknown } }).tempestMap;
    return { forest: String(m.getPaintProperty('zone_forest', 'fill-color')), water: String(m.getPaintProperty('water', 'fill-color')), relief: String(m.getPaintProperty('hillshade', 'hillshade-shadow-color')) };
  });
  const isGrey = (c: string) => {
    if (c.startsWith('#')) return c.slice(1, 3) === c.slice(3, 5) && c.slice(3, 5) === c.slice(5, 7);
    const n = (c.match(/[\d.]+/g) ?? []).map(Number);
    return n[0] === n[1] && n[1] === n[2];
  };
  const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const grey = await paint();
  expect(isGrey(grey.forest)).toBe(true);
  expect(isGrey(grey.relief)).toBe(true);
  const [wr, , wb] = rgb(grey.water);
  expect(wb).toBeGreaterThan(wr!);

  // Routes is the first tile, with its icon.
  await page.click('#layer-button');
  const menu = page.getByRole('dialog', { name: 'Condition layer' });
  await expect(menu.locator('.layer-tile').first()).toHaveText('Routes');
  await expect(menu.locator('.layer-tile').first().locator('svg')).toHaveCount(1);
  await menu.locator('.layer-tile').first().click();
  await expect(page.locator('#layer-name')).toHaveText('Routes');
  await expect(page.locator('body')).toHaveAttribute('data-layer', 'routes');

  // The map's own colours come back: green forest, clear blue water.
  await expect.poll(async () => isGrey((await paint()).forest)).toBe(false);
  const colour = await paint();
  const [fr, fg] = rgb(colour.forest);
  expect(fg).toBeGreaterThan(fr! + 20);
  expect(rgb(colour.water)[2]! - rgb(colour.water)[0]!).toBeGreaterThan(wb! - wr!);

  // The pin: place · elevation, no value.
  await expect(page.locator('.readout-text strong')).toHaveCount(0);
  await expect(page.locator('.readout-text')).toHaveText(/^.+ · [\d,]+ m$/);
  // The top bar: how old the map is, and the source button lists Auto and the map's source.
  await expect(page.locator('#run-age')).toHaveText(/^Map data/);
  await expect(page.locator('#model-pill')).toHaveText('Auto');
  await page.click('#model-pill');
  const source = page.getByRole('dialog', { name: 'Source' });
  await expect(source.locator('.model-row .model-name')).toHaveText(['Auto', 'Protomaps']);
  await page.keyboard.press('Escape');
  await expect(source).toHaveCount(0);

  // No model hand-overs, and the route card stands in for the time bar (its start time
  // moves the one time cursor: e2e/routes.spec.ts).
  await expect(page.locator('#chart-seams span')).toHaveCount(0);
  await expect(page.locator('#chart')).toBeHidden();
  await expect(page.locator('#layer-card')).toBeVisible();

  // The weather fills step aside: nothing of the precipitation layer is drawn.
  expect(await page.evaluate(() => document.body.dataset.fill)).toBe('');

  // Back to a condition layer: grey again. The choice is remembered.
  await page.reload();
  await mapReady(page);
  await expect(page.locator('#layer-name')).toHaveText('Routes');
  expect(isGrey((await paint()).forest)).toBe(false);
  await page.click('#layer-button');
  await page.getByRole('dialog', { name: 'Condition layer' }).getByRole('button', { name: 'Temperature' }).click();
  await expect.poll(async () => isGrey((await paint()).forest)).toBe(true);
  expect(errors).toEqual([]);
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
  await page.click('#map-layers');
  await expect(page.getByRole('dialog', { name: 'Map' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Phone tests/ })).toHaveCount(0);
});

test('map panel grows from its button, switches terrain, and remembers', async ({ page }) => {
  await page.goto(HOME);
  await mapReady(page);
  await page.click('#map-layers');
  const panel = page.getByRole('dialog', { name: 'Map' });
  await expect(panel).toBeVisible();
  await expect(page.locator('.scrim')).toHaveAttribute('data-open', 'true');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/screens/m1-map-panel.png' });

  const vis = () => onMap(page, (m) => m.getLayoutProperty('hillshade', 'visibility'));
  // Terrain and Satellite are on the Routes layer only, and Saved data wall, Water, Trees and Wind are gone (Kaden, Dec 22 2026: his
  // word). This test used to expect Terrain here; the Routes test below checks it now.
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
  await page.click('#map-layers');
  await expect(page.getByRole('button', { name: 'Contour lines' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Contour lines' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toBeHidden();
});

test('Satellite is a choice on the Routes layer only (Kaden, Dec 22 2026)', async ({ page }) => {
  // EOX's tile service is answered here, so the tests ask it for nothing.
  const asked: string[] = [];
  const onePixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://tiles.maps.eox.at/**', (route) => { asked.push(route.request().url()); return route.fulfill({ contentType: 'image/png', body: onePixel, headers: { 'access-control-allow-origin': '*' } }); });
  await page.goto(HOME);
  await mapReady(page);
  const shown = () => onMap(page, (m) => m.getLayoutProperty('satellite-ground', 'visibility'));
  const layer = async (name: string) => {
    await page.click('#layer-button');
    await page.getByRole('dialog', { name: 'Condition layer' }).getByRole('button', { name }).click();
  };
  await layer('Routes');
  await page.click('#map-layers');
  const panel = page.getByRole('dialog', { name: 'Map' });
  await expect(panel.getByRole('button', { name: 'Terrain', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(asked).toEqual([]);
  await panel.getByRole('button', { name: 'Satellite', exact: true }).click();
  expect(await shown()).toBe('visible');
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  // Another layer goes back to the grey map; Routes brings the picture back.
  await layer('Temperature');
  await expect.poll(shown).toBe('none');
  await layer('Routes');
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
  // Only the handle shows (21 px and 8 px of room) above the 34 px bottom inset (waits for the slide to finish).
  await expect.poll(async () => Math.round((await box(page, '#sheet')).y), { timeout: 5_000 }).toBe(844 - 63);
  // Thumb buttons follow the sheet down.
  await expect.poll(async () => { const l = await box(page, '#map-layers'); return Math.round(l.y + l.height); }, { timeout: 5_000 }).toBe(844 - 63 - 16);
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
    await expect(page.locator('.pin-readout')).toContainText(/[\d,]+ m/);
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
    await page.click('#map-layers');
    // The panel grows open (Kaden's interface rules, Nov 26): wait until its animations end,
    // which takes longer than half a second on GitHub's slower machines.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    // Wait for the fonts before the frames that settle it. (It also waited for the Satellite tile, which
    // is on the Routes layer only since Dec 22 2026, Kaden's word; its picture no longer has to load first.)
    await page.evaluate(() => document.fonts.ready.then(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    { const b = (await page.screenshot({ mask: live(page).mask, scale: 'css' })).toString('base64'); for (let i = 0; i < b.length; i += 4000) console.log(`PIC${String(i / 4000).padStart(4, '0')}:${b.slice(i, i + 4000)}`); }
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
