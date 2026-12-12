// Area: maps
// The Routes layer (Kaden's concept E, Dec 12 2026): tap a trail, and the card
// shows its distance, climb, time and an elevation graph with arrival times at
// the key points; the start time and the pace change those times.
//
// Garibaldi Lake Trail, in the Sea to Sky detail piece of the test map (npm run
// tiles), where the base map has trails and their names. Its pieces cross
// several tiles and a bridge with no name, so the joined trail also checks the
// joining. Heights come from the map's terrain (Mapterhorn), as for the pin.
import { expect, pickLayer, reportDir, test, type Page } from './fixtures';

test.use({ geolocation: { latitude: 49.955, longitude: -123.08 }, permissions: ['geolocation'] });

type Feature = { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };
type MapHandle = {
  jumpTo(o: object): void;
  project(c: [number, number]): { x: number; y: number };
  queryRenderedFeatures(o: object): Feature[];
};
type Win = { tempestMap: MapHandle };

async function idle(page: Page) {
  await page.evaluate(() => { document.body.dataset.idle = ''; });
  await page.waitForFunction(() => document.body.dataset.idle === 'true', null, { timeout: 60_000 });
}

/** A point on the named trail, found where the map names it (zoom 14.6 and in). */
async function pointOn(page: Page, name: string, near: [number, number]): Promise<[number, number]> {
  await page.evaluate((near) => (window as unknown as Win).tempestMap.jumpTo({ center: near, zoom: 14.6 }), near);
  await idle(page);
  const c = await page.evaluate((want) => {
    const fs = (window as unknown as Win).tempestMap.queryRenderedFeatures({ layers: ['trails', 'roads_other'] });
    const f = fs.find((x) => x.properties.name === want);
    if (!f) return null;
    const cs = (f.geometry.type === 'LineString' ? f.geometry.coordinates : (f.geometry.coordinates as unknown[])[0]) as [number, number][];
    return cs[Math.floor(cs.length / 2)]!;
  }, name);
  expect(c, `${name} is on the test map`).not.toBeNull();
  return c!;
}

test('tap a trail: the route card gives its numbers, graph and arrival times, and the start and pace change them', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await pickLayer(page, 'Routes');
  // The map keeps its own colours, and the card stands in for the time bar.
  await expect(page.locator('#layer-card')).toBeVisible();
  await expect(page.locator('#chart')).toBeHidden();
  await expect(page.locator('#layer-card')).toContainText('Pick a trail');

  // Tap the trail from further out (zoom 13, where the map has no trail names): the app zooms in and follows it.
  // On its lower switchbacks, away from the other named trails.
  const SWITCHBACKS: [number, number] = [-123.105, 49.952];
  const c = await pointOn(page, 'Garibaldi Lake Trail', SWITCHBACKS);
  await page.evaluate((c) => (window as unknown as Win).tempestMap.jumpTo({ center: c, zoom: 13.2 }), SWITCHBACKS);
  await idle(page);
  const at = await page.evaluate((c) => (window as unknown as Win).tempestMap.project(c), c);
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction(() => !!document.body.dataset.route, null, { timeout: 90_000 });

  const [name, metres] = (await page.evaluate(() => document.body.dataset.route!)).split('|');
  expect(name).toBe('Garibaldi Lake Trail');
  // The whole trail, trailhead to lake (about 9 km one way), not the piece under the tap.
  expect(Number(metres)).toBeGreaterThan(8000);
  expect(Number(metres)).toBeLessThan(10_500);

  const card = page.locator('#layer-card');
  await expect(card.locator('.route-name')).toHaveText('Garibaldi Lake Trail');
  await expect(card.locator('.route-meta')).toHaveText('Hike · Out and back');
  const stat = (label: string) => card.locator('.route-stat', { hasText: label }).locator('.route-stat-value');
  // Out and back: twice the trail, and as much down as up.
  const km = parseFloat(await stat('Distance').innerText());
  expect(km).toBeGreaterThan(16);
  expect(km).toBeLessThan(21);
  const up = parseFloat((await stat('Up').innerText()).replace(/,/g, ''));
  expect(up).toBeGreaterThan(700);
  expect(up).toBeLessThan(1300);
  expect(await stat('Down').innerText()).toBe(await stat('Up').innerText());
  // The graph has a flag with an arrival time for each key point: start, places on the way, the turnaround or lake, back at the start.
  const flags = card.locator('.route-flag');
  expect(await flags.count()).toBeGreaterThanOrEqual(3);
  await expect(card.locator('.route-flag-eta').first()).toHaveText(/^\d{1,2}:\d{2}[ap]$/);
  // Its line and numbered points are on the map.
  await idle(page);
  const drawn = await page.evaluate(() => {
    const m = (window as unknown as Win).tempestMap;
    return { line: m.queryRenderedFeatures({ layers: ['route-line'] }).length, points: m.queryRenderedFeatures({ layers: ['route-point-dots'] }).length };
  });
  expect(drawn.line).toBeGreaterThan(0);
  expect(drawn.points).toBeGreaterThanOrEqual(2);

  // Dragging along the graph reads that spot.
  const graph = card.locator('.route-graph svg');
  const box = (await graph.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.32, box.y + box.height / 2);
  await page.mouse.up();
  await expect(card.locator('.route-readout')).toContainText('there at');
  await page.screenshot({ path: `${reportDir('routes')}/card.png` });

  // Pulled up: a card per key point, the start time and the pace.
  await page.click('#sheet-handle');
  const more = page.locator('#layer-card-more');
  await expect(more.locator('.route-key').first()).toContainText('0 km');
  const lastEta = () => more.locator('.route-key-eta').last().innerText();
  const before = await lastEta();
  await more.getByRole('radio', { name: 'Relaxed' }).click();
  await expect(more.getByRole('radio', { name: 'Relaxed' })).toHaveAttribute('aria-checked', 'true');
  expect(await lastEta()).not.toBe(before);
  const relaxed = await lastEta();
  // A later start moves the app's one time cursor, and every arrival time with it.
  const startBefore = await more.locator('.route-start-time').innerText();
  await more.getByRole('button', { name: 'Start later' }).click();
  await expect(more.locator('.route-start-time')).not.toHaveText(startBefore);
  expect(await lastEta()).not.toBe(relaxed);
  await page.screenshot({ path: `${reportDir('routes')}/card-up.png` });

  // Closing the route leaves the map as it was, ready for another tap.
  await page.click('#sheet-handle');
  await card.getByRole('button', { name: 'Close the route' }).click();
  await expect(card).toContainText('Pick a trail');
  expect(await page.evaluate(() => document.body.dataset.route)).toBe('');
});
