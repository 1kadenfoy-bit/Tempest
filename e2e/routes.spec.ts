// Area: maps
// Hikes on the map (Kaden's concepts D and E, Dec 12 2026): tap a trail, and its page shows its distance, climb and time,
// a chart with the time you are at each point, and the stops; the start time and the pace change those times.
//
// Since Dec 23 2026 they are the Find tab and a trip's page (Kaden: "You can make the route layer the same as the trip
// section" of the always-3D mockup), where they were the Routes layer and its card. What the tests check is the same;
// the places and a few words changed.
//
// Garibaldi Lake Trail, in the Sea to Sky detail piece of the test map (npm run
// tiles), where the base map has trails and their names. Its pieces cross
// several tiles and a bridge with no name, so the joined trail also checks the
// joining. Heights come from the map's terrain (Mapterhorn), as for the pin.
//
// Since Dec 25 2026 the hikes are a set of their own for all of Canada (Kaden: "actually create a true set of complete hikes in Canada"),
// so the way up Garibaldi Lake Trail is listed by where it goes, Garibaldi Lake; the trail's name still finds it.
import { unpackLine } from '../core/routes/packed-line';
import { expect, findHike, openFind, pickLayer, reportDir, test, upTo, type Page } from './fixtures';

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

test('tap a trail: its page gives its numbers, chart and arrival times, and the start and pace change them', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await openFind(page);
  // The hikes stand in for the time bar.
  await expect(page.locator('#layer-card')).toBeVisible();
  await expect(page.locator('#chart')).toBeHidden();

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
  await expect(card.locator('.route-meta')).toHaveText('Hike, out and back');
  const more = page.locator('#layer-card-more');
  const stat = (label: string) => card.locator('.route-stat', { hasText: label }).locator('.route-stat-value');
  // Out and back: twice the trail.
  const km = parseFloat(await stat('There and back').innerText());
  expect(km).toBeGreaterThan(16);
  expect(km).toBeLessThan(21);
  const up = parseFloat((await stat('Up').innerText()).replace(/,/g, ''));
  expect(up).toBeGreaterThan(700);
  expect(up).toBeLessThan(1300);
  // A stop for each key point: start, places on the way, the turnaround or lake, back at the start.
  const stops = more.locator('.stop');
  expect(await stops.count()).toBeGreaterThanOrEqual(3);
  await expect(stops.first().locator('.stop-time')).toHaveText(/^\d{1,2}:\d{2}[AP]M$/);
  await expect(stops.first().locator('.stop-height')).toHaveText(/^[\d,]+ m$/);
  // Its line and its stops are on the map.
  await idle(page);
  const drawn = await page.evaluate(() => {
    const m = (window as unknown as Win).tempestMap;
    return { line: m.queryRenderedFeatures({ layers: ['route-line'] }).length, points: m.queryRenderedFeatures({ layers: ['route-point-dots'] }).length };
  });
  expect(drawn.line).toBeGreaterThan(0);
  expect(drawn.points).toBeGreaterThanOrEqual(2);

  // Dragging the dot along the chart reads that spot.
  const graph = more.locator('.day-card-chart canvas').first();
  await graph.scrollIntoViewIfNeeded();
  const box = (await graph.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  await expect(more.locator('.route-readout')).toHaveText(/ km, [\d,]+ m$/);
  const first = await more.locator('.route-readout').innerText();
  // Kaden, Dec 12: a finger dragged across keeps reading, not only a tap.
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 8 });
  await expect(more.locator('.route-readout')).not.toHaveText(first);
  await page.mouse.up();
  await page.screenshot({ path: `${reportDir('routes')}/card.png` });

  // The pace and the start time move every arrival time.
  const lastEta = () => stops.last().locator('.stop-time').innerText();
  const before = await lastEta();
  await more.getByRole('radio', { name: 'Relaxed' }).click();
  await expect(more.getByRole('radio', { name: 'Relaxed' })).toHaveAttribute('aria-checked', 'true');
  expect(await lastEta()).not.toBe(before);
  const relaxed = await lastEta();
  const startBefore = await more.locator('.route-start-time').innerText();
  await more.getByRole('button', { name: 'Start later' }).click();
  await expect(more.locator('.route-start-time')).not.toHaveText(startBefore);
  expect(await lastEta()).not.toBe(relaxed);
  await page.screenshot({ path: `${reportDir('routes')}/card-up.png` });

  // How the numbers are worked out is the last thing on the page (Kaden, Dec 23 2026).
  await more.locator('.how-button').last().click();
  const how = page.getByRole('dialog', { name: 'How it’s calculated' });
  await expect(how).toContainText('Moving time, hiking');
  await page.keyboard.press('Escape');
  await expect(how).toHaveCount(0);

  // Closing it goes back to the hikes, and the map is ready for another tap.
  await page.getByRole('button', { name: 'Close the route' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-page', 'find');
  expect(await page.evaluate(() => document.body.dataset.route)).toBe('');
});

// Concept D (Kaden, Dec 12 2026): a search of every listed hike, filters for where to, length and climb, the hikes in view
// closest first, each with its picture; picking one opens its page.
test('Your day by the sun: full sun, forest and mountain shade along the walk', async ({ page }) => {
  // Kaden, Dec 24 2026: "Your day in the route should also have sun", "As a layer".
  await page.goto('/?insets=47,34');
  await openFind(page);
  await findHike(page, 'Garibaldi Lake Trail');
  const day = page.locator('.day-card-chart');
  await expect(day).toBeVisible({ timeout: 60_000 });
  await page.getByLabel('Colour the mountain by').selectOption({ label: 'Sun' });
  await expect(day.locator('.day-legend')).toContainText('If the sky is clear', { timeout: 60_000 });
  for (const kind of ['Full sun', 'Partial shade', 'Full shade', 'Sun down']) await expect(day.locator('.day-legend')).toContainText(kind);
  await expect(day.locator('.day-cells')).toContainText(/Sun or shade\s*(Full sun|Partial shade|Full shade|Sun down)/);
  // Only for the picture. The card is drawn again as answers land, so finding and scrolling are one step (as in my-hikes.spec.ts).
  await expect(() => day.scrollIntoViewIfNeeded({ timeout: 2_000 })).toPass({ timeout: 30_000 });
  await page.screenshot({ path: `${reportDir('routes')}/your-day-sun.png` });
});

test('the list: hikes in view, search, filters, and picking one opens its page', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await openFind(page);
  await page.evaluate(() => (window as unknown as Win).tempestMap.jumpTo({ center: [-123.08, 49.95], zoom: 12 }));
  const sheet = page.locator('#sheet');
  await expect(page.locator('#find-count')).toHaveText(/^\d+\+? hikes? in view, closest first$/, { timeout: 30_000 });
  // The list button shows the hikes as a list, and gives the map back.
  await page.click('#find-view');
  await expect(sheet).toHaveAttribute('data-state', 'up');
  const items = sheet.locator('.route-item');
  await expect(items.first().locator('.hike-picture')).toHaveCount(1);
  // Its picture is drawn, and off the page: on it, the towns and lakes alone stopped the map for up to 0.85 s (Kaden's recording, Dec 31).
  await expect(items.first().locator('canvas[data-drawn="true"]')).toHaveCount(1, { timeout: 60_000 });
  expect(page.workers().some((w) => w.url().includes('picture-worker'))).toBe(true);
  // Each hike says how far it is and, once its heights are read, its climb and time.
  await expect(items.first().locator('.route-item-line')).toHaveText(/ km, [\d,]+ m up, \d+ (h|min)/, { timeout: 60_000 });
  await page.screenshot({ path: `${reportDir('routes')}/list.png` });

  // A camp: only hikes that go to one, or past one.
  const all = await items.count();
  await page.click('#find-button');
  const filters = page.getByRole('dialog', { name: 'Find a trip' });
  await filters.getByRole('radio', { name: 'A camp' }).click();
  await expect(filters.getByRole('radio', { name: 'A camp' })).toHaveAttribute('aria-checked', 'true');
  await filters.locator('.find-show').click();
  await expect(filters).toHaveCount(0);
  const metas = await items.locator('.route-item-meta').allInnerTexts();
  expect(metas.length).toBeGreaterThan(0);
  expect(metas.length).toBeLessThan(all);
  for (const m of metas) expect(m).toMatch(/camp|hut/i);
  await page.click('#find-button');
  await filters.getByRole('button', { name: 'Clear filters' }).click();
  await expect(filters.getByRole('radio', { name: 'Anywhere' })).toHaveAttribute('aria-checked', 'true');

  // Length is a two-sided slider (Kaden, Dec 13): the top end down to 10 km keeps trips of 10 km or less.
  const to = filters.getByRole('slider', { name: 'Length, to' });
  await to.focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft');
  await expect(filters).toContainText('Up to 10 km');
  for (const t of await items.locator('.route-item-line').allInnerTexts()) expect(parseFloat(t)).toBeLessThanOrEqual(10);
  // The bottom end cannot pass the top one.
  const from = filters.getByRole('slider', { name: 'Length, from' });
  await from.focus();
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight');
  await expect(filters).toContainText('10 km to 10 km');
  await filters.getByRole('button', { name: 'Clear filters' }).click();
  await filters.locator('.find-show').click();
  await expect(filters).toHaveCount(0);

  // The search looks through every listed trail, not only those in view.
  await page.evaluate(() => (window as unknown as Win).tempestMap.jumpTo({ center: [-123.3, 49.4], zoom: 12 }));
  await findHike(page, 'garibaldi lake trail');
  await page.waitForFunction(() => !!document.body.dataset.route, null, { timeout: 90_000 });
  expect((await page.evaluate(() => document.body.dataset.route!)).split('|')[0]).toBe('Garibaldi Lake');
  await expect(sheet.locator('.route-name')).toHaveText('Garibaldi Lake');
  // What the list knows of it (Dec 25): its park, where it starts, how hard it is.
  await expect(sheet.locator('.hike-about')).toContainText('Garibaldi Provincial Park, British Columbia');
  await expect(sheet.locator('.hike-about')).toContainText('Rubble Creek');
  await expect(sheet.locator('.stop').first()).toBeAttached();
});

// Hikes over several trails, and the points on the route switched on and off (Kaden, Dec 12 2026).
// Dec 27 2026: "Loop" now and then did nothing on GitHub. An answer that came by itself (here the finest heights) drew
// the page again between the finger going down and coming up, and the button it was on was gone.
test('a tap on a hike\u2019s page holds while an answer comes in', async ({ page }) => {
  test.setTimeout(150_000);
  let hold = true;
  const waiting: (() => void)[] = [];
  await page.route(/tiles\.mapterhorn\.com\/1[3-9]\//, async (r) => { if (hold) await new Promise<void>((go) => { waiting.push(go); }); await r.fallback(); });
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await openFind(page);
  await findHike(page, 'black tusk');
  const card = page.locator('#layer-card'), more = page.locator('#layer-card-more');
  await expect(card.locator('.route-name')).toHaveText('The Black Tusk', { timeout: 90_000 });
  await expect(more).toContainText('Reading the finest heights for this route');
  const oneWay = more.getByRole('radio', { name: 'One way' });
  await oneWay.hover();
  await page.mouse.down();
  hold = false;
  for (const go of waiting) go();
  await page.waitForTimeout(4000);
  await page.mouse.up();
  await expect(card.locator('.route-meta')).toHaveText('Hike, one way');
  // The answer that waited is on the page once the finger is up.
  await expect(more).not.toContainText('Reading the finest heights for this route', { timeout: 30_000 });
});

test('a hike over several trails: found by its place, with its trails named, and points switched off', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await openFind(page);
  const card = page.locator('#layer-card');
  await findHike(page, 'black tusk');
  await page.waitForFunction(() => !!document.body.dataset.route, null, { timeout: 90_000 });
  await expect(card.locator('.route-name')).toHaveText('The Black Tusk');
  await expect(card.locator('.route-via')).toHaveText(/^Via Garibaldi Lake Trail, Taylor Meadows Trail/);
  // Out and back from the trailhead: the peak is the turnaround, the campsite on the way a stop.
  const more = page.locator('#layer-card-more');
  const names = () => more.locator('.stop-name').allInnerTexts();
  await expect.poll(names).toContain('The Black Tusk');
  expect(await names()).toContain('Taylor Meadows Campground');
  await page.screenshot({ path: `${reportDir('routes')}/hike.png` });
  // Campsites off: it goes from the page; on again, it comes back, and the choice is kept.
  const camps = more.getByRole('button', { name: 'Campsites' });
  await expect(camps).toHaveAttribute('aria-pressed', 'true');
  await camps.click();
  await expect(camps).toHaveAttribute('aria-pressed', 'false');
  expect(await names()).not.toContain('Taylor Meadows Campground');
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('tempest.prefs.v1')!) as { layerSettings: Record<string, Record<string, boolean>> })).layerSettings.routes!.camp).toBe(false);
  await camps.click();
  expect(await names()).toContain('Taylor Meadows Campground');

  // The chart can show the slope, coloured where it is steep (Kaden, Dec 13). Its layers are a drop-down menu, not a row of
  // chips that slides, since Dec 24 2026 (Kaden's comment on the new look; Interface rule 67).
  await more.getByRole('combobox').selectOption({ label: 'Slope' });
  await expect(more.locator('.day-legend')).toContainText('40%+');

  // One way, then a loop back by other trails (past Garibaldi Lake), then out and back again (Kaden, Dec 13).
  const metres = async () => Number((await page.evaluate(() => document.body.dataset.route!)).split('|')[1]);
  const outBack = await metres();
  await more.getByRole('radio', { name: 'One way' }).click();
  await expect(card.locator('.route-meta')).toHaveText('Hike, one way');
  await more.getByRole('radio', { name: 'Loop' }).click();
  await expect(card.locator('.route-meta')).toHaveText('Hike, loop', { timeout: 30_000 });
  expect(await metres()).toBeGreaterThan(outBack * 1.5);
  await expect(more.getByRole('radio', { name: 'Loop' })).toHaveAttribute('aria-checked', 'true');
  await page.screenshot({ path: `${reportDir('routes')}/loop.png` });
  await more.getByRole('radio', { name: 'Out and back' }).click();
  await expect(card.locator('.route-meta')).toHaveText(/^Hike, out and back(, (easy|moderate|hard|very hard))?$/);
});

// Dec 30 2026: "Loop" now and then stayed "one way" on GitHub. The hikes are read in squares of one degree, and the way back
// from The Black Tusk runs over hikes from the squares north of 50°: tapped before those had come, the page said there was none.
test.describe('with the hikes slow to come', () => {
  // The app's service worker would fetch them out of the test's reach.
  test.use({ serviceWorkers: 'block' });
  test('Loop waits for the hikes its way back runs over', async ({ page }) => {
    test.setTimeout(150_000);
    let hold = true, held = 0;
    const waiting: (() => void)[] = [];
    await page.route(/\/hikes\/-12[34]_50\.json/, async (r) => { if (hold) { held++; await new Promise<void>((go) => { waiting.push(go); }); } await r.fallback(); });
    await page.goto('/?insets=47,34');
    await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
    await openFind(page);
    await findHike(page, 'black tusk');
    const meta = page.locator('#layer-card .route-meta'), more = page.locator('#layer-card-more');
    await expect(meta).toHaveText(/^Hike, out and back/, { timeout: 90_000 });
    await more.getByRole('radio', { name: 'Loop' }).click();
    await expect(more).toContainText('Looking for another way back to the start');
    expect(held).toBeGreaterThan(0);
    hold = false;
    for (const go of waiting) go();
    await expect(meta).toHaveText('Hike, loop', { timeout: 30_000 });
    await expect(more).not.toContainText('way back to the start');
  });
});

// The pencil (concept D): tap points on the map; with Follow trails on, the
// line between two taps runs along the trails; Done gives the route card.
test('the pencil: draw a route along the trails, undo, and finish it', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await openFind(page);
  const card = page.locator('#layer-card');
  await page.click('#find-button');
  // The window's own button: until the list of hikes has come in, the page behind offers one too.
  await page.getByRole('dialog', { name: 'Find a trip' }).getByRole('button', { name: 'Draw a route' }).click();
  await expect(card.locator('.route-name')).toHaveText('Draw a route');
  await expect(card.getByRole('radio', { name: 'Follow trails' })).toHaveAttribute('aria-checked', 'true');
  await expect(card.getByRole('button', { name: 'Done' })).toBeDisabled();

  // Two points on Garibaldi Lake Trail's switchbacks, from the app's own list of hikes: the drawn
  // line follows the trail between them, so it is longer than the straight line.
  const [a, b] = await page.evaluate(async () => {
    const t = await (await fetch(new URL('hikes/-124_49.json', document.baseURI).href)).json() as { hikes: { n: string; m: number; l: string }[] };
    return t.hikes.filter((x) => x.n === 'Garibaldi Lake').sort((p, q) => p.m - q.m)[0]!.l;
  }).then((l) => { const line = unpackLine(l), at = (f: number) => line[Math.floor(line.length * f)]!; return [at(0.3), at(0.45)] as const; });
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
  await expect(card.locator('.route-meta')).toContainText('one way');
  await expect(card.locator('.route-stat', { hasText: 'Distance' })).toBeVisible();
  await page.getByRole('button', { name: 'Close the route' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-page', 'find');
});

// The route card's pencil (Kaden, Dec 22 2026): a picked route can still be changed. Its points can be dragged,
// added on the line and taken away; stopping leaves the route as it was.
test('the pencil on a picked route: shorten it, move a point, undo, and keep or drop the changes', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await openFind(page);
  const card = page.locator('#layer-card');
  await findHike(page, 'garibaldi lake trail');
  const made = () => page.waitForFunction(() => !!document.body.dataset.route, null, { timeout: 90_000 });
  await made();
  const said = () => page.evaluate(() => document.body.dataset.route!);
  const metres = async () => Number((await said()).split('|')[1]);
  const before = await said(), whole = await metres();
  const km = async () => parseFloat(await card.locator('.route-stat', { hasText: /Distance|There and back/ }).locator('.route-stat-value').innerText());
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
  // Polled until they stay put (the map may already be at rest, and then no idle follows). Never read while the map is
  // still moving to the route: a slow machine can draw nothing new for a second, and the points then only look still.
  const settled = async (least: number) => {
    let last = '';
    await expect.poll(async () => { const moving = await page.evaluate(() => (window as unknown as { tempestMap: { isMoving(): boolean } }).tempestMap.isMoving()); const d = await dots(); const now = moving ? 'moving' : JSON.stringify(d); const same = !moving && now === last && d.length >= least; last = now; return same; }, { timeout: 30_000, intervals: [400] }).toBe(true);
    return dots();
  };
  const drag = async (from: Dot, to: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
  };

  await page.getByRole('button', { name: 'Edit the route' }).click();
  await expect(card.locator('.route-name')).toHaveText('Garibaldi Lake');
  await expect(card.locator('.route-meta')).toHaveText('Editing, out and back');
  await expect(card.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(card.getByRole('button', { name: 'Remove the point' })).toBeDisabled();
  // Out and back: the numbers are the whole trip's, as on its page.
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
  await expect(card.locator('.route-meta')).toHaveText(/^Hike, out and back(, (easy|moderate|hard|very hard))?$/);
  expect(await said()).toBe(before);

  // The end dragged back onto the trail shortens the route to there, and Done keeps it.
  await page.getByRole('button', { name: 'Edit the route' }).click();
  const again = await settled(all.length);
  await drag(again[again.length - 1]!, again[again.length - 3]!);
  await expect.poll(async () => (await dots()).length).toBeLessThan(again.length);
  await card.getByRole('button', { name: 'Done' }).click();
  await made();
  await expect(card.locator('.route-meta')).toHaveText('Hike, out and back, edited');
  await expect(card.locator('.route-name')).toHaveText('Garibaldi Lake');
  expect(await metres()).toBeLessThan(whole * 0.8);
  expect(await metres()).toBeGreaterThan(whole * 0.4);
  await page.screenshot({ path: `${reportDir('routes')}/edited.png` });
});

// Kaden, Dec 22 2026: with no route picked, the charts run peak ← pin → base.
test.describe('no route picked', () => {
  // In the valley under Frosty Mountain (Manning Park), where the recorded weather holds the pin's forecast, on a very
  // narrow phone: the line is just wider than the card. Until Dec 26 2026 it was a pin on Mount Seymour, 350 px wide;
  // there the peak is now the one right over the pin (Kaden: "it often just finds a higher peak to go to"), and the
  // line fits on the card whole, with nothing to scroll.
  test.use({ geolocation: { latitude: 49.0615, longitude: -120.7983 }, viewport: { width: 280, height: 844 } });

  test('along the route: opens on the pin in the valley, with the peak the other way', async ({ page }) => {
    await page.goto('/?insets=47,34');
    await pickLayer(page, 'Temperature');
    await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(360_000) });
    await page.click('#sheet-handle');
    const card = page.locator('.along-route');
    // In words since Dec 24 2026 (Kaden: the route's graphs are drawn like the clouds' view, which names its ends).
    await expect(card.locator('.along-sub')).toContainText('Nearest peak, pin in the valley');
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
    // And when it is drawn again in the same moment as the swipe, or swiped before the new one's first frame (GitHub's machine, Dec 31 2026).
    const redraw = `document.getElementById('sheet').dispatchEvent(new Event('sheet-drag-start'))`, to = (px: number) => `document.querySelector('.along-scroll').scrollLeft = ${px}`;
    await page.evaluate(`${to(20)}; ${redraw}`);
    await page.waitForTimeout(300);
    expect(await left(), 'swiped, then drawn again').toBe(20);
    await page.evaluate(`${redraw}; Promise.resolve().then(() => { ${to(0)}; })`);
    await page.waitForTimeout(300);
    expect(await left(), 'drawn again, then swiped').toBe(0);
  });
});

// Kaden, Dec 23 2026 ("Okay start to implement"): the finest ground there is, on the map and for a picked route.
test('finest ground: close terrain only where it was surveyed in detail, and the card says what the heights come from', async ({ page }) => {
  test.setTimeout(180_000);
  const close = new Set<string>();
  page.on('request', (r) => { const m = /tiles\.mapterhorn\.com\/(1[3-9]\/\d+\/\d+)/.exec(r.url()); if (m) close.add(m[1]!); });
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await openFind(page);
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
    await findHike(page, name);
    await expect(card.locator('.route-stats')).toBeVisible({ timeout: 60_000 });
  };
  await open('Stawamus Chief');
  await expect(heights).toHaveText('Detailed ground survey.', { timeout: 60_000 });
  await page.screenshot({ path: `${reportDir('maps-routes')}/finest-ground.png` });
  await page.getByRole('button', { name: 'Close the route' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-page', 'find');
  // No survey there, and the tests' weather holds no tree-free model: the card says the trees may be in.
  await open('Mount Seymour');
  await expect(heights).toHaveText('Satellite, which can read the treetops.', { timeout: 60_000 });
});

test.describe('the list of hikes held back', () => {
  // The app's saved copy holds the list too, and answers from it on a slow machine, past the hold below.
  test.use({ serviceWorkers: 'block' });

  test('a hike name typed before the list of hikes has come in is found once it has', async ({ page }) => {
    let come = () => {};
    const list = new Promise<void>((r) => { come = r; });
    await page.route('**/hikes/names.json', async (route) => { await list; await route.fallback(); });
    await page.goto('/?insets=47,34');
    await openFind(page);
    await page.click('#find-button');
    const find = page.getByRole('dialog', { name: 'Find a trip' });
    await find.getByRole('searchbox', { name: 'Search all hikes' }).fill('Garibaldi Lake Trail');
    await expect(find.locator('.find-found .route-item')).toHaveCount(0);
    come();
    await expect(find.locator('.find-found .route-item').first()).toContainText('Garibaldi Lake');
  });
});
