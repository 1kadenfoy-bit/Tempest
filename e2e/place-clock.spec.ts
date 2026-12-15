// Area: interface
import { expect, test } from './fixtures';

// The clock follows the place (Interface rule 35, globe task 4). The map is
// held to BC until the globe, so a place outside BC comes through the test's
// own setup: the phone's location. The page runs on a BC clock, like Kaden's
// phone (playwright.config.ts).
const CLOCK = /^[A-Z][a-z]{2} \d{1,2}(:\d{2})? [AP]M/;

test.describe('a place in Switzerland', () => {
  test.use({ geolocation: { latitude: 46.02, longitude: 7.75 }, permissions: ['geolocation'] });

  test('times read in Zurich time, named, and the days start at Zurich midnight', async ({ page }) => {
    await page.goto('/?insets=47,34');
    await expect(page.locator('body')).toHaveAttribute('data-pin', /pending|ready/, { timeout: 60_000 });
    // The time bar names the zone the time is read in.
    await expect(page.locator('#cursor-time')).toHaveText(new RegExp(`${CLOCK.source}.* CES?T$`), { timeout: 60_000 });
    // (Kaden's Round 5 board, Dec 15 2026: card up has no subject line repeating the time, so only the time bar is read.)
    // The week strip counts days in Zurich: today's box starts at Zurich midnight, not Pacific.
    const todayStart = await page.evaluate(() => document.getElementById('week-days')!.dataset.today!);
    const zurichMidnight = await page.evaluate((iso) => {
      const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      return fmt.format(new Date(iso));
    }, todayStart);
    expect(zurichMidnight).toBe('00:00');
    await page.screenshot({ path: 'test-results/screens/place-clock-zurich.png' });
  });
});

test.describe('a place in BC', () => {
  test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

  test('nothing changes: no zone name, and days start at Pacific midnight', async ({ page }) => {
    await page.goto('/?insets=47,34');
    await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: 120_000 });
    await expect(page.locator('#cursor-time')).toHaveText(new RegExp(`${CLOCK.source}$`));
    const todayStart = await page.evaluate(() => document.getElementById('week-days')!.dataset.today!);
    const pacificMidnight = await page.evaluate((iso) => (
      new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Vancouver', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
    ), todayStart);
    expect(pacificMidnight).toBe('00:00');
  });
});
