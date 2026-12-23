// Area: maps
// The Routes layer (Kaden's concept E, Dec 12 2026): tap a trail, and the card
// shows its distance, climb, time and an elevation graph with arrival times at
// the key points; the start time and the pace change those times.
//
// Garibaldi Lake Trail, in the Sea to Sky detail piece of the test map (npm run
// tiles), where the base map has trails and their names. Its pieces cross
// several tiles and a bridge with no name, so the joined trail also checks the
// joining. Heights come from the map's terrain (Mapterhorn), as for the pin.
import { expect, pickLayer, reportDir, test, upTo, type Page } from './fixtures';

test.use({ geolocation: { latitude: 49.955, longitude: -123.08 }, permissions: ['geolocation'] });

type Feature = { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };
type MapHandle = {
  jumpTo(o: object): void;
  project(c: [number, number]): { x: number; y: number };
  queryRenderedFeatures(a: object, b?: object): Feature[];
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
  // The card opens on the list (Kaden's concept D, Dec 12 2026): a search of all hikes and a pencil.
  await expect(page.getByRole('searchbox', { name: 'Search all hikes' })).toBeVisible();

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
  await expect(card.locator('.route-readout')).toContainText('there at');
  const first = await card.locator('.route-readout').innerText();
  // Kaden, Dec 12: a finger dragged across keeps reading, not only a tap.
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 8 });
  await expect(card.locator('.route-readout')).not.toHaveText(first);
  await page.mouse.up();
  await page.screenshot({ path: `${reportDir('routes')}/card.png` });

  // Pulled up: a card per key point, the start time and the pace.
  await page.click('#sheet-handle');
  const more = page.locator('#layer-card-more');
  // Kaden, Dec 15 2026 (Rounds 8–9): each key point is a row of weather tiles under a Temp/Snow/Wind/Watch
  // header, named with its height and arrival time (no distance).
  await expect(more.locator('.route-key-head')).toHaveText('TempSnowWindWatch');
  await expect(more.locator('.route-key:not(.route-key-head)').first()).toContainText(/\d m · \d/);
  const lastEta = () => more.locator('.route-key-where').last().innerText();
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

  // Closing the route goes back to the list, and the map is ready for another tap.
  await page.click('#sheet-handle');
  await card.getByRole('button', { name: 'Close the route' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search all hikes' })).toBeVisible();
  expect(await page.evaluate(() => document.body.dataset.route)).toBe('');
});

// Concept D (Kaden, Dec 12 2026): a search of every listed hike, filters for
// activity, length and climb, the trails in view closest first, each with its
// shape; picking one opens its route card.
test('the list: trails in view, search, filters, and picking one opens its card', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await pickLayer(page, 'Routes');
  await page.evaluate(() => (window as unknown as Win).tempestMap.jumpTo({ center: [-123.08, 49.95], zoom: 12 }));
  const card = page.locator('#layer-card');
  await expect(card.locator('.route-count-text')).toHaveText(/^\d+ routes? in view$/, { timeout: 30_000 });
  await expect(card.locator('.route-item').first()).toBeVisible();
  await expect(card.locator('.route-item').first().locator('.route-thumb')).toHaveCount(1);
  // Each trail says how far it is and, once its heights are read, its climb and time.
  await expect(card.locator('.route-item-line').first()).toHaveText(/ km · [\d,]+ m up · \d+ h/, { timeout: 60_000 });

  // Camping: only trails with a campsite on the way.
  await card.getByRole('button', { name: 'Activity: any' }).click();
  await card.getByRole('radio', { name: 'Camping' }).click();
  await expect(card.getByRole('button', { name: 'Activity: Camping' })).toHaveAttribute('aria-pressed', 'true');
  const metas = await card.locator('.route-item-meta').allInnerTexts();
  expect(metas.length).toBeGreaterThan(0);
  for (const m of metas) expect(m).toContain('camping');
  await card.getByRole('button', { name: 'Clear the filters' }).click();
  await expect(card.getByRole('button', { name: 'Activity: any' })).toHaveAttribute('aria-pressed', 'false');

  // Length is a two-sided slider (Kaden, Dec 13): the top end down to 10 km keeps trips of 10 km or less.
  await card.getByRole('button', { name: 'Length: any' }).click();
  const to = card.getByRole('slider', { name: 'Length, to' });
  await to.focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft');
  await expect(card.getByRole('button', { name: 'Length: Up to 10 km' })).toHaveAttribute('aria-pressed', 'true');
  for (const t of await card.locator('.route-item-line').allInnerTexts()) expect(parseFloat(t)).toBeLessThanOrEqual(10);
  // The bottom end cannot pass the top one.
  const from = card.getByRole('slider', { name: 'Length, from' });
  await from.focus();
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight');
  await expect(card.getByRole('button', { name: 'Length: 10 km to 10 km' })).toBeVisible();
  await card.getByRole('button', { name: 'Clear the filters' }).click();

  // The search looks through every listed trail, not only those in view.
  await page.evaluate(() => (window as unknown as Win).tempestMap.jumpTo({ center: [-123.3, 49.4], zoom: 12 }));
  // "garibaldi lake trail", not "garibaldi lake": since Kaden's Dec 12 ask for hikes over several
  // trails, the hike to Garibaldi Lake itself is listed first for the shorter words.
  await page.getByRole('searchbox', { name: 'Search all hikes' }).fill('garibaldi lake trail');
  await expect(card.locator('.route-item-name').first()).toHaveText('Garibaldi Lake Trail');
  await page.screenshot({ path: `${reportDir('routes')}/list.png` });

  await card.locator('.route-item').first().click();
  await page.waitForFunction(() => !!document.body.dataset.route, null, { timeout: 90_000 });
  expect((await page.evaluate(() => document.body.dataset.route!)).split('|')[0]).toBe('Garibaldi Lake Trail');
  await expect(card.locator('.route-name')).toHaveText('Garibaldi Lake Trail');
  await expect(card.locator('.route-flag').first()).toBeVisible();
});

// Hikes over several trails, and the points on the route switched on and off (Kaden, Dec 12 2026).
test('a hike over several trails: found by its place, with its trails named, and points switched off', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await pickLayer(page, 'Routes');
  const card = page.locator('#layer-card');
  await page.getByRole('searchbox', { name: 'Search all hikes' }).fill('black tusk');
  const first = card.locator('.route-item').first();
  await expect(first.locator('.route-item-name')).toHaveText('The Black Tusk');
  await expect(first.locator('.route-item-meta')).toContainText('Hike to a peak');
  await expect(first.locator('.route-item-via')).toHaveText(/^Via Garibaldi Lake Trail, Taylor Meadows Trail/);
  await first.click();
  await page.waitForFunction(() => !!document.body.dataset.route, null, { timeout: 90_000 });
  await expect(card.locator('.route-name')).toHaveText('The Black Tusk');
  await expect(card.locator('.route-via')).toContainText('Taylor Meadows Trail');
  // Out and back from the trailhead: the peak is the turnaround, the campsite on the way a key point.
  await page.click('#sheet-handle');
  const more = page.locator('#layer-card-more');
  const names = () => more.locator('.route-key-name').allInnerTexts();
  await expect.poll(names).toContain('The Black Tusk');
  expect(await names()).toContain('Taylor Meadows Campground');
  await page.screenshot({ path: `${reportDir('routes')}/hike.png` });
  // Campsites off: it goes from the card and the graph; on again, it comes back, and the choice is kept.
  const camps = more.getByRole('button', { name: 'Campsites' });
  await expect(camps).toHaveAttribute('aria-pressed', 'true');
  await camps.click();
  await expect(camps).toHaveAttribute('aria-pressed', 'false');
  expect(await names()).not.toContain('Taylor Meadows Campground');
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('tempest.prefs.v1')!) as { layerSettings: Record<string, Record<string, boolean>> })).layerSettings.routes!.camp).toBe(false);
  await camps.click();
  expect(await names()).toContain('Taylor Meadows Campground');

  // The graph shows the slope: coloured where it is steep (Kaden, Dec 13).
  const steep = await card.locator('.route-graph svg stop').evaluateAll((st) => st.filter((x) => Number(x.getAttribute('stop-opacity')) > 0.5).length);
  expect(steep).toBeGreaterThan(5);
  await expect(card.locator('.route-slope-legend')).toContainText('40%+');

  // One way, then a loop back by other trails (past Garibaldi Lake), then out and back again (Kaden, Dec 13).
  const metres = async () => Number((await page.evaluate(() => document.body.dataset.route!)).split('|')[1]);
  const outBack = await metres();
  await more.getByRole('radio', { name: 'One way' }).click();
  await expect(card.locator('.route-meta')).toHaveText('Hike · One way');
  await more.getByRole('radio', { name: 'Loop' }).click();
  await expect(card.locator('.route-meta')).toHaveText('Hike · Loop', { timeout: 30_000 });
  expect(await metres()).toBeGreaterThan(outBack * 1.5);
  await expect(more.getByRole('radio', { name: 'Loop' })).toHaveAttribute('aria-checked', 'true');
  await page.screenshot({ path: `${reportDir('routes')}/loop.png` });
  await more.getByRole('radio', { name: 'Out and back' }).click();
  await expect(card.locator('.route-meta')).toHaveText('Hike · Out and back');
});

// The pencil (concept D): tap points on the map; with Follow trails on, the
// line between two taps runs along the trails; Done gives the route card.
test('the pencil: draw a route along the trails, undo, and finish it', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await pickLayer(page, 'Routes');
  const card = page.locator('#layer-card');
  await card.getByRole('button', { name: 'Draw a route' }).click();
  await expect(card.locator('.route-name')).toHaveText('Draw a route');
  await expect(card.getByRole('radio', { name: 'Follow trails' })).toHaveAttribute('aria-checked', 'true');
  await expect(card.getByRole('button', { name: 'Done' })).toBeDisabled();

  // Two points on Garibaldi Lake Trail's switchbacks, from the app's own list of trails: the drawn
  // line follows the trail between them, so it is longer than the straight line.
  const [a, b] = await page.evaluate(async () => {
    const t = await (await fetch(new URL('places/trails.json', document.baseURI).href)).json() as { trails: [string, number, number, number[]][] };
    const l = t.trails.find((x) => x[0] === 'Garibaldi Lake Trail')![3];
    const n = l.length / 2, at = (f: number): [number, number] => [l[2 * Math.floor(n * f)]!, l[2 * Math.floor(n * f) + 1]!];
    return [at(0.3), at(0.45)];
  });
  const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  await page.evaluate((mid) => (window as unknown as Win).tempestMap.jumpTo({ center: mid, zoom: 14.6 }), mid);
  await idle(page);
  // Each tap a little beside the trail: with Follow trails the point goes onto the trail (Kaden, Dec 12).
  for (const c of [a, b]) {
    const at = await page.evaluate((c) => (window as unknown as Win).tempestMap.project(c), c);
    await page.mouse.click(at.x + 10, at.y + 6);
    await page.waitForTimeout(500);
  }
  // Polled rather than waiting for the map's next idle: the dots may be drawn before the wait begins, and then no idle follows.
  const onTrail = () => page.evaluate(() => {
    const m = (window as unknown as Win).tempestMap;
    return m.queryRenderedFeatures({ layers: ['route-point-dots'] }).map((f) => {
      const p = m.project(f.geometry.coordinates as [number, number]);
      return m.queryRenderedFeatures([[p.x - 2, p.y - 2], [p.x + 2, p.y + 2]], { layers: ['trails', 'roads_other'] }).length > 0;
    });
  });
  await expect.poll(onTrail, { timeout: 30_000 }).toEqual([true, true]);
  // The route so far, live (Kaden, Dec 12; it said only "1 km so far" before): distance, climb, descent and time.
  const stat = (label: string) => card.locator('.route-stat', { hasText: label }).locator('.route-stat-value');
  await expect(stat('Up')).toHaveText(/^[\d,]+ m$/);
  await expect(stat('Time')).toHaveText(/\d+ (h|min)/);
  const drawnKm = parseFloat(await stat('Distance').innerText());
  const k = Math.cos((a[1] * Math.PI) / 180) * 111.32;
  const straightKm = Math.hypot((a[0] - b[0]) * k, (a[1] - b[1]) * 111.32);
  expect(drawnKm).toBeGreaterThan(straightKm * 1.2);
  await page.screenshot({ path: `${reportDir('routes')}/draw.png` });

  // Undo takes the last point away; a third point brings Done back.
  await card.getByRole('button', { name: 'Undo' }).click();
  await expect(card.getByRole('button', { name: 'Done' })).toBeDisabled();
  const at = await page.evaluate((c) => (window as unknown as Win).tempestMap.project(c), b);
  await page.mouse.click(at.x, at.y);
  await expect(card.getByRole('button', { name: 'Done' })).toBeEnabled();

  await card.getByRole('button', { name: 'Done' }).click();
  await page.waitForFunction(() => !!document.body.dataset.route, null, { timeout: 90_000 });
  await expect(card.locator('.route-meta')).toContainText('One way');
  await expect(card.locator('.route-stat', { hasText: 'Distance' })).toBeVisible();
  await card.getByRole('button', { name: 'Close the route' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search all hikes' })).toBeVisible();
});

// The route card's pencil (Kaden, Dec 22 2026): a picked route can still be changed. Its points can be dragged,
// added on the line and taken away; stopping leaves the route as it was.
test('the pencil on a picked route: shorten it, move a point, undo, and keep or drop the changes', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await pickLayer(page, 'Routes');
  const card = page.locator('#layer-card');
  await page.getByRole('searchbox', { name: 'Search all hikes' }).fill('garibaldi lake trail');
  await card.locator('.route-item').first().click();
  const made = () => page.waitForFunction(() => !!document.body.dataset.route, null, { timeout: 90_000 });
  await made();
  const said = () => page.evaluate(() => document.body.dataset.route!);
  const metres = async () => Number((await said()).split('|')[1]);
  const before = await said(), whole = await metres();
  const km = async () => parseFloat(await card.locator('.route-stat', { hasText: 'Distance' }).locator('.route-stat-value').innerText());
  const kmBefore = await km();

  type Dot = { n: number; x: number; y: number };
  const dots = () => page.evaluate(() => {
    const m = (window as unknown as Win).tempestMap;
    const seen = new Map<number, { n: number; x: number; y: number }>();
    for (const f of m.queryRenderedFeatures({ layers: ['route-point-dots'] })) {
      const p = m.project(f.geometry.coordinates as [number, number]);
      seen.set(Number(f.properties.n), { n: Number(f.properties.n), x: p.x, y: p.y });
    }
    return [...seen.values()].sort((a, b) => a.n - b.n);
  });
  // Polled until they stay put (the map may already be at rest, and then no idle follows).
  const settled = async (least: number) => {
    let last = '';
    await expect.poll(async () => { const d = await dots(); const now = JSON.stringify(d); const same = now === last && d.length >= least; last = now; return same; }, { timeout: 30_000, intervals: [400] }).toBe(true);
    return dots();
  };
  const drag = async (from: Dot, to: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
  };

  await card.getByRole('button', { name: 'Edit the route' }).click();
  await expect(card.locator('.route-name')).toHaveText('Garibaldi Lake Trail');
  await expect(card.locator('.route-meta')).toHaveText('Editing · Out and back');
  await expect(card.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(card.getByRole('button', { name: 'Remove the point' })).toBeDisabled();
  // Out and back: the numbers are the whole trip's, as on the route card.
  expect(Math.abs(await km() - kmBefore)).toBeLessThan(0.5);
  const all = await settled(5);
  await page.screenshot({ path: `${reportDir('routes')}/edit.png` });

  // The last point picked and taken away: the route ends a stretch earlier.
  const last = all[all.length - 1]!;
  await page.mouse.click(last.x, last.y);
  await expect(card.locator('.route-hint')).toHaveText(`Point ${all.length} of ${all.length}: tap where it should go.`);
  await card.getByRole('button', { name: 'Remove the point' }).click();
  await expect.poll(km).toBeLessThan(kmBefore * 0.95);
  await expect.poll(async () => (await dots()).length).toBe(all.length - 1);
  await card.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await dots()).length).toBe(all.length);
  expect(Math.abs(await km() - kmBefore)).toBeLessThan(0.5);

  // A point dragged takes the route with it, and the map stays where it is.
  await card.getByRole('radio', { name: 'Straight lines' }).click();
  const second = all[2]!;
  await drag(second, { x: second.x + 60, y: second.y - 50 });
  await expect.poll(async () => { const d = (await dots())[2]!; return Math.hypot(d.x - second.x - 60, d.y - second.y + 50); }).toBeLessThan(3);
  const still = (await dots())[0]!;
  expect(Math.hypot(still.x - all[0]!.x, still.y - all[0]!.y)).toBeLessThan(2);
  await page.screenshot({ path: `${reportDir('routes')}/edit-moved.png` });

  // Stopping leaves the route as it was.
  await card.getByRole('button', { name: 'Stop editing' }).click();
  await expect(card.locator('.route-meta')).toHaveText('Hike · Out and back');
  expect(await said()).toBe(before);

  // The end dragged back onto the trail shortens the route to there, and Done keeps it.
  await card.getByRole('button', { name: 'Edit the route' }).click();
  const again = await settled(all.length);
  await drag(again[again.length - 1]!, again[again.length - 3]!);
  await expect.poll(async () => (await dots()).length).toBeLessThan(again.length);
  await card.getByRole('button', { name: 'Done' }).click();
  await made();
  await expect(card.locator('.route-meta')).toHaveText('Hike · Out and back · Edited');
  await expect(card.locator('.route-name')).toHaveText('Garibaldi Lake Trail');
  expect(await metres()).toBeLessThan(whole * 0.8);
  expect(await metres()).toBeGreaterThan(whole * 0.4);
  await page.screenshot({ path: `${reportDir('routes')}/edited.png` });
});

// Kaden, Dec 22 2026: with no route picked, the charts run peak ← pin → base.
test.describe('no route picked', () => {
  // Mt Seymour area, where the recorded weather holds the pin's forecast.
  test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 } });

  test('along the route: opens on the pin, the peak one way and the valley the other', async ({ page }) => {
    await page.goto('/?insets=47,34');
    await pickLayer(page, 'Temperature');
    await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(360_000) });
    await page.click('#sheet-handle');
    const card = page.locator('.along-route');
    await expect(card.locator('.along-sub')).toContainText('Nearest peak ← pin → valley');
    // The card is drawn again as answers come in, so the scroll may need another go.
    await expect(() => card.scrollIntoViewIfNeeded({ timeout: 2_000 })).toPass();
    const scroller = card.locator('.along-scroll');
    const left = () => scroller.evaluate((e) => e.scrollLeft);
    // This route is just wider than the card: it opens moved along towards the pin, not at the peak's end.
    await expect.poll(left).toBeGreaterThan(0);
    await page.screenshot({ path: `${reportDir('along-route')}/pin.png` });
    // Swiped to the peak, it stays there when the card is drawn again.
    await scroller.evaluate((e) => { e.scrollLeft = 0; });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${reportDir('along-route')}/peak.png` });
    await card.evaluate((e) => { e.dataset.old = '1'; });
    await page.evaluate(() => document.getElementById('sheet')!.dispatchEvent(new Event('sheet-drag-start')));
    await expect(page.locator('.along-route[data-old]')).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await left()).toBe(0);
  });
});

// Kaden, Dec 23 2026 ("Okay start to implement"): the finest ground there is, on the map and for a picked route.
test('finest ground: close terrain only where it was surveyed in detail, and the card says what the heights come from', async ({ page }) => {
  test.setTimeout(180_000);
  const close = new Set<string>();
  page.on('request', (r) => { const m = /tiles\.mapterhorn\.com\/(1[3-9]\/\d+\/\d+)/.exec(r.url()); if (m) close.add(m[1]!); });
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await pickLayer(page, 'Routes');
  const look = async (center: [number, number]) => {
    await page.evaluate((center) => (window as unknown as Win).tempestMap.jumpTo({ center, zoom: 14.6, pitch: 0 }), center);
    await idle(page);
  };
  // Garibaldi's Black Tusk has only the coarser survey map: nothing closer than zoom 12 is asked for.
  await look([-123.042, 49.975]);
  expect([...close]).toEqual([]);
  // The Chief at Squamish is scanned.
  await look([-123.147, 49.684]);
  await expect.poll(() => [...close].some((t) => t.startsWith('14/'))).toBe(true);

  const card = page.locator('#layer-card');
  const heights = page.locator('.route-ground');
  const open = async (name: string) => {
    await card.getByRole('searchbox', { name: 'Search all hikes' }).fill(name);
    await card.locator('.route-item').first().click();
    await expect(card.locator('.route-stats')).toBeVisible({ timeout: 60_000 });
  };
  await open('Stawamus Chief');
  await expect(heights).toHaveText('Detailed ground survey.', { timeout: 60_000 });
  await page.screenshot({ path: `${reportDir('maps-routes')}/finest-ground.png` });
  await card.getByRole('button', { name: 'Close' }).click();
  // No survey there, and the tests' weather holds no tree-free model: the card says the trees may be in.
  await open('Mount Seymour');
  await expect(heights).toHaveText('Satellite, which can read the treetops.', { timeout: 60_000 });
});
