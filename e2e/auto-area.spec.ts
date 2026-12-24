// Area: data
// Auto by area (docs/tasks/globe.md, task 6; Interface rule 4): Auto picks
// the best models for the area on screen when the map comes to rest, names a
// model whose run is missing or too old, and the pin reads the best models
// where it is. Changed by Kaden's rules of Dec 5 ("model borders"): the model
// menu lists every model, grouped by whether it covers the view, and a model
// picked by hand that does not cover the screen is no longer stood in for by
// Auto: the map stays grey there and says where the model covers. Runs on the
// "world" set (recorded/world: the Alps and Colorado; Data area, "Recorded
// weather").
import { expect, test, type Page } from './fixtures';

test.use({ weather: 'world' });

const ZERMATT = { latitude: 46.0207, longitude: 7.7491 };
const ASPEN = { latitude: 39.1869, longitude: -106.8183 };
const body = (page: Page, key: string) => page.evaluate((k) => document.body.dataset[k] ?? '', key);

/** Opens the app with the phone at a place (the pin goes there and the map jumps to it), on a layer. */
async function openAt(page: Page, at: { latitude: number; longitude: number }, prefs: Record<string, unknown> = {}) {
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation(at);
  await page.addInitScript((p) => {
    const key = 'tempest.prefs.v1';
    const old = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    localStorage.setItem(key, JSON.stringify({ ...old, layer: 'precipitation', ...p }));
  }, prefs);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.run === 'ready', null, { timeout: 90_000 });
}

/** The model menu's rows under "Covers this view", as named (Auto first), and those under "Elsewhere". */
async function menuRows(page: Page): Promise<{ covers: string[]; elsewhere: string[] }> {
  await page.click('#model-pill');
  const dialog = page.getByRole('dialog', { name: 'Model' });
  await expect(dialog).toBeVisible();
  // Every model's run is checked when the menu opens (Dec 5): the rows settle once each has its age.
  await expect(dialog.locator('.model-age', { hasText: 'checking' })).toHaveCount(0, { timeout: 30_000 });
  const covers = await dialog.locator('.model-row:not([data-group="elsewhere"]) .model-name').allTextContents();
  const elsewhere = await dialog.locator('.model-row[data-group="elsewhere"] .model-name').allTextContents();
  await page.keyboard.press('Escape');
  return { covers, elsewhere };
}

test('the Alps: Auto takes the Alps’ models, and names any too old to use', async ({ page }) => {
  await openAt(page, ZERMATT);
  await page.waitForFunction(() => document.body.dataset.viewChain === 'icon-d2,icon-eu,icon,gdps', null, { timeout: 60_000 });
  // ICON's map files were still from Nov 30 when the set was recorded (Dec 4): all three are too old,
  // count as missing and are named; the world model shows.
  await page.waitForFunction(() => document.body.dataset.modelInView === 'gdps', null, { timeout: 30_000 });
  // On Auto the button names the model it uses (Kaden, Dec 24 2026: the card should say its source).
  await expect(page.locator('#model-pill-label')).toHaveText('GDPS');
  await expect(page.locator('#run-age')).toContainText('ICON-D2, ICON-EU, ICON too old');
  await page.click('#model-pill');
  const old = page.getByRole('dialog', { name: 'Model' }).locator('.model-row', { hasText: 'ICON-D2' });
  await expect(old).toBeDisabled();
  await expect(old).toContainText('too old');
  await page.keyboard.press('Escape');
  // The menu lists Auto, then the models that cover the screen (Auto's chain first), then every other model under Elsewhere (Dec 5).
  // Kaden, Dec 18 2026: HRDPS West added at his request; at 1 km it comes first under Elsewhere.
  expect(await menuRows(page)).toEqual({ covers: ['Auto', 'ICON-D2', 'ICON-EU', 'ICON', 'GDPS', 'ECMWF IFS', 'GFS'], elsewhere: ['HRDPS West', 'HRDPS', 'HRRR', 'RRFS', 'RDPS'] });
});

test('Colorado: HRRR leads, and the pin reads it', async ({ page }) => {
  await openAt(page, ASPEN);
  await page.waitForFunction(() => document.body.dataset.viewChain === 'hrrr,rrfs,gfs,gdps', null, { timeout: 60_000 });
  await page.waitForFunction(() => document.body.dataset.modelInView === 'hrrr', null, { timeout: 30_000 });
  await page.waitForFunction(() => document.body.dataset.series === 'ready', null, { timeout: 90_000 });
  expect(await body(page, 'seriesRun')).toMatch(/^hrrr@/);
  // The pin and the map read the same models: the card names one.
  expect(await body(page, 'pinModels')).toBe('');
  expect((await menuRows(page)).covers.slice(0, 7)).toEqual(['Auto', 'HRRR', 'RRFS', 'GFS', 'GDPS', 'ECMWF IFS', 'RDPS']);
});

test('zoomed out to the globe: the world model, while the pin keeps its own', async ({ page }) => {
  await openAt(page, ASPEN);
  await page.waitForFunction(() => document.body.dataset.modelInView === 'hrrr', null, { timeout: 60_000 });
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: object): void } }).tempestMap.jumpTo({ zoom: 1.5 }));
  await page.waitForFunction(() => document.body.dataset.viewChain === 'gdps', null, { timeout: 60_000 });
  await page.waitForFunction(() => document.body.dataset.modelInView === 'gdps', null, { timeout: 30_000 });
  // The pin, in Colorado, still reads HRRR first, and its card names its models.
  expect(await body(page, 'pinModels')).toMatch(/^hrrr,/);
  await page.waitForFunction(() => document.body.dataset.series === 'ready', null, { timeout: 90_000 });
  expect(await body(page, 'seriesRun')).toMatch(/^hrrr@/);
  // The whole Earth on screen: every model reaches it (after Auto's chain and ECMWF IFS, the finest grid first).
  // Kaden, Dec 18 2026: HRDPS West added at his request; at 1 km it is the finest grid.
  expect(await menuRows(page)).toEqual({ covers: ['Auto', 'GDPS', 'ECMWF IFS', 'HRDPS West', 'ICON-D2', 'HRDPS', 'HRRR', 'RRFS', 'ICON-EU', 'RDPS', 'GFS', 'ICON'], elsewhere: [] });
  // Back in close: HRRR again, the moment the map comes to rest.
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: object): void } }).tempestMap.jumpTo({ zoom: 11 }));
  await page.waitForFunction(() => document.body.dataset.viewChain === 'hrrr,rrfs,gfs,gdps', null, { timeout: 30_000 });
  expect(await body(page, 'pinModels')).toBe('');
});

// Kaden, Dec 5: "a hand-picked model shows only that model, everywhere, at every time; no stand-in".
// Before, Auto stood in here and the top bar said "HRDPS does not cover this view".
test('a model picked by hand that does not cover the screen: grey here, and the top bar says where it covers', async ({ page }) => {
  await openAt(page, ASPEN, { layerModels: { precipitation: 'hrdps' } });
  await page.waitForFunction(() => document.body.dataset.placeNote === 'HRDPS covers Canada and the northern US', null, { timeout: 60_000 });
  await expect(page.locator('#model-pill-label')).toHaveText('HRDPS');
  await expect(page.locator('#run-age')).toContainText('HRDPS covers Canada and the northern US');
  // Nothing drawn from another model, and the pin in Colorado is outside HRDPS.
  expect(await body(page, 'mapSources')).toBe('');
  await expect(page.locator('.pin-readout')).toContainText('Outside HRDPS');
  // The menu lists HRDPS under Elsewhere, still picked.
  await page.click('#model-pill');
  const row = page.getByRole('dialog', { name: 'Model' }).locator('.model-row[data-source="hrdps"]');
  await expect(row).toHaveAttribute('data-group', 'elsewhere');
  await expect(row).toHaveAttribute('aria-pressed', 'true');
});
