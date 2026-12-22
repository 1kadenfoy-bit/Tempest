// Area: weather
import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page, reportDir } from './fixtures';

// The cameras overlay (Kaden, Dec 22, 2026: "add camera to the map overlays").
// The list is rows of the province's own, saved that day; the pictures are a
// stand-in, and Whistler's camera looking south gives none.
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'], serviceWorkers: 'block' });
const SHOTS = reportDir('cameras');
const LIST = readFileSync(new URL('../adapters/drivebc-cameras/fixtures/webcams-2026-12-22.csv', import.meta.url), 'utf8');
const PHOTO = readFileSync(new URL('./avalanche-test-photo.png', import.meta.url));
const SOUTH = /"(\d+)","519","Whistler Village Gate - S"/.exec(LIST)![1]!;

async function stub(context: BrowserContext) {
  const asked: string[] = [];
  await context.route('**/catalogue.data.gov.bc.ca/**', (r) => {
    asked.push(r.request().url());
    return r.fulfill({ status: 200, contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' }, body: LIST });
  });
  await context.route('**/www.drivebc.ca/images/**', (r) => {
    const url = r.request().url();
    asked.push(url);
    if (url.includes(`/${SOUTH}.jpg`)) return r.fulfill({ status: 404 });
    return r.fulfill({ status: 200, contentType: 'image/png', headers: { 'cross-origin-resource-policy': 'cross-origin' }, body: PHOTO });
  });
  // The resorts' pictures, from whichever address each has.
  await context.route(/player\.brownrice\.com|relay\.ozolio\.com|g1\.ipcamlive\.com|secure\.skircr\.com/, (r) => {
    asked.push(r.request().url());
    return r.fulfill({ status: 200, contentType: 'image/png', headers: { 'cross-origin-resource-policy': 'cross-origin' }, body: PHOTO });
  });
  return asked;
}

async function started(page: Page) {
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 45_000 });
  await jump(page, [-122.71, 50.25], 8.8);
}
const jump = (page: Page, center: [number, number], zoom: number) =>
  page.evaluate((o) => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo(o), { center, zoom });

test('cameras: switch on, a marker per place, tap one for its pictures', async ({ page, context }) => {
  const asked = await stub(context);
  await started(page);
  // Off until switched on, and nothing asked.
  await expect(page.locator('.camera-marker')).toHaveCount(0);
  expect(asked).toEqual([]);
  await page.click('#map-layers');
  const sw = page.getByRole('dialog', { name: 'Map' }).getByRole('button', { name: 'Cameras' });
  await expect(sw).toHaveAttribute('aria-pressed', 'false');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-pressed', 'true');
  await sw.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/map-panel.png` });
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel')).toHaveCount(0);

  // The highest first where they would touch: the resort's cameras, then the highway's.
  await expect(page.getByRole('button', { name: 'Camera 7th Heaven' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Camera Duffey Lake Road' })).toBeVisible();
  // Only the list so far: a picture is asked for when its camera is opened.
  expect(asked).toHaveLength(1);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/map.png` });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tempest.prefs.v1')!).cameras)).toBe(true);

  // Closer in, each of the resort's cameras has its own marker, and a tap opens that camera's picture
  // in the camera panel. Until Dec 22, 2026 the resort had one marker, a link to its website; changed
  // because Kaden asked that day for "the normal camera window … a preview of the exact camera you clicked".
  const pinBefore = await page.locator('#place-text').textContent();
  await jump(page, [-122.921, 50.085], 11.2);
  for (const name of ['Whistler Peak', '7th Heaven', 'Rendezvous Lodge']) await expect(page.getByRole('button', { name: `Camera ${name}` })).toBeVisible();
  await expect(page.locator('a.camera-marker')).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/map-resort.png` });
  await page.getByRole('button', { name: 'Camera Roundhouse Lodge' }).click();
  const resort = page.getByRole('dialog', { name: 'Roundhouse Lodge' });
  await expect(resort.locator('.panel-caption')).toHaveText('Whistler Blackcomb · 1,850 m');
  await expect(resort.locator('.camera-view[data-picture="ready"]')).toHaveCount(1);
  expect(asked.slice(1).map((u) => u.split('?')[0])).toEqual(['https://player.brownrice.com/snapshot/whistlerroundhouse']);
  await expect(resort.locator('.camera-source')).toContainText('Picture from Whistler Blackcomb');
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel')).toHaveCount(0);

  // A highway camera's panel; the pin stays where it was.
  await jump(page, [-122.95, 50.115], 13);
  const whistler = page.getByRole('button', { name: 'Camera Whistler Village Gate' });
  await whistler.click();
  const panel = page.getByRole('dialog', { name: 'Whistler Village Gate' });
  await expect(panel.locator('.panel-caption')).toHaveText('DriveBC · 674 m');
  const views = LIST.split('\n').filter((l) => l.includes('"519"')).length;
  await expect(panel.locator('.camera-view')).toHaveCount(views);
  await expect(panel.locator('.camera-view[data-picture="ready"]')).toHaveCount(views - 1);
  // The camera without a picture says so.
  await expect(panel.locator(`[data-view="${SOUTH}"]`)).toContainText('No picture from this camera just now.');
  await expect(panel).toContainText('Looking north');
  await expect(panel.locator('.camera-source')).toContainText('Open Government Licence');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/camera.png` });
  await page.keyboard.press('Escape');
  await expect(page.locator('#place-text')).toHaveText(pinBefore ?? '');

  // Zoomed out over BC the markers never cover each other, and the list is not asked for again.
  await jump(page, [-122.5, 50.0], 6);
  await expect.poll(() => page.locator('.camera-marker').count()).toBeGreaterThan(1);
  await page.waitForFunction(() => /^\d+$/.test(document.body.dataset.cameras ?? ''));
  const at = await page.locator('.camera-marker').evaluateAll((ms) => ms.map((m) => { const b = m.getBoundingClientRect(); return [b.x, b.y] as const; }));
  at.forEach((a, i) => at.slice(i + 1).forEach((b) => expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(36)));
  expect(asked.filter((u) => u.includes('catalogue'))).toHaveLength(1);

  // Away from BC there are none.
  await jump(page, [7.75, 46.0], 9);
  await expect(page.locator('body')).toHaveAttribute('data-cameras', 'outside');
  await expect(page.locator('.camera-marker')).toHaveCount(0);
});

test('cameras offline: the markers go and the switch needs a connection', async ({ page, context }) => {
  await stub(context);
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ cameras: true, theme: 'light' })));
  await started(page);
  await expect(page.locator('.camera-marker').first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: `${SHOTS}/map-light.png` });
  await context.setOffline(true);
  await expect(page.locator('.camera-marker')).toHaveCount(0);
  await page.click('#map-layers');
  await expect(page.getByRole('dialog', { name: 'Map' }).getByRole('button', { name: 'Cameras' })).toBeDisabled();
  await context.setOffline(false);
});
