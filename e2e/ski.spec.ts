// Area: maps
import { expect, test, type Page, reportDir, openMapOptions } from './fixtures';

// Ski resorts (Maps rule 42; Kaden, Dec 22, 2026: "For ski resort I pick A").
// The resorts are the app's own files (public/ski/), so the real ones are read.
const SHOTS = reportDir('ski');
interface Rendered { properties: Record<string, unknown>; geometry: { type: string; coordinates: never } }
interface TestMap {
  jumpTo(o: unknown): void;
  areTilesLoaded(): boolean;
  isMoving(): boolean;
  project(p: [number, number]): { x: number; y: number };
  querySourceFeatures(source: string, o: unknown): Rendered[];
  queryRenderedFeatures(a: unknown, b?: unknown): Rendered[];
}
type W = { tempestMap: TestMap };
const jump = async (page: Page, center: [number, number], zoom: number) => {
  await page.evaluate((o) => (window as unknown as W).tempestMap.jumpTo(o), { center, zoom });
  await page.waitForFunction(() => (window as unknown as W).tempestMap.areTilesLoaded(), undefined, { timeout: 45_000 });
};
const count = (page: Page, layer: string) => page.evaluate((l) => (window as unknown as W).tempestMap.queryRenderedFeatures({ layers: [l] }).length, layer);
/** Trails and small roads inside the resort in the map's pieces: [marked as left out, drawn anyway]. */
const inResort = (page: Page) => page.evaluate(() => {
  const m = (window as unknown as W).tempestMap;
  const marked = m.querySourceFeatures('protomaps', { sourceLayer: 'roads', filter: ['has', 'resort'] }).length;
  const drawn = m.queryRenderedFeatures({ layers: ['trails', 'tracks', 'roads_other', 'roads_minor', 'roads_minor_service'] }).filter((f) => f.properties.resort).length;
  return [marked > 0, drawn];
});

async function toggle(page: Page, on: boolean) {
  await openMapOptions(page);
  const sw = page.getByRole('dialog', { name: 'Map' }).getByRole('button', { name: 'Ski resorts' });
  await sw.click();
  await expect(sw).toHaveAttribute('aria-pressed', String(on));
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel')).toHaveCount(0);
}

test('ski resorts: runs and lifts, trails step aside, a tap on a lift and on a resort', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/ski/')) asked.push(r.url().split('/').pop()!); });
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 45_000 });
  await jump(page, [-122.945, 49.3715], 13.4);
  // Nothing is read until the switch is on.
  expect(asked).toEqual([]);
  expect(await inResort(page)).toEqual([false, 0]);
  await expect.poll(() => count(page, 'trails')).toBeGreaterThan(0);

  await toggle(page, true);
  await expect.poll(() => count(page, 'ski-run'), { timeout: 45_000 }).toBeGreaterThan(10);
  await expect.poll(() => count(page, 'ski-lifts')).toBeGreaterThan(2);
  expect(asked).toContain('index.json');
  expect(asked).toContain('-123_49.json');
  await expect.poll(() => inResort(page)).toEqual([true, 0]);
  expect(await count(page, 'trails')).toBeGreaterThan(0); // the ones outside stay
  await expect(page.locator('body')).toHaveAttribute('data-ski-inside', 'true');
  await page.screenshot({ path: `${SHOTS}/seymour.png` });

  // A lift's name opens its panel; the pin stays.
  const pin = await page.locator('#place-text').textContent();
  const name = page.waitForFunction(() => {
    const m = (window as unknown as W).tempestMap;
    const f = m.queryRenderedFeatures({ layers: ['ski-lift-names'] }).find((x) => x.properties.n === 'Mystery Peak Express');
    if (!f) return null;
    const c = f.geometry.coordinates as unknown as [number, number][];
    const a = m.project(c[0]!), b = m.project(c.at(-1)!);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }, undefined, { timeout: 30_000 });
  const at = (await (await name).jsonValue())!;
  await page.touchscreen.tap(at.x, at.y);
  const lift = page.getByRole('dialog', { name: 'Mystery Peak Express' });
  await expect(lift).toBeVisible();
  await expect(lift).toContainText('Chairlift · Mt Seymour');
  await expect(lift).toContainText(/Length\s*\d/);
  await expect(lift).toContainText(/Climb\s*\d+ m/);
  await expect(lift).toContainText(/Top\s*1,2\d\d m/);
  await page.screenshot({ path: `${SHOTS}/lift.png` });
  await page.keyboard.press('Escape');
  await expect(lift).toHaveCount(0);
  await expect(page.locator('#place-text')).toHaveText(pin!);

  // Further out, a resort's name opens its lifts, heights and the colours.
  await jump(page, [-122.945, 49.39], 10.6);
  const spot = await (await page.waitForFunction(() => {
    const m = (window as unknown as W).tempestMap;
    const f = m.queryRenderedFeatures({ layers: ['ski-names'] }).find((x) => x.properties.n === 'Mt Seymour');
    return f ? m.project(f.geometry.coordinates as unknown as [number, number]) : null;
  }, undefined, { timeout: 30_000 })).jsonValue();
  await page.touchscreen.tap(spot!.x, spot!.y);
  const resort = page.getByRole('dialog', { name: 'Mt Seymour' });
  await expect(resort).toContainText(/Lifts\s*5/);
  for (const word of ['Easy', 'Intermediate', 'Advanced', 'Expert', 'Lift']) await expect(resort.locator('.ski-key')).toContainText(word);
  await page.screenshot({ path: `${SHOTS}/resort.png` });
  await page.keyboard.press('Escape');
  await expect(resort).toHaveCount(0);

  // Off: the trails come back.
  await toggle(page, false);
  await jump(page, [-122.945, 49.3715], 13.4);
  await expect.poll(() => inResort(page), { timeout: 45_000 }).toEqual([false, 0]);
  expect(await count(page, 'ski-run')).toBe(0);
});
