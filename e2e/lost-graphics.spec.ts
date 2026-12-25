// Area: maps
//
// The phone takes the map's drawing away (Kaden, Dec 24 2026: clouds and
// precipitation were gone until the app loaded again): the app comes back by
// itself with its weather, where it was, at the time it showed.
import { expect, test, type Page, openFind, pickLayer } from './fixtures';

interface Handle { getCanvas(): HTMLCanvasElement; getLayer(id: string): unknown; getCenter(): { lng: number; lat: number }; getZoom(): number; jumpTo(o: object): void; getLayersOrder(): string[] }
type W = { tempestMap: Handle; first?: boolean };

const lose = (page: Page) => page.evaluate(() => {
  const w = window as unknown as W;
  w.first = true;
  const lost = w.tempestMap.getCanvas().getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
  lost.loseContext();
  setTimeout(() => lost.restoreContext(), 300);
}).catch(() => undefined); // the page may be on its way already
const sameWindow = (page: Page) => page.evaluate(() => (window as unknown as W).first === true).catch(() => true);
const WEATHER = ['precip-grid', 'temperature-grid', 'wind-grid', 'clouds', 'radar-pictures'];
const drawn = (page: Page) => page.evaluate((ids) => ids.filter((id) => (window as unknown as W).tempestMap?.getLayer(id)), WEATHER).catch(() => []);

test('the weather comes back by itself, with the place and the time', async ({ page }) => {
  await page.goto('/');
  await pickLayer(page, 'Precipitation');
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 60_000 });
  await page.evaluate(() => (window as unknown as W).tempestMap.jumpTo({ center: [-122.98, 49.41], zoom: 11.5 }));
  const place = page.locator('#cursor-time');
  const c = (await page.locator('#chart').boundingBox())!;
  await page.mouse.move(c.x + c.width * 0.7, c.y + 30);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width * 0.55, c.y + 30, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const time = await place.textContent();
  await expect(page.locator('#cursor-note')).not.toHaveText(/now/);
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 60_000 });
  await lose(page);
  await expect.poll(() => sameWindow(page), { timeout: 30_000 }).toBe(false);
  await expect.poll(() => drawn(page), { timeout: 60_000 }).toEqual(WEATHER);
  await expect(page.locator('#layer-name')).toHaveText('Precipitation');
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 60_000 });
  const at = await page.evaluate(() => { const m = (window as unknown as W).tempestMap, p = m.getCenter(); return [p.lng, p.lat, m.getZoom()]; });
  expect(at[0]).toBeCloseTo(-122.98, 2);
  expect(at[1]).toBeCloseTo(49.41, 2);
  expect(at[2]).toBeCloseTo(11.5, 1);
  await expect(place).toHaveText(time!, { timeout: 30_000 });
});

test('with Find open it waits for the map', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-idle', 'true', { timeout: 60_000 });
  await openFind(page);
  await lose(page);
  await page.waitForTimeout(4500);
  expect(await sameWindow(page)).toBe(true);
  await expect(page.locator('body')).toHaveAttribute('data-page', 'find');
  // The way back to the map is Find's back button (Kaden, Dec 25 2026: no Map, Find and Trips bar).
  await page.click('#trip-back');
  await expect.poll(() => sameWindow(page), { timeout: 30_000 }).toBe(false);
  await expect.poll(() => drawn(page), { timeout: 60_000 }).toEqual(WEATHER);
});
