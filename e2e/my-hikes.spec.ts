// Area: maps
// My hikes (Kaden, Dec 22 2026): a route is saved for later with the bookmark,
// or marked as done; both lists stay on the phone, open again with the heights
// kept with them, and go to a backup file and back.
import { readFileSync } from 'node:fs';
import { expect, pickLayer, reportDir, test, type Page } from './fixtures';

test.use({ geolocation: { latitude: 49.955, longitude: -123.08 }, permissions: ['geolocation'] });

async function openRoutes(page: Page) {
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await pickLayer(page, 'Routes');
}
const made = (page: Page) => page.waitForFunction(() => !!document.body.dataset.route, null, { timeout: 90_000 });
const tab = (page: Page, name: RegExp) => page.locator('#layer-card').getByRole('radio', { name });

test('save a hike, open it again, mark it as done, and take it off the list and back', async ({ page }) => {
  test.setTimeout(240_000);
  await openRoutes(page);
  const card = page.locator('#layer-card'), more = page.locator('#layer-card-more');
  await tab(page, /^Saved/).click();
  await expect(card.locator('.route-hint')).toContainText('tap the bookmark');
  await page.screenshot({ path: `${reportDir('my-hikes')}/empty.png` });
  await tab(page, /^Find/).click();

  await page.getByRole('searchbox', { name: 'Search all hikes' }).fill('garibaldi lake trail');
  await card.locator('.route-item').first().click();
  await made(page);
  const said = () => page.evaluate(() => document.body.dataset.route!);
  const before = await said();
  const stats = await card.locator('.route-stats').innerText();
  await card.getByRole('button', { name: 'Save the route' }).click();
  await expect(card.getByRole('button', { name: /^Saved\./ })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: `${reportDir('my-hikes')}/route-saved.png` });

  // After the app is opened again, it is on the saved list, and opens with the same numbers though no terrain can be read.
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 90_000 });
  await expect(tab(page, /^Saved 1$/)).toBeVisible();
  await page.route(/mapterhorn/, (r) => r.abort());
  await tab(page, /^Saved/).click();
  await expect(card.locator('.route-item')).toHaveCount(1);
  await expect(card.locator('.route-item-meta')).toContainText('Out and back · Saved ');
  await page.screenshot({ path: `${reportDir('my-hikes')}/saved.png` });
  await card.locator('.route-item').click();
  await made(page);
  expect(await said()).toBe(before);
  expect(await card.locator('.route-stats').innerText()).toBe(stats);
  await page.unroute(/mapterhorn/);

  // A name and a note of its own.
  await page.click('#sheet-handle');
  await more.getByLabel('Name').fill('Lake with Sam');
  await more.getByLabel('Note').fill('Go early, the lot fills up');
  await more.getByRole('button', { name: 'Mark as done' }).click();
  await expect(card.locator('.route-meta')).toHaveText('Hike · Out and back · Completed');
  await expect(card.locator('.route-name')).toHaveText('Lake with Sam');
  await expect(more.getByLabel('Note')).toHaveValue('Go early, the lot fills up');
  await more.getByLabel('Done on').fill('2026-07-04');
  await more.getByLabel('Done on').blur();
  await page.screenshot({ path: `${reportDir('my-hikes')}/completed-route.png` });
  await page.click('#sheet-handle');
  await card.getByRole('button', { name: 'Close the route' }).click();
  await expect(tab(page, /^Saved$/)).toBeVisible();
  await tab(page, /^Completed 1$/).click();
  await expect(card.locator('.route-item-meta')).toHaveText('Out and back · Jul 4, 2026');
  await expect(card.locator('.route-item-name')).toHaveText('Lake with Sam');
  await page.screenshot({ path: `${reportDir('my-hikes')}/completed.png` });

  // Changed after it was kept: the change is kept only when asked.
  await card.locator('.route-item').click();
  await page.click('#sheet-handle');
  await more.getByRole('radio', { name: 'One way' }).click();
  await expect(card.locator('.route-meta')).toHaveText('Hike · One way · Completed');
  await more.getByRole('button', { name: 'Save changes' }).click();
  await expect(more.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  // Done again: a second one on the saved list.
  await more.getByRole('button', { name: 'Do it again' }).click();
  await expect(tab(page, /^Saved 1$/)).toHaveAttribute('aria-checked', 'true');
  await expect(card.locator('.route-item-meta')).toContainText('One way · Saved ');

  // Removed, with a way back.
  await page.click('#sheet-handle');
  await card.locator('.route-item').click();
  await card.getByRole('button', { name: /^Saved\./ }).click();
  await expect(card.locator('.route-said')).toContainText('Removed Lake with Sam.');
  await expect(card.locator('.route-item')).toHaveCount(0);
  await card.getByRole('button', { name: 'Undo' }).click();
  await expect(card.locator('.route-item')).toHaveCount(1);

  // One hike in the file goes bad: the card says so, and the others still show.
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
  await tab(page, /^Saved/).click();
  await expect(card.locator('.route-said')).toHaveText('1 hike could not be read. The others are here.');
  await expect(card.locator('.route-item')).toHaveCount(1);
});

test('a backup with a password goes to a file and comes back on a phone without the hikes', async ({ page }) => {
  test.setTimeout(240_000);
  await openRoutes(page);
  const card = page.locator('#layer-card'), more = page.locator('#layer-card-more');
  await page.getByRole('searchbox', { name: 'Search all hikes' }).fill('garibaldi lake trail');
  await card.locator('.route-item').first().click();
  await made(page);
  await card.getByRole('button', { name: 'Save the route' }).click();
  await expect(card.getByRole('button', { name: /^Saved\./ })).toBeVisible();
  await card.getByRole('button', { name: 'Close the route' }).click();
  await tab(page, /^Saved 1$/).click();
  await page.click('#sheet-handle');
  await expect(more.locator('.route-note')).toHaveText('Not backed up yet. Your hikes are only on this phone.');
  await page.screenshot({ path: `${reportDir('my-hikes')}/backup.png` });
  await more.getByRole('button', { name: 'Back up' }).click();
  await card.getByLabel('Password (optional)').fill('ptarmigan');
  await card.getByLabel('Password again').fill('ptarmigam');
  await card.getByRole('button', { name: 'Make backup' }).click();
  await expect(card.getByRole('alert')).toHaveText('The two passwords are not the same.');
  await card.getByLabel('Password again').fill('ptarmigan');
  await page.screenshot({ path: `${reportDir('my-hikes')}/backup-form.png` });
  const file = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Make backup' }).click();
  const got = await file;
  expect(got.suggestedFilename()).toMatch(/^tempest-hikes-\d{4}-\d\d-\d\d\.json$/);
  const path = await got.path();
  expect(readFileSync(path, 'utf8')).not.toContain('Garibaldi');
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
  await tab(page, /^Saved$/).click();
  await expect(card.getByText('Your hikes could not be read from this phone.')).toBeVisible();
  // Something else is refused.
  await card.getByLabel('Backup file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(card.locator('.route-said')).toHaveText('That file is not a Tempest backup.');
  await card.getByLabel('Backup file').setInputFiles(path);
  await card.getByLabel('Password of this backup').fill('marmot');
  await card.getByRole('button', { name: 'Restore' }).click();
  await expect(card.locator('.route-said')).toHaveText('That password does not open this backup.');
  await card.getByLabel('Password of this backup').fill('ptarmigan');
  await card.getByRole('button', { name: 'Restore' }).click();
  await expect(card.locator('.route-said')).toHaveText('1 hike added.');
  await expect(card.locator('.route-item-name')).toHaveText('Garibaldi Lake Trail');
  // The one that could not be read is still there.
  const kept = await page.evaluate(async () => {
    const names: string[] = [];
    for await (const n of (await (await navigator.storage.getDirectory()).getDirectoryHandle('tempest-hikes')).keys()) names.push(n);
    return names;
  });
  expect(kept.some((n) => n.startsWith('hikes-unread-'))).toBe(true);
});
