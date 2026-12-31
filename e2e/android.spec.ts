// Area: interface
// The app installed on an Android phone (Kaden's Pixel, Dec 30 2026): the back
// gesture steps back inside the app. The Escape key stands in for it: Chrome
// sends both to the same place (app/shell/back.ts).
import { expect, test, openFind, openMapOptions } from './fixtures';

test.use({ viewport: { width: 412, height: 915 }, geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

test('back closes what is open, one thing at a time, then leaves the app', async ({ page }) => {
  await page.goto('/?insets=36,24');
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 45_000 });
  const body = page.locator('body'), back = () => page.keyboard.press('Escape');

  // A window over the pulled up card: the window first, then the card.
  await page.locator('#sheet-handle').click();
  await expect(body).toHaveAttribute('data-sheet', 'up');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/screens/android-card.png' });
  await page.locator('#layer-button').click();
  await expect(page.locator('.panel')).toBeVisible();
  await back();
  await expect(page.locator('.panel')).toHaveCount(0);
  await expect(body).toHaveAttribute('data-sheet', 'up');
  await back();
  await expect(body).toHaveAttribute('data-sheet', 'collapsed');

  // Find goes back to the map.
  await openFind(page);
  await expect(body).toHaveAttribute('data-page', 'find');
  await back();
  await expect(body).toHaveAttribute('data-page', 'map');

  // With nothing open, back is the phone's own, and a window opened later still closes.
  await back();
  await expect(body).toHaveAttribute('data-page', 'map');
  await expect(body).toHaveAttribute('data-sheet', 'collapsed');
  await openMapOptions(page);
  await page.screenshot({ path: 'test-results/screens/android-map-options.png' });
  await back();
  await expect(page.locator('.panel')).toHaveCount(0);
});
