// Area: data
import { expect, test, type BrowserContext, type Page, type Request } from './fixtures';

// What the app has downloaded is kept on the phone (Kaden, Dec 22 2026: make
// the app faster by keeping more of it): closing the app and opening it again
// asks for no weather piece twice, the next hours are there before the slider
// reaches them, and a file that changed on the server is read afresh.

test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'], serviceWorkers: 'block' });
test.skip(({ weather }) => weather === 'live', 'counts requests on recorded weather');

const PIECES = /openmeteo\.s3\.amazonaws\.com\/data_spatial\/.*\.om/;

const nameOf = (r: Request) => `${r.method()} ${r.url().split('data_spatial/')[1]} ${r.headers().range ?? ''}`;
/** Every weather piece asked for (its file and range), and those that came. */
function watchPieces(context: BrowserContext): { asked: string[]; came: Set<string> } {
  const asked: string[] = [], came = new Set<string>();
  context.on('request', (r) => { if (PIECES.test(r.url())) asked.push(nameOf(r)); });
  context.on('response', (r) => { if (PIECES.test(r.url()) && r.ok()) came.add(nameOf(r.request())); });
  return { asked, came };
}
/** No weather piece asked for during three seconds. */
async function calm(page: Page, asked: string[]) {
  for (let seen = -1; seen !== asked.length;) { seen = asked.length; await page.waitForTimeout(3000); }
}
async function open(context: BrowserContext, asked: string[]): Promise<Page> {
  const page = await context.newPage();
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 60_000 });
  await calm(page, asked);
  return page;
}
const filesOf = (asked: string[]) => new Set(asked.map((x) => x.split(' ')[1]!));

test('the next hours are ready, and opening the app again downloads no weather twice', async ({ context }) => {
  test.setTimeout(150_000);
  const { asked, came } = watchPieces(context);
  const first = await open(context, asked);
  const before = asked.length;
  // The recording lacks a piece of one later hour: that file is asked for again each time.
  const lacking = filesOf(asked.filter((x) => !came.has(x)));
  expect(lacking.size, 'files with a piece the recording lacks').toBeLessThanOrEqual(1);
  const whole = (x: string) => !lacking.has(x.split(' ')[1]!);
  expect(filesOf(asked).size, 'hours read: the one shown and the next ones').toBeGreaterThanOrEqual(10);
  // Six hours on: already there.
  const c = (await first.locator('#chart').boundingBox())!;
  const was = await first.locator('#cursor-time').textContent();
  await first.mouse.move(c.x + c.width * 0.6, c.y + c.height / 2);
  await first.mouse.down();
  await first.mouse.move(c.x + c.width * 0.6 - 45, c.y + c.height / 2, { steps: 5 });
  await expect(first.locator('#cursor-time')).not.toHaveText(was!);
  await first.waitForTimeout(1000);
  expect(asked.slice(before).filter(whole), 'asked while sliding through the next hours').toEqual([]);
  await first.mouse.up();
  await calm(first, asked);
  await first.close();

  const known = new Set(came);
  asked.length = 0;
  await open(context, asked);
  expect(asked.filter((x) => known.has(x) && whole(x)), 'asked for again after reopening').toEqual([]);
});

test('a weather file that changed on the server is read afresh', async ({ context }) => {
  test.setTimeout(150_000);
  const { asked } = watchPieces(context);
  await (await open(context, asked)).close();
  asked.length = 0;
  // From now on every file has a new tag, and a piece of the old one is refused, as the server does.
  await context.route(PIECES, async (route) => {
    const tag = '"changed"';
    const match = await route.request().headerValue('if-match');
    if (match && match !== tag) return route.fulfill({ status: 412, headers: { 'access-control-allow-origin': '*' }, body: 'Precondition Failed' });
    return route.fallback();
  });
  // Elsewhere, so pieces not kept are needed from the files already known.
  const page = await context.newPage();
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 60_000 });
  const heads = () => asked.filter((x) => x.startsWith('HEAD')).length;
  const known = heads();
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: object): void } }).tempestMap.jumpTo({ center: [-120.8, 49.07], zoom: 11 }));
  await expect.poll(heads, { message: 'a refused file’s size and tag asked for again', timeout: 30_000 }).toBeGreaterThan(known);
});

test.describe('terrain', () => {
  test.use({ serviceWorkers: 'allow' });
  test('terrain already seen is not downloaded again', async ({ context }) => {
    test.setTimeout(150_000);
    const asked: string[] = [];
    context.on('request', (r) => { if (r.serviceWorker() && r.url().includes('tiles.mapterhorn.com')) asked.push(r.url()); });
    const page = await context.newPage();
    // Flat ground for every tile, so the test does not depend on the terrain server.
    const flat = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = c.height = 512;
      const g = c.getContext('2d')!;
      g.fillStyle = 'rgb(130, 0, 0)';
      g.fillRect(0, 0, 512, 512);
      return c.toDataURL('image/webp', 1).split(',')[1]!;
    });
    await context.route('https://tiles.mapterhorn.com/**', (route) => route.fulfill({ contentType: 'image/webp', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(flat, 'base64') }));
    await page.goto('/?insets=47,34');
    await page.evaluate(() => navigator.serviceWorker.ready);
    // The worker answers from the next opening on.
    await page.reload();
    const seen = () => page.evaluate(async () => (await (await caches.open('tempest-seen-v1')).keys()).map((k) => k.url));
    await expect.poll(async () => (await seen()).filter((u) => u.includes('mapterhorn')).length, { timeout: 60_000 }).toBeGreaterThan(3);
    await calm(page, asked);
    const kept = new Set(await seen());
    // Only terrain and the map's letters and icons: never the hosted map's own pieces.
    expect([...kept].filter((u) => !/tiles\.mapterhorn\.com|protomaps\.github\.io/.test(u))).toEqual([]);
    asked.length = 0;
    await page.reload();
    await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 60_000 });
    await calm(page, asked);
    expect(asked.filter((u) => kept.has(u)), 'asked for again').toEqual([]);
  });
});
