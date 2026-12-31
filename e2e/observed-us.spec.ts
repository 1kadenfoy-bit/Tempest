// Area: data
// The rain already measured, in the US: the river forecast centres' totals fill
// the precipitation layer's past at the pin, as ECCC's do in Canada (Kaden,
// Dec 27 2026: "make all of North America unified"). No recorded set holds
// them, so the service's answer is made up here in its own form: 2 inches in
// the last whole day, 3 in the last two.
import { expect, pickLayer, test } from './fixtures';

test.use({ weather: 'world', serviceWorkers: 'block', geolocation: { latitude: 39.1869, longitude: -106.8183 }, permissions: ['geolocation'] });

test('at Aspen the past is what the US centres measured, and ECCC is not asked', async ({ page }) => {
  let ecccAsked = 0, asked = 0;
  await page.route(/geo\.weather\.gc\.ca.*HRDPA/, (r) => { ecccAsked++; return r.abort(); });
  await page.route(/obs\/rfc_qpe\/MapServer\/identify/, async (r) => {
    asked++;
    const now = await page.evaluate(() => Date.now());
    const noon = new Date(Math.floor((now - 12 * 3_600_000) / 86_400_000) * 86_400_000 + 12 * 3_600_000);
    const end = `${noon.getUTCMonth() + 1}/${noon.getUTCDate()}/${noon.getUTCFullYear()} 12:00:00 PM`;
    const file = (id: number, name: string, inches: string) => [
      { layerId: id, attributes: { name, idp_issueddate: end } }, { layerId: id + 1, attributes: { name, 'Service Pixel Value': inches } },
    ];
    return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ results: [...file(31, 'day', '2'), ...file(35, 'two', '3')] }) });
  });
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.pin === 'ready', null, { timeout: 60_000 });
  await pickLayer(page, 'Precipitation');
  await expect(page.locator('body')).toHaveAttribute('data-past-steps', '48');
  await expect(page.locator('#summary-before-label')).toContainText('observed', { timeout: 60_000 });
  expect(asked).toBe(1);
  expect(ecccAsked).toBe(0);
  await page.screenshot({ path: 'test-results/observed-us.png' });
});
