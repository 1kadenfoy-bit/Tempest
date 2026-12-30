// Area: weather
// Play shows every hour on the map before the clock moves on (Kaden, Dec 27,
// 2026: "check that the map updates in real time with the play button").
// The clock used to run on by itself, and hours that were slow to come were
// dropped, so on a phone the map stood still while the time went by.
import { expect, test } from './fixtures';

/** Slower than the 0.7 s an hour is shown for. */
const SLOW_MS = 1500;
test.use({ serviceWorkers: 'block' });

test('play waits for a slow hour, and shows them all in order', async ({ page }) => {
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-fill', 'ready', { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 60_000 });
  // From here every piece of the map's files takes its time.
  await page.route(/\.om(\?|$)/, async (route) => { await new Promise((r) => { setTimeout(r, SLOW_MS); }); await route.fallback(); });
  // Every hour the clock says and every hour the map draws, noted as they change.
  await page.evaluate(() => {
    const seen = { clocks: [] as string[], maps: [] as string[], ahead: 0 };
    (window as unknown as { played: typeof seen }).played = seen;
    const note = (list: string[], v: string) => { if (list.at(-1) !== v) list.push(v); };
    const look = () => {
      note(seen.clocks, document.querySelector('#cursor-time')!.textContent!);
      note(seen.maps, document.body.dataset.fillStep!);
      // How far the clock has got in front of the map. An hour that was here already may be drawn a frame before the clock's words change.
      seen.ahead = Math.max(seen.ahead, seen.clocks.length - seen.maps.length);
      requestAnimationFrame(look);
    };
    look();
  });
  await page.click('#play-button');
  const played = () => page.evaluate(() => (window as unknown as { played: { clocks: string[]; maps: string[]; ahead: number } }).played);
  await expect.poll(async () => (await played()).clocks.length, { timeout: 60_000 }).toBeGreaterThan(5);
  await page.click('#play-button');
  await expect(page.locator('#play-button')).toHaveAttribute('aria-label', 'Play through time');
  const { maps, ahead } = await played();
  // The clock is never more than the hour being read in front of the map, and the map leaves no hour out.
  expect(ahead).toBeLessThanOrEqual(1);
  const hours = maps.slice(0, 5).map((m) => Date.parse(m));
  expect(hours.map((h) => (h - hours[0]!) / 3_600_000)).toEqual([0, 1, 2, 3, 4]);
});
