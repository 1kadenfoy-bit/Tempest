// Auto by area (docs/tasks/globe.md, task 6; Interface rule 4): Auto picks
// the best models for the area on screen when the map comes to rest, names a
// model whose run is missing or too old, lists the screen's models in the
// model menu, stands in for a model chosen by hand that does not cover the
// screen, and the pin reads the best models where it is. Runs on the "world"
// set (recorded/world: the Alps and Colorado; Data area, "Recorded weather").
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

/** The model menu's rows, as named. */
async function menuRows(page: Page): Promise<string[]> {
  await page.click('#model-pill');
  const dialog = page.getByRole('dialog', { name: 'Model' });
  await expect(dialog).toBeVisible();
  const names = await dialog.locator('.model-row .model-name').allTextContents();
  await page.keyboard.press('Escape');
  return names;
}

test('the Alps: Auto takes the Alps’ models, and names any too old to use', async ({ page }) => {
  await openAt(page, ZERMATT);
  await page.waitForFunction(() => document.body.dataset.viewChain === 'icon-d2,icon-eu,icon,gdps', null, { timeout: 60_000 });
  await expect(page.locator('#model-pill-label')).toHaveText('Auto');
  // ICON's map files were still from Nov 30 when the set was recorded (Dec 4): all three are too old,
  // count as missing and are named; the world model shows.
  await page.waitForFunction(() => document.body.dataset.modelInView === 'gdps', null, { timeout: 30_000 });
  await expect(page.locator('#run-age')).toContainText('ICON-D2, ICON-EU, ICON too old');
  await page.click('#model-pill');
  const old = page.getByRole('dialog', { name: 'Model' }).locator('.model-row', { hasText: 'ICON-D2' });
  await expect(old).toBeDisabled();
  await expect(old).toContainText('too old');
  await page.keyboard.press('Escape');
  // The menu lists Auto, then the models that cover the screen.
  expect(await menuRows(page)).toEqual(['Auto', 'ICON-D2', 'ICON-EU', 'ICON', 'ECMWF IFS', 'GDPS']);
});

test('Colorado: HRRR leads, and the pin reads it', async ({ page }) => {
  await openAt(page, ASPEN);
  await page.waitForFunction(() => document.body.dataset.viewChain === 'hrrr,rrfs,gfs,gdps', null, { timeout: 60_000 });
  await page.waitForFunction(() => document.body.dataset.modelInView === 'hrrr', null, { timeout: 30_000 });
  await page.waitForFunction(() => document.body.dataset.series === 'ready', null, { timeout: 90_000 });
  expect(await body(page, 'seriesRun')).toMatch(/^hrrr@/);
  // The pin and the map read the same models: the card names one.
  expect(await body(page, 'pinModels')).toBe('');
  expect(await menuRows(page)).toEqual(['Auto', 'HRRR', 'RRFS', 'GFS', 'ECMWF IFS', 'GDPS']);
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
  expect(await menuRows(page)).toEqual(['Auto', 'ECMWF IFS', 'GDPS']);
  // Back in close: HRRR again, the moment the map comes to rest.
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: object): void } }).tempestMap.jumpTo({ zoom: 11 }));
  await page.waitForFunction(() => document.body.dataset.viewChain === 'hrrr,rrfs,gfs,gdps', null, { timeout: 30_000 });
  expect(await body(page, 'pinModels')).toBe('');
});

test('a model chosen by hand that does not cover the screen: Auto stands in and says so', async ({ page }) => {
  await openAt(page, ASPEN, { layerModels: { precipitation: 'hrdps' } });
  await page.waitForFunction(() => document.body.dataset.standIn === 'hrdps', null, { timeout: 60_000 });
  await expect(page.locator('#model-pill-label')).toHaveText('Auto');
  await expect(page.locator('#run-age')).toContainText('HRDPS does not cover this view');
  await page.waitForFunction(() => document.body.dataset.modelInView === 'hrrr', null, { timeout: 30_000 });
});
