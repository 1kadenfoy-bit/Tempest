// Area: data
import { expect, test, upTo } from './fixtures';

// Mt Seymour area.
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

test('model menu: only fitting models, info card, switching changes everything together', async ({ page }) => {
  test.setTimeout(upTo(480_000, 240_000));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: 120_000 });
  // Nothing chosen yet means Auto (Kaden's interface rule 4, Nov 20); the button names the model Auto uses at the pin
  // since Dec 24 2026 (Kaden: the pin's forecast should say which source it uses).
  await expect(page.locator('#model-pill-label')).toHaveText('HRDPS');

  // Precipitation lists Auto, then every model (Kaden, Dec 5): those covering the view first (the
  // screen's chain, then ECMWF IFS and the rest), the others under Elsewhere. Before Dec 5 only the
  // screen's models were listed.
  await page.click('#model-pill');
  const menu = page.getByRole('dialog', { name: 'Model' });
  await expect(menu.locator('.model-row:not([data-group="elsewhere"]) .model-name').first()).toHaveText('Auto');
  await expect(menu.locator('.model-row[data-group="covers"] .model-name').first()).toHaveText('HRDPS');
  // Kaden, Dec 18 2026: HRDPS West added at his request, so Auto and eleven models (ten before).
  await expect(menu.locator('.model-row .model-name')).toHaveCount(12);
  await expect(menu.locator('.model-row[data-source="hrdps-west"]')).toHaveAttribute('data-group', 'covers');
  // Titles are in sentence case since Dec 23 2026 (Kaden: the always-3D mockup's scheme).
  await expect(menu.locator('.group-title')).toHaveText(['Covers this view', 'Elsewhere']);
  await expect(menu.locator('.model-row[data-source="icon-d2"]')).toHaveAttribute('data-group', 'elsewhere');
  await expect(menu.locator('.model-row[aria-pressed="true"] .model-name')).toHaveText('Auto');
  await page.screenshot({ path: 'test-results/screens/m6-model-menu.png' });

  // The info card, and Escape closes it.
  // Exact since Dec 18 (Kaden added HRDPS West, whose button is "About HRDPS West").
  await menu.getByRole('button', { name: 'About HRDPS', exact: true }).click();
  const info = page.getByRole('dialog', { name: 'HRDPS' });
  await expect(info).toContainText('High Resolution Deterministic Prediction System');
  await expect(info).toContainText('Fernie');
  await page.screenshot({ path: 'test-results/screens/m6-model-info.png' });
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel')).toHaveCount(0, { timeout: 2000 });

  // Switch to GDPS: the top bar, readout and chart change together; the time line reaches about 10 days.
  const before = { age: await page.textContent('#run-age') };
  await page.click('#model-pill');
  await page.getByRole('dialog', { name: 'Model' }).locator('.model-row[data-source="gdps"]').click();
  await expect(page.locator('#model-pill-label')).toHaveText('GDPS');
  await expect(page.locator('.panel')).toHaveCount(0);
  await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(300_000) });
  const reach = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('tempest.prefs.v1')!) as { layerModels: Record<string, string> };
    return p.layerModels.precipitation;
  });
  expect(reach).toBe('gdps');
  // Moving the time far enough reaches beyond the 3.5 days RDPS would give. Kaden's Round 5 card (Dec 15
  // 2026) has no week strip: 6 h bars show four days, and dragging the chart moves on through time.
  await page.getByRole('button', { name: 'Bars of 6 h' }).click();
  const chart = (await page.locator('#chart').boundingBox())!;
  for (let k = 0; k < 3; k++) {
    await page.mouse.move(chart.x + chart.width - 8, chart.y + chart.height / 2);
    await page.mouse.down();
    await page.mouse.move(chart.x + 8, chart.y + chart.height / 2, { steps: 12 });
    await page.mouse.up();
  }
  await expect(page.locator('#cursor-note')).toHaveText(/in ([4-9]|1\d) d/);
  expect(await page.textContent('#run-age')).not.toBe('');
  void before;

  // Temperature: ECMWF IFS has no height data. Before Dec 5 it was not offered; now every model is
  // listed (Kaden, Dec 5), and its row says it shows no terrain detail.
  await page.click('#layer-button');
  await page.getByRole('dialog', { name: 'Layers' }).getByRole('button', { name: 'Temperature' }).click();
  await page.click('#model-pill');
  await expect(page.getByRole('dialog', { name: 'Model' }).locator('.model-row .model-name')).toHaveCount(12); // eleven models since Dec 18 (Kaden)
  await expect(page.getByRole('dialog', { name: 'Model' }).locator('.model-row[data-source="ecmwf"] .model-grid')).toContainText('no terrain detail');
  await expect(page.getByRole('dialog', { name: 'Model' }).locator('.model-row[data-source="hrdps-west"] .model-grid')).toContainText('no terrain detail');
  expect(errors).toEqual([]);
});

test.describe('fallback', () => {
  // Requests the service worker makes are not seen by page.route.
  test.use({ serviceWorkers: 'block' });
  test('an unavailable model falls back visibly', async ({ page }) => {
    test.setTimeout(upTo(300_000, 180_000));
    // HRDPS cannot be reached.
    await page.route('**/data_spatial/cmc_gem_hrdps/**', (r) => r.abort());
    await page.goto('/?insets=47,34');
    await expect(page.locator('body')).toHaveAttribute('data-run', 'ready', { timeout: 120_000 });
    await expect(page.locator('#run-age')).toContainText('HRDPS unavailable');
    // With Auto, the button names the model used in its place (Kaden, Dec 24 2026: the card should say its source); the
    // status line names the missing one.
    await expect(page.locator('#model-pill-label')).toHaveText('RDPS');
    await expect(page.locator('#run-age')).toHaveAttribute('data-stale', 'true');
    await page.screenshot({ path: 'test-results/screens/m6-fallback.png' });
  });
});
