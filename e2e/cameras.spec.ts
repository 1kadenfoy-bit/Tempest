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

  const whistler = page.getByRole('button', { name: 'Camera Whistler Village Gate' });
  await expect(whistler).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Camera Duffey Lake Road' })).toBeVisible();
  // The resort's marker is a link to its own camera page, and the app shows none of its pictures (Kaden, Dec 21, 2026).
  const resort = page.getByRole('link', { name: 'Whistler Blackcomb live cameras' });
  await expect(resort).toHaveAttribute('href', /^https:\/\/www\.whistlerblackcomb\.com\//);
  await expect(resort).toHaveAttribute('target', '_blank');
  // Only the list so far: a picture is asked for when its camera is opened.
  expect(asked).toHaveLength(1);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/map.png` });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tempest.prefs.v1')!).cameras)).toBe(true);

  // Its panel; the pin stays where it was.
  const pinBefore = await page.locator('#place-text').textContent();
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
