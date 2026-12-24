// Area: maps
import { expect, test, type Page } from './fixtures';

// The 3D trees around The Black Tusk (Kaden, Dec 24 2026: "How hard would it be to make actual trees?"; Maps rule 53).

type Win = { tempestMap: import('maplibre-gl').Map; tempestTrees?: { drawn: number } };
const trees = (page: Page) => page.evaluate(() => (window as unknown as Win).tempestTrees?.drawn ?? 0);

test('3D trees stand in the forest close in, not from far off, and the switch puts them away', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34&3d');
  await page.waitForFunction(() => (window as unknown as Win).tempestMap?.getLayer('hillshade'), null, { timeout: 60_000 });
  // The forest below Taylor Meadows.
  await page.evaluate(() => (window as unknown as Win).tempestMap.jumpTo({ center: [-123.063, 49.947], zoom: 15.7 }));
  await expect.poll(() => trees(page), { timeout: 90_000 }).toBeGreaterThan(5000);
  const press = async () => {
    await page.click('#map-layers');
    const panel = page.locator('.panel[data-open="true"][aria-label="Map options"]');
    await panel.getByRole('button', { name: '3D trees (Black Tusk)', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  };
  await press();
  await expect.poll(() => trees(page), { timeout: 30_000 }).toBe(0);
  await press();
  await expect.poll(() => trees(page), { timeout: 30_000 }).toBeGreaterThan(5000);
  await page.screenshot({ path: 'test-results/screens/3d-trees.png' });
  await page.evaluate(() => (window as unknown as Win).tempestMap.jumpTo({ zoom: 11 }));
  await expect.poll(() => trees(page), { timeout: 60_000 }).toBe(0);
  expect(errors).toEqual([]);
});
