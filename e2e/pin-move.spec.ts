// Area: weather
// Moving the pin (Kaden, Dec 21, 2026: a tapped spot "will read the temp
// sometimes immediately and then just starts loading and after sometime
// displaying the same value").
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures';

type W = { tempestMap: { jumpTo(o: unknown): void; project(c: [number, number]): { x: number; y: number }; getCanvas(): HTMLCanvasElement }; said: string[] };

// The pin's label has no unit letter (Kaden, Dec 23 2026: the always-3D mockup's scheme).

/** Every different thing the pin says from now on: "wheel", or its value. */
const listen = (page: Page) => page.evaluate(() => {
  const w = window as unknown as W;
  w.said = [];
  const el = document.querySelector('.pin-readout')!;
  const note = () => {
    const now = el.getAttribute('data-loading') === 'true' ? 'wheel' : el.querySelector('strong')?.textContent ?? '';
    if (w.said[w.said.length - 1] !== now) w.said.push(now);
  };
  new MutationObserver(note).observe(el, { attributes: true, childList: true, subtree: true, characterData: true });
});
const said = (page: Page) => page.evaluate(() => (window as unknown as W).said);
const tap = async (page: Page, at: [number, number]) => {
  const p = await page.evaluate((c) => { const m = (window as unknown as W).tempestMap, r = m.getCanvas().getBoundingClientRect(), q = m.project(c); return { x: q.x + r.x, y: q.y + r.y }; }, at);
  await page.mouse.click(p.x, p.y);
};

/** Every place's forecast, as the point service answers: 10° north of 49.45, −10° south of it, the same at every height and hour, once `before` is done. */
const pinForecasts = (page: Page, context: BrowserContext, before: (lat: number) => Promise<void>) =>
  context.route((u) => u.hostname === 'api.open-meteo.com' && u.pathname === '/v1/forecast' && !u.searchParams.get('latitude')!.includes(','), async (route) => {
    const q = new URL(route.request().url()).searchParams;
    const lat = Number(q.get('latitude'));
    const day = Math.floor((await page.evaluate(() => Date.now())) / 86_400_000) * 86_400;
    const time = Array.from({ length: 24 * 12 }, (_, i) => day - 2 * 86_400 + i * 3600);
    const value = (v: string) => (v.startsWith('temperature') ? (lat > 49.45 ? 10 : -10) : v.startsWith('geopotential') ? 44_330 * (1 - (Number(/_(\d+)hPa/.exec(v)![1]) / 1013.25) ** 0.1903) : v.startsWith('relative') ? 50 : 0);
    await before(lat);
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ latitude: lat, longitude: Number(q.get('longitude')), hourly: { time, ...Object.fromEntries(q.get('hourly')!.split(',').map((v) => [v, time.map(() => value(v))])) } }) }).catch(() => undefined);
  });

test('a tap next door keeps a value on the pin; a tap farther off never shows the last place\u2019s', async ({ page, context }) => {
  test.setTimeout(150_000);
  let answered = 0;
  await pinForecasts(page, context, async () => { await new Promise((r) => setTimeout(r, 700)); answered += 1; });
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ layer: 'temperature' })));
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 60_000 });
  await page.evaluate(() => (window as unknown as W).tempestMap.jumpTo({ center: [-123.0, 49.43], zoom: 11 }));
  const value = page.locator('.readout-text strong');
  await tap(page, [-123.01, 49.42]);
  await expect(value).toHaveText('−10°', { timeout: 30_000 });
  await expect(page.locator('body')).toHaveAttribute('data-series-complete', 'true', { timeout: 30_000 });

  // About 600 m away, inside one 2.5 km model cell: once the height is read, the value stays through the request.
  await listen(page);
  const before = answered;
  await tap(page, [-123.003, 49.424]);
  await expect.poll(() => answered, { timeout: 20_000 }).toBeGreaterThan(before);
  await expect(page.locator('body')).toHaveAttribute('data-series-complete', 'true', { timeout: 30_000 });
  const near = await said(page);
  expect(near.join(' ')).toMatch(/^(wheel )?−10°$/);

  // About 7 km away, where it is 10°: the wheel, then its own value, and never the last place's.
  await listen(page);
  await tap(page, [-123.0, 49.48]);
  await expect(value).toHaveText('10°', { timeout: 30_000 });
  expect(await said(page)).toEqual(['wheel', '10°']);
});

// Some connections to the point service never open (Dec 30, 2026); the pin waited 15 s for one, and a tap close by answered at once.
test('a pin whose request gets no answer asks again and shows its forecast within seconds', async ({ page, context }) => {
  test.setTimeout(120_000);
  let north = 0;
  // North of 49.45 the first request is never answered.
  await pinForecasts(page, context, async (lat) => { if (lat > 49.45 && ++north === 1) await new Promise((r) => setTimeout(r, 40_000)); });
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ layer: 'temperature' })));
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 60_000 });
  await page.evaluate(() => (window as unknown as W).tempestMap.jumpTo({ center: [-123.0, 49.46], zoom: 11 }));
  await tap(page, [-123.0, 49.48]);
  await expect.poll(() => north, { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(page.locator('.readout-text strong')).toHaveText('10°', { timeout: 10_000 });
});

// Finding the phone can take seconds; a place tapped meanwhile was moved to the phone's place when the answer came.
test('a place tapped while the phone is still finding itself stays', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { answer?: () => void };
    navigator.geolocation.getCurrentPosition = (found) => { w.answer = () => found({ coords: { latitude: 49.3895, longitude: -122.948 } } as GeolocationPosition); };
    localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: { lng: -123.05, lat: 49.4, label: 'Before' } }));
  });
  const answer = () => page.evaluate(() => { const w = window as unknown as { answer?: (() => void) | undefined }; w.answer?.(); w.answer = undefined; });
  await page.goto('/?insets=47,34');
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { answer?: unknown }).answer), { timeout: 60_000 }).toBe('function');
  await answer();
  const place = page.locator('#place-text');
  await expect(place).toContainText('Your location', { timeout: 30_000 });
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 60_000 });

  await page.click('#locate');
  await page.mouse.click(120, 300);
  await expect(place).not.toContainText('Your location');
  await answer();
  await expect(page.locator('#locate')).not.toHaveAttribute('data-busy', 'true');
  await expect(place).not.toContainText('Your location');

  // Nothing tapped meanwhile: the phone's place, as asked.
  await page.click('#locate');
  await answer();
  await expect(place).toContainText('Your location');
});

// Kaden, Dec 27 2026: "pin locations seem to not look correctly located when placed (like floating or just off of location). When
// moving around to look at the pin it appears to move". The heights came after the tap, and the pin waited for the next pan.
test('a pin dropped before the finer heights came stays on its spot when they do', async ({ page, context }) => {
  type M = { once(e: 'render', f: () => void): void; loaded(): boolean; isMoving(): boolean; jumpTo(o: object): void; project(c: [number, number]): { x: number; y: number }; queryTerrainElevation(c: [number, number]): number | null };
  let letIn = () => {};
  const gate = new Promise<void>((r) => { letIn = r; });
  let held = 0;
  await page.goto('/?insets=47,34&3d');
  await page.waitForFunction(() => (window as unknown as { tempestMap?: M }).tempestMap?.loaded() && document.body.dataset.idle === 'true', undefined, { timeout: 60_000 });
  await context.route(/tiles\.mapterhorn\.com/, async (r) => { held += 1; await gate; await r.fallback(); });
  await page.evaluate(() => (window as unknown as { tempestMap: M }).tempestMap.jumpTo({ center: [-123.04, 49.9], zoom: 13 }));
  await expect.poll(() => held).toBeGreaterThan(0);
  await page.mouse.click(60, 460);
  /** Where the pin stands; `drawn`: if it is off its spot, in the next picture the map draws by itself. */
  const look = (drawn = false) => page.evaluate((drawn) => {
    const m = (window as unknown as { tempestMap: M }).tempestMap;
    const measure = () => {
      const r = document.querySelector('.pin-dot')!.getBoundingClientRect();
      const p = (JSON.parse(localStorage.getItem('tempest.prefs.v1')!) as { lastPin: { lng: number; lat: number } }).lastPin, at = m.project([p.lng, p.lat]);
      return { off: Math.hypot(r.x + r.width / 2 - at.x, r.y + r.height / 2 - at.y), height: m.queryTerrainElevation([p.lng, p.lat]) ?? 0, y: at.y };
    };
    const now = measure();
    return !drawn || now.off < 2 ? now : new Promise<typeof now>((done) => m.once('render', () => done(measure())));
  }, drawn);
  // The tap's pin is down: a slow machine takes a moment over it.
  await page.waitForFunction(() => !!(JSON.parse(localStorage.getItem('tempest.prefs.v1') ?? '{}') as { lastPin?: unknown }).lastPin, undefined, { timeout: 20_000 });
  const before = await look();
  expect(before.off).toBeLessThan(2);
  letIn();
  // The ground moves under the pin, by enough to see, and the pin goes with it though the map stands still.
  await expect.poll(async () => Math.abs((await look()).y - before.y), { timeout: 60_000 }).toBeGreaterThan(3);
  // In the next picture, not within 5 s: the new heights are known before they are drawn, and GitHub's machines can take longer
  // than that to draw one, with the pin still on the ground on screen (Kaden, Dec 31 2026: "Change it").
  expect((await look(true)).off).toBeLessThan(2);
});
