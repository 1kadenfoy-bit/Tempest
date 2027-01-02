// Area: weather
import { expect, test, upTo } from './fixtures';

// Mt Seymour area, where the v8 screens place "You · 1,180 m".
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

test('temperature: layer menu, terrain fill, readout, summary, week values', async ({ page }) => {
  test.setTimeout(upTo(420_000, 240_000));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: 90_000 });

  // The menu grows from the layer name and lists only built layers.
  await page.click('#layer-button');
  const menu = page.getByRole('dialog', { name: 'Layers' });
  await expect(menu).toBeVisible();
  // Map first, the map alone (Kaden's interface rule 33, Dec 3). Routes after it:
  // Kaden asked for the Routes layer on Dec 12, 2026 (Maps rule 30), so the list gained it.
  // Kaden removed the Map layer on Dec 12, 2026 ("the route layer is all that's needed"), so Routes comes first.
  // Kaden asked for the Sun layer on Dec 12, 2026, so the list gained it at the end.
  // Kaden, Dec 15 2026 (Rounds 7–9): Summary is a layer, last in the menu.
  // Kaden, Dec 22 2026: Clouds is a layer of its own, after Radar.
  // Kaden, Dec 23 2026: "You can make the route layer the same as the trip section": Routes is the Find and Trips tabs.
  // Kaden, Dec 24 2026: a plain map with no weather, as a layer of its own, comes first.
  // Kaden, Dec 25 2026: "implement this snow layer into the app": Snow is a layer of its own, after Wind.
  // Kaden, Dec 26 2026: "The tide mockup looks great please implement": Tides is a layer of its own, after Sun.
  // Kaden, Dec 26 2026: "Looks good implement layer" (the wave mockup): Waves is a layer of its own, after Tides.
  // Kaden, Dec 26 2026: "Once updated river mockup. Start implementing it": Rivers is one too, after Tides.
  // Kaden, Jan 1 2027: the layers stand in groups (picked "Round buttons in groups"), so the order is the groups' own.
  await expect(menu.locator('.group-title')).toHaveText(['Overview', 'Snow', 'Weather', 'Water']);
  await expect(menu.locator('.layer-tile')).toHaveText(['Map', 'Summary', 'Snow', 'Avalanche', 'Precipitation', 'Radar', 'Temperature', 'Wind', 'Clouds', 'Sun', 'Air quality', 'Rivers', 'Tides', 'Waves']);
  await expect(menu.getByRole('button', { name: 'Precipitation' })).toHaveAttribute('aria-pressed', 'true');
  await menu.getByRole('button', { name: 'Temperature' }).click();

  await expect(page.locator('#layer-name')).toHaveText('Temperature');
  // Without the point API (its daily limit is shared on test machines) the
  // map files answer, hour by hour: slower, same numbers.
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: upTo(180_000) });
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(360_000) });
  await expect(page.locator('.readout-text strong')).toHaveText(/^(−)?\d+°$/);
  // The pin shows only its value and its name; the height is on the card and the height tag (Kaden, Dec 23 2026: the always-3D mockup's scheme).
  await expect(page.locator('.readout-text > *:not(.value-chip):not(.pin-name)')).toHaveCount(0);
  await expect(page.locator('#place-text')).toHaveText(/ · [\d,]+ m/);
  await expect(page.locator('#summary-before')).toHaveText(/^High [+−]?\d+° · Low [+−]?\d+°$/);
  await expect(page.locator('#legend-row')).toContainText('20 °C');
  // The next 24 h's high and low beside the big number (Kaden's Round 5 board, second pass, Dec 15 2026:
  // it took the week strip's daily values; there is no week strip).
  await expect(page.locator('#facts .hero-fact').first()).toContainText(/Next 24 h(−)?\d+° \/ (−)?\d+°/);
  // The dashed 0 °C line source exists (empty when no slope in view crosses 0 °C).
  expect(await page.evaluate(() => Boolean((window as unknown as { tempestMap: { getLayer(id: string): unknown } }).tempestMap.getLayer('freezing-line')))).toBe(true);
  await page.screenshot({ path: 'test-results/screens/m4-temperature.png' });

  // The choice is remembered.
  await page.reload();
  await expect(page.locator('#layer-name')).toHaveText('Temperature');
  expect(errors).toEqual([]);
});
