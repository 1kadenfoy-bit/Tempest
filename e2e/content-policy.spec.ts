// Area: shared
import { expect, openFind, openMapLayer, openTrips, pickLayer, test } from './fixtures';

// The page's content policy (tools/vite-plugin-content-policy.ts): the browser
// refuses to run anything but the app's own files, and the app itself never
// runs into it. Service workers and WebAssembly are in play, as on the phone.
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

test('content policy: every layer works under it, and a script slipped into the page does not run', async ({ page }) => {
  const refused: string[] = [];
  page.on('console', (m) => { if (/content security policy/i.test(m.text())) refused.push(m.text()); });
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 60_000 });
  // Rivers since Dec 26 2026 (Kaden: "Start implementing it").
  for (const name of ['Temperature', 'Wind', 'Radar', 'Avalanche', 'Air quality', 'Sun', 'Clouds', 'Snow', 'Tides', 'Waves', 'Rivers', 'Precipitation']) {
    await pickLayer(page, name);
    await page.waitForTimeout(1500);
  }
  // Routes is Find and Trips, opened from the Map layer since Dec 25, 2026 (Kaden: "get rid of the 3 selector").
  await openFind(page);
  await page.waitForTimeout(1500);
  for (const open of [openTrips, openMapLayer]) { await open(page); await page.waitForTimeout(1500); }
  expect(refused).toEqual([]);

  // What a source's text would look like had it got past the app's own cleaning.
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.innerHTML = '<img src="data:," onerror="document.body.dataset.hacked=1"><a id="bad" href="javascript:document.body.dataset.hacked=1">x</a>';
    document.body.append(box);
    const s = document.createElement('script');
    s.textContent = 'document.body.dataset.hacked=1';
    document.body.append(s);
    document.getElementById('bad')!.click();
  });
  await expect.poll(() => refused.length).toBeGreaterThanOrEqual(3);
  expect(await page.evaluate(() => document.body.dataset.hacked)).toBeUndefined();
});
