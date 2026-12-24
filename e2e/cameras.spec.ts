// Area: weather
import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page, reportDir, openMapOptions } from './fixtures';

// The cameras overlay (Kaden, Dec 22, 2026: "add camera to the map overlays").
// The list is rows of the province's own, saved that day; the pictures are a
// stand-in, and Whistler's camera looking south gives none.
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'], serviceWorkers: 'block' });
const SHOTS = reportDir('cameras');
const LIST = readFileSync(new URL('../adapters/drivebc-cameras/fixtures/webcams-2026-12-22.csv', import.meta.url), 'utf8');
const PHOTO = readFileSync(new URL('./avalanche-test-photo.png', import.meta.url));
const SOUTH = /"(\d+)","519","Whistler Village Gate - S"/.exec(LIST)![1]!;

// The camera helper's files: a place in Switzerland and one beside a highway in Washington, as it wrote them that day.
const PEAK = ['gornergrat', 'foto-webcam', 'Gornergrat', 45.9834, 7.7842, 3089, '', 'https://www.foto-webcam.eu/webcam/gornergrat/', [['https://www.foto-webcam.eu/webcam/gornergrat/current/720.jpg', 'Matterhorn', 'W']]];
const PASS = ['1107', 'wa-highways', 'I-90 at Snoqualmie Summit', 47.4246, -121.4138, null, '', '', [['https://images.wsdot.wa.gov/sc/090vc05200.jpg', '', 'E'], ['https://images.wsdot.wa.gov/sc/090vc05201.jpg', 'Franklin Falls', 'W']]];
// Japan's volcano cameras have a new address every two minutes; a time without a picture answers with 10 by 10 dots.
const VOLCANO = ['30601', 'jp-volcanoes', 'Asamayama from Onioshi', 36.4417, 138.5367, 1345, '', '', [['https://www.data.jma.go.jp/vois/data/obs/camera/306_820078B4/TIME.jpg', '', '']]];
const DOTS = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAAAAACoWZBhAAAADElEQVR4nGNgoCcAAABuAAFIXXpjAAAAAElFTkSuQmCC', 'base64');
const COPIED: Record<string, unknown> = { index: { cells: ['5_45', '-125_45', '135_35'] }, '135_35': { places: [VOLCANO] }, '5_45': { places: [PEAK] }, '-125_45': { places: [PASS] } };

async function stub(context: BrowserContext) {
  const asked: string[] = [];
  await context.route('**/station-data/cameras/**', (r) => {
    const body = COPIED[/([^/]+)\.json/.exec(r.request().url())![1]!];
    return r.fulfill({ status: body ? 200 : 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body ?? null) });
  });
  await context.route(/www\.foto-webcam\.eu|images\.wsdot\.wa\.gov/, (r) =>
    r.fulfill({ status: 200, contentType: 'image/png', headers: { 'cross-origin-resource-policy': 'cross-origin' }, body: PHOTO }));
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
  await context.route(/player\.brownrice\.com|relay\.ozolio\.com|g1\.ipcamlive\.com|secure\.skircr\.com|i\.ytimg\.com|skaping\.s3\.gra\.io\.cloud\.ovh\.net|skapingcan\.quanteec\.com/, (r) => {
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
  await openMapOptions(page);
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

  // Away from every camera there are none. This was in Switzerland until Dec 22, 2026; moved to Norway
  // because Kaden asked that day for cameras wherever there are weather stations, Switzerland too.
  await jump(page, [10, 61], 9);
  await expect(page.locator('body')).toHaveAttribute('data-cameras', 'outside');
  await expect(page.locator('.camera-marker')).toHaveCount(0);
});

test('cameras: Japan’s newest picture, or the one before it', async ({ page, context }) => {
  await stub(context);
  const asked: string[] = [];
  await context.route('**/www.data.jma.go.jp/**', (r) => {
    asked.push(/(\d{14})\.jpg$/.exec(r.request().url())![1]!);
    return r.fulfill({ status: 200, contentType: 'image/png', headers: { 'cross-origin-resource-policy': 'cross-origin' }, body: asked.length === 1 ? DOTS : PHOTO });
  });
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ cameras: true })));
  await started(page);
  await jump(page, [138.53, 36.41], 10);
  await page.getByRole('button', { name: 'Camera Asamayama from Onioshi' }).click();
  const panel = page.getByRole('dialog', { name: 'Asamayama from Onioshi' });
  await expect(panel.locator('.camera-view[data-picture="ready"]')).toHaveCount(1);
  expect(asked).toHaveLength(2);
  expect(asked[0]! > asked[1]!).toBe(true);
  await expect(panel.locator('.camera-source')).toContainText('気象庁');
});

test('cameras: they cover the US and the Alps too, from the copied lists', async ({ page, context }) => {
  await stub(context);
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ cameras: true })));
  await started(page);
  await jump(page, [-121.41, 47.42], 9);
  await page.getByRole('button', { name: 'Camera I-90 at Snoqualmie Summit' }).click();
  const pass = page.getByRole('dialog', { name: 'I-90 at Snoqualmie Summit' });
  await expect(pass.locator('.panel-caption')).toHaveText('WSDOT');
  await expect(pass.locator('.camera-view[data-picture="ready"]')).toHaveCount(2);
  await expect(pass).toContainText('Looking west · Franklin Falls');
  await expect(pass.locator('.camera-frame a')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel')).toHaveCount(0);

  // foto-webcam.eu's picture shows here first; its terms ask that a tap on it opens its own page.
  await jump(page, [7.78, 45.99], 10);
  await page.getByRole('button', { name: 'Camera Gornergrat' }).click();
  const peak = page.getByRole('dialog', { name: 'Gornergrat' });
  await expect(peak.locator('.panel-caption')).toHaveText('foto-webcam.eu · 3,089 m');
  await expect(peak.locator('.camera-view[data-picture="ready"]')).toHaveCount(1);
  await expect(peak.locator('.camera-frame a')).toHaveAttribute('href', 'https://www.foto-webcam.eu/webcam/gornergrat/');
  await expect(peak.locator('.camera-source')).toContainText('www.foto-webcam.eu');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/camera-alps.png` });
});

test('cameras: a panorama falls back to the picture before, and slides sideways', async ({ page, context }) => {
  await stub(context);
  const asked: string[] = [];
  const wide = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="300"><rect width="1600" height="300" fill="gray"/></svg>');
  await context.route('**/skaping.s3.gra.io.cloud.ovh.net/**', (r) => {
    asked.push(r.request().url());
    // The newest is not there yet, as in the first minutes of each slot.
    if (asked.length === 1) return r.fulfill({ status: 403 });
    return r.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { 'cross-origin-resource-policy': 'cross-origin' }, body: wide });
  });
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ cameras: true })));
  await started(page);
  await jump(page, [-123.0761, 49.384], 13.5);
  await page.getByRole('button', { name: 'Camera Grouse Peak' }).click();
  const view = page.getByRole('dialog', { name: 'Grouse Peak' }).locator('.camera-view');
  await expect(view).toHaveAttribute('data-picture', 'ready');
  await expect(view).toHaveAttribute('data-shape', 'wide');
  expect(asked).toHaveLength(2);
  expect(asked[0]).not.toBe(asked[1]);
  const frame = await view.locator('.camera-frame').evaluate((f) => ({ over: f.scrollWidth - f.clientWidth, left: f.scrollLeft, tall: f.clientHeight }));
  expect(frame.over).toBeGreaterThan(200);
  expect(frame.left).toBeGreaterThan(100);
  expect(frame.tall).toBeGreaterThan(170);
});

test('cameras offline: the markers go and the switch needs a connection', async ({ page, context }) => {
  await stub(context);
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ cameras: true, theme: 'light' })));
  await started(page);
  await expect(page.locator('.camera-marker').first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: `${SHOTS}/map-light.png` });
  await context.setOffline(true);
  await expect(page.locator('.camera-marker')).toHaveCount(0);
  await openMapOptions(page);
  await expect(page.getByRole('dialog', { name: 'Map' }).getByRole('button', { name: 'Cameras' })).toBeDisabled();
  await context.setOffline(false);
});
