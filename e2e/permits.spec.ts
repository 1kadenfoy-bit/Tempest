// Area: maps
// A hike that needs a permit says so on its page, with the page of who gives it out (Kaden, Dec 31 2026: "Continue
// working", on the gaps left in the USA). Half Dome, from the built hikes of the US.
import { expect, findHike, openFind, test } from './fixtures';

test.use({ geolocation: { latitude: 37.74, longitude: -119.54 }, permissions: ['geolocation'] });

test('Half Dome says it needs a permit, and where to get one', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/?insets=47,34');
  await openFind(page);
  await findHike(page, 'Half Dome');
  const card = page.locator('#sheet');
  await expect(card.locator('.check-tile').first()).toContainText('Permit or booking', { timeout: 60_000 });
  await expect(card.locator('.hike-about')).toContainText('while the cables are up');
  await expect(card.locator('.hike-permit')).toHaveAttribute('href', 'https://www.nps.gov/yose/planyourvisit/hdpermits.htm');
});
