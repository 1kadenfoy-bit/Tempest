// Area: maps
// My hikes (Kaden, Dec 22 2026): a route is saved for later with the bookmark,
// or marked as done; both lists stay on the phone, open again with the heights
// kept with them, and go to a backup file and back.
//
// Since Dec 23 2026 they are the Trips tab (Kaden: "You can make the route layer the same as the trip section" of the
// always-3D mockup): one page with the next trip as a big picture, then the other saved ones, the completed ones and the
// backup, where there were three tabs on the route card. What the tests check is the same; the places changed.
//
// Since Dec 25 2026 the hikes are a set of their own for all of Canada (Kaden: "actually create a true set of complete hikes in Canada"),
// so the way up Garibaldi Lake Trail is listed by where it goes, Garibaldi Lake; the trail's name still finds it.
import { readFileSync } from 'node:fs';
import { expect, findHike, openFind, openTrips, reportDir, test, type Page } from './fixtures';

test.use({ geolocation: { latitude: 49.955, longitude: -123.08 }, permissions: ['geolocation'] });

async function openRoutes(page: Page) {
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await openFind(page);
}
const made = (page: Page) => page.waitForFunction(() => !!document.body.dataset.route, null, { timeout: 90_000 });
const trips = openTrips;
/** A part of the Trips tab ("Saved", "Completed", "Backup"), or of a trip's page. */
const part = (page: Page, title: string) => page.locator('.trip-part', { has: page.getByRole('heading', { name: title, exact: true }) });

test('save a hike, open it again, mark it as done, and take it off the list and back', async ({ page }) => {
  test.setTimeout(240_000);
  await openRoutes(page);
  const card = page.locator('#layer-card'), more = page.locator('#layer-card-more');
  await trips(page);
  await expect(card.locator('.route-hint')).toContainText('Save a hike in Find');
  // The back button is always on this page, the way back to the map (Kaden, Dec 25 2026: no Map, Find and Trips bar).
  await expect(page.getByRole('button', { name: 'Back to the map' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `${reportDir('my-hikes')}/empty.png` });
  await card.getByRole('button', { name: 'Find a hike' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-page', 'find');

  await findHike(page, 'garibaldi lake trail');
  await made(page);
  const said = () => page.evaluate(() => document.body.dataset.route!);
  const before = await said();
  const stats = await card.locator('.route-stats').innerText();
  await card.getByRole('button', { name: 'Save the route' }).click();
  await expect(card.getByRole('button', { name: /^Saved\./ })).toHaveAttribute('aria-pressed', 'true');
  // It says so (Kaden, Dec 24 2026: "When you click save you should get some sort of indicator that the route saved"), then goes.
  await expect(page.getByRole('status').filter({ hasText: /^Saved to Trips for / })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `${reportDir('my-hikes')}/route-saved.png` });
  await expect(page.locator('.said-line')).toHaveCount(0, { timeout: 10_000 });

  // After the app is opened again, it is the next trip, and opens with the same numbers though no terrain can be read.
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await page.route(/mapterhorn/, (r) => r.abort());
  await trips(page);
  await expect(card.locator('.trip-hero')).toHaveCount(1);
  await expect(card.locator('.trip-hero .route-item-name')).toHaveText('Garibaldi Lake');
  await page.screenshot({ path: `${reportDir('my-hikes')}/saved.png` });
  await card.locator('.trip-hero').click();
  await made(page);
  expect(await said()).toBe(before);
  expect(await card.locator('.route-stats').innerText()).toBe(stats);
  await page.unroute(/mapterhorn/);

  // A name and a note of its own.
  await more.getByLabel('Name').fill('Lake with Sam');
  await more.getByLabel('Note').fill('Go early, the lot fills up');
  await more.getByRole('button', { name: 'Mark as done' }).click();
  await expect(card.locator('.route-meta')).toHaveText('Hike, out and back, hard, completed');
  await expect(card.locator('.route-name')).toHaveText('Lake with Sam');
  await expect(more.getByLabel('Note')).toHaveValue('Go early, the lot fills up');
  await more.getByLabel('Done on').fill('2026-07-04');
  await more.getByLabel('Done on').blur();
  await page.screenshot({ path: `${reportDir('my-hikes')}/completed-route.png` });
  await page.getByRole('button', { name: 'Close the route' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-page', 'trips');
  await expect(card.locator('.trip-hero')).toHaveCount(0);
  const completed = part(page, 'Completed').locator('.route-item');
  await expect(completed.locator('.trip-row-day')).toHaveText('Jul 4, 2026');
  await expect(completed.locator('.route-item-name')).toHaveText('Lake with Sam');
  await page.screenshot({ path: `${reportDir('my-hikes')}/completed.png` });

  // Changed after it was kept: the change is kept only when asked.
  await completed.click();
  await more.getByRole('radio', { name: 'One way' }).click();
  await expect(card.locator('.route-meta')).toHaveText('Hike, one way, completed');
  await more.getByRole('button', { name: 'Save changes' }).click();
  await expect(more.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  // Done again: a second one, saved for later.
  await more.getByRole('button', { name: 'Do it again' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-page', 'trips');
  await expect(card.locator('.trip-hero .route-item-name')).toHaveText('Lake with Sam');
  await expect(completed).toHaveCount(1);

  // Removed, with a way back.
  await card.locator('.trip-hero').click();
  await expect(card.locator('.route-meta')).toHaveText('Hike, one way');
  await card.getByRole('button', { name: /^Saved\./ }).click();
  await expect(card.locator('.route-said')).toContainText('Removed Lake with Sam.');
  await expect(card.locator('.trip-hero')).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).click();
  await expect(card.locator('.trip-hero')).toHaveCount(1);

  // One hike in the file goes bad: the page says so, and the others still show.
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('tempest-hikes');
    const file = await dir.getFileHandle('hikes.json');
    const list = JSON.parse(await (await file.getFile()).text()) as { hikes: unknown[] };
    list.hikes.push({ id: 'bad' });
    const w = await file.createWritable();
    await w.write(JSON.stringify(list));
    await w.close();
  });
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await trips(page);
  await expect(card.locator('.route-said')).toHaveText('1 hike could not be read. The others are here.');
  await expect(card.locator('.trip-hero')).toHaveCount(1);
  await expect(completed).toHaveCount(1);
});

test('a planned trip keeps its day and start, and the soonest one leads the page', async ({ page }) => {
  test.setTimeout(240_000);
  await openRoutes(page);
  const card = page.locator('#layer-card'), more = page.locator('#layer-card-more');
  await findHike(page, 'garibaldi lake trail');
  await made(page);
  await more.getByRole('button', { name: 'Start later' }).click();
  const start = await more.locator('.route-start-time').innerText();
  const day = more.locator('.day-card').nth(1);
  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await more.getByRole('button', { name: /^Save for / }).click();
  await expect(more.getByRole('button', { name: /^Saved for / })).toBeDisabled();
  // Another day is offered as a move, not taken by itself.
  await more.locator('.day-card').nth(0).click();
  await expect(more.getByRole('button', { name: /^Move to / })).toBeEnabled();

  await page.reload();
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await trips(page);
  await expect(card.locator('.trip-hero-when')).toContainText(/tomorrow|in \d+ days?/i);
  await card.locator('.trip-hero').click();
  await made(page);
  await expect(more.locator('.route-start-time')).toHaveText(start);
  await expect(more.locator('.day-card').nth(1)).toHaveAttribute('aria-pressed', 'true');
});

test('a backup goes to a file and comes back on a phone without the hikes', async ({ page }) => {
  test.setTimeout(240_000);
  await openRoutes(page);
  const card = page.locator('#layer-card'), more = page.locator('#layer-card-more');
  await findHike(page, 'garibaldi lake trail');
  await made(page);
  await card.getByRole('button', { name: 'Save the route' }).click();
  await expect(card.getByRole('button', { name: /^Saved\./ })).toBeVisible();
  await page.getByRole('button', { name: 'Close the route' }).click();
  await trips(page);
  await expect(more.locator('.route-note')).toHaveText('Not backed up yet. Your trips are only on this phone.');
  await page.screenshot({ path: `${reportDir('my-hikes')}/backup.png` });
  const file = page.waitForEvent('download');
  await more.getByRole('button', { name: 'Back up' }).click();
  const got = await file;
  expect(got.suggestedFilename()).toMatch(/^tempest-hikes-\d{4}-\d\d-\d\d\.json$/);
  const path = await got.path();
  expect(readFileSync(path, 'utf8')).toContain('Garibaldi Lake Trail');
  await expect(more.locator('.route-note')).toHaveText(/^Last backup \w+ \d+, \d{4}\.$/);

  // A list from a newer version: it says so, and only a restore puts anything in its place.
  await page.evaluate(async () => { 
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('tempest-hikes');
    const w = await (await dir.getFileHandle('hikes.json')).createWritable();
    await w.write('{"format":"tempest-hikes","version":99}');
    await w.close();
  });
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await trips(page);
  await expect(card.getByText('Your trips could not be read from this phone.')).toBeVisible();
  // Something else is refused.
  await more.getByLabel('Backup file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(card.locator('.route-said')).toHaveText('That file is not a Tempest backup.');
  await more.getByLabel('Backup file').setInputFiles(path);
  await expect(card.locator('.route-said')).toHaveText('1 hike added.');
  await expect(card.locator('.trip-hero .route-item-name')).toHaveText('Garibaldi Lake');
  // The one that could not be read is still there.
  const kept = await page.evaluate(async () => {
    const names: string[] = [];
    for await (const n of (await (await navigator.storage.getDirectory()).getDirectoryHandle('tempest-hikes')).keys()) names.push(n);
    return names;
  });
  expect(kept.some((n) => n.startsWith('hikes-unread-'))).toBe(true);
});

// Kaden, Dec 25 2026: "There should be a button to export it to my garmin."
test('a route goes to Garmin as a course file', async ({ page }) => {
  test.setTimeout(240_000);
  await openRoutes(page);
  const more = page.locator('#layer-card-more');
  await findHike(page, 'garibaldi lake trail');
  await made(page);
  const send = more.getByRole('button', { name: 'Send to Garmin' });
  // The page builds its cards again as each answer lands, so the button found a moment ago can be gone: find and scroll as one step.
  await expect(() => send.scrollIntoViewIfNeeded({ timeout: 5_000 })).toPass({ timeout: 30_000 });
  await page.screenshot({ path: `${reportDir('my-hikes')}/garmin.png` });

  const file = page.waitForEvent('download');
  await send.click();
  const got = await file;
  expect(got.suggestedFilename()).toBe('Garibaldi-Lake.fit');
  await got.saveAs(`${reportDir('my-hikes')}/garmin.fit`);
  const bytes = readFileSync(await got.path());
  expect(bytes.subarray(8, 12).toString()).toBe('.FIT');
  expect(bytes.includes('Garibaldi Lake')).toBe(true);
  await expect(more.getByText('The file is made.')).toBeVisible();
  // 19 bytes a point: the points every 10 m (1,803) and the bends between them.
  expect(bytes.length / 19).toBeGreaterThan(1900);
});
