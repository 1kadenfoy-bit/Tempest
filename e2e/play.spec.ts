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
  // From here every piece of the map's files takes its time.
  await page.route(/\.om(\?|$)/, async (route) => { await new Promise((r) => { setTimeout(r, SLOW_MS); }); await route.fallback(); });
  // The map's hour and the clock, noted as they change.
  await page.evaluate(() => {
    const seen: { clock: string; map: string }[] = [];
    (window as unknown as { played: typeof seen }).played = seen;
    const look = () => {
      const clock = document.querySelector('#cursor-time')!.textContent!, map = document.body.dataset.fillStep!;
      if (seen.at(-1)?.clock !== clock) seen.push({ clock, map }); else seen.at(-1)!.map = map;
      requestAnimationFrame(look);
    };
    look();
  });
  await page.click('#play-button');
  const played = () => page.evaluate(() => (window as unknown as { played: { clock: string; map: string }[] }).played);
  await expect.poll(async () => (await played()).length, { timeout: 60_000 }).toBeGreaterThan(5);
  await page.click('#play-button');
  await expect(page.locator('#play-button')).toHaveAttribute('aria-label', 'Play through time');
  // Every hour the clock left had been drawn: one hour of the map for each hour of the clock, each an hour after the last.
  const hours = (await played()).slice(0, 5).map((s) => Date.parse(s.map));
  expect(hours.map((h) => (h - hours[0]!) / 3_600_000)).toEqual([0, 1, 2, 3, 4]);
});
