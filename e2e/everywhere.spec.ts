// Area: weather
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { HOME, YOU, jump, settled } from './readings';

// Weather everywhere (Dec 4, docs/tasks/globe.md, task 8): the weather colours
// cover whatever is on screen, anywhere on the Earth.
// - Below zoom 4 (the globe zoomed out) temperature and wind are the model's
//   own 2 m temperature and 10 m wind, read from the map files on a coarse
//   grid, with no calls to the point service for the map (Kaden, Dec 4:
//   Weather rule 2); the 0 °C line follows those values.
// - A view across the 180° line is drawn in two pieces, either side of it.
// Recorded weather: the set "everywhere" (Seymour, Dec 4), recorded on GitHub
// with this file (docs/sections/data.md, "Recorded weather").

test.use({ weather: 'everywhere', geolocation: YOU, permissions: ['geolocation'] });

type Shown = { showing?: boolean; boxes: [number, number, number, number][] };
type Win = { tempestMap: { getLayer(id: string): { implementation: Shown } | undefined; getSource(id: string): { getData(): Promise<{ features: { properties: { label: string } }[] }> } | undefined; getZoom(): number } };

/** Open the app at the pin with a layer and switches chosen. */
async function open(page: Page, prefs: object) {
  await page.addInitScript((p) => localStorage.setItem('tempest.prefs.v1', JSON.stringify(p)), prefs);
  await page.goto(HOME);
  await settled(page);
}

const shown = (page: Page, id: string) => page.evaluate((layer) => {
  const l = (window as unknown as Win).tempestMap.getLayer(layer)?.implementation;
  return { showing: l?.showing ?? (l?.boxes.length ?? 0) > 0, boxes: l?.boxes ?? [] };
}, id);

/** Requests to the point service for several places at once: the map's nodes (the pin asks for one). */
function nodeCalls(page: Page): string[] {
  const calls: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.hostname === 'api.open-meteo.com' && (u.searchParams.get('latitude') ?? '').includes(',')) calls.push(r.url());
  });
  return calls;
}

test('zoomed out: temperature is the model’s own 2 m temperature, from the map files, with its 0 °C line', async ({ page }) => {
  test.setTimeout(240_000);
  const calls = nodeCalls(page);
  await open(page, { layer: 'temperature', features: { freezingLine: true } });
  // Close in (zoom 11): the terrain-corrected fill, as before.
  expect((await shown(page, 'temperature-ground')).showing).toBe(false);
  // The close view's own asks end first, so only the zoomed-out map's are counted. Since Dec 22 2026 (Kaden: the lines hold
  // still while zooming) the lines read their own places, which this recorded set lacks: the app tries those three times, about 2 s apart.
  await expect(async () => { const before = calls.length; await page.waitForTimeout(3_500); expect(calls.length).toBe(before); }).toPass({ timeout: 30_000 });
  calls.length = 0;
  await jump(page, { center: [-100, 50], zoom: 3, pitch: 0, bearing: 0 });
  await expect.poll(async () => (await shown(page, 'temperature-ground')).showing, { timeout: 90_000 }).toBe(true);
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready');
  // The 0 °C line from the same values, with no height (zoomed out there is no level height to give).
  await expect.poll(() => page.evaluate(async () => {
    const data = await (window as unknown as Win).tempestMap.getSource('freezing-line')!.getData();
    return [...new Set(data.features.map((f) => f.properties.label))];
  }), { timeout: 30_000 }).toEqual(['0 °C']);
  expect(calls, 'no point-service calls for the map zoomed out').toEqual([]);
  // Back in to zoom 5 over BC: the terrain-corrected fill again.
  await jump(page, { center: [YOU.longitude, YOU.latitude], zoom: 5 });
  await expect.poll(async () => (await shown(page, 'temperature-ground')).showing, { timeout: 90_000 }).toBe(false);
});

test('across the 180° line: wind and rain are drawn in two pieces, either side of it', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, { layer: 'wind' });
  await jump(page, { center: [179, 55], zoom: 3.5, pitch: 0, bearing: 0 });
  // Pieces end at the line, one side or the other, and meet there. Auto fills from
  // several models (Kaden, Dec 5: Interface rule 36), each drawn in its own pieces, so
  // there can be more than two; none crosses the line.
  const meets = (boxes: [number, number, number, number][]) =>
    boxes.some((b) => b[2] === 180 && b[0] < 180) && boxes.some((b) => b[0] === 180 && b[2] > 180)
    && boxes.every((b) => b[2] <= 180 || b[0] >= 180);
  await expect.poll(async () => meets((await shown(page, 'wind-ground')).boxes), { timeout: 90_000 }).toBe(true);
  // Rain too (the map files, the same pieces).
  await page.click('#layer-button');
  await page.getByRole('dialog', { name: 'Condition layer' }).getByRole('button', { name: 'Precipitation' }).last().click();
  await expect.poll(async () => meets((await shown(page, 'precip-grid')).boxes), { timeout: 90_000 }).toBe(true);
  expect((await shown(page, 'wind-ground')).showing).toBe(false);
});
