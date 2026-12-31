// Area: interface
import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext } from './fixtures';

// M9 alerts: the badge and panel with ECCC's alerts stubbed from saved real
// answers (the live alerts change by the hour). Does not wait for the pin's
// forecast, so it runs when Open-Meteo is unreachable.
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'], serviceWorkers: 'block' });

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../adapters/eccc-alerts/fixtures/${name}`, import.meta.url), 'utf8')) as {
  features: { properties: Record<string, string | null> }[]; timeStamp: string;
};

/** A real yellow snowfall warning and a real special weather statement, moved to the present so they have not expired. */
function twoAlerts() {
  const warning = fixture('lethbridge-2026-11-17.json');
  const statement = fixture('calgary-2026-11-17.json');
  const shift = Date.now() - new Date(warning.timeStamp).getTime();
  const features = [...statement.features, ...warning.features].map((f) => {
    const p = { ...f.properties };
    for (const k of ['publication_datetime', 'expiration_datetime', 'validity_datetime', 'event_end_datetime']) {
      if (p[k]) p[k] = new Date(new Date(p[k]!).getTime() + shift).toISOString();
    }
    return { ...f, properties: p };
  });
  return { ...warning, features, numberMatched: features.length, numberReturned: features.length };
}

async function stub(context: BrowserContext, body: unknown) {
  const asked: string[] = [];
  await context.route('**/api.weather.gc.ca/collections/weather-alerts/**', (r) => {
    asked.push(r.request().url());
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
  return asked;
}

test('alerts at the pin: badge with the count, panel with one row per alert as issued', async ({ page, context }) => {
  const asked = await stub(context, twoAlerts());
  await page.goto('/?insets=47,34');
  const badge = page.locator('#alert-badge');
  await expect(badge).toBeVisible({ timeout: 45_000 });
  // A round button at the left of the layer pill with how many there are (Kaden, Dec 24 2026: "Move the notification
  // icon back to the left of the layer selection"; for part of that day it was a line of words under the pill).
  await expect(badge.locator('.alert-count')).toHaveText('2');
  await expect(badge.locator('.alert-icon')).toBeVisible();
  expect((await badge.boundingBox())!).toMatchObject({ x: 12, y: 55, width: 56, height: 56 });
  // The pin's point, without shapes.
  const q = new URL(asked[0]!).searchParams;
  expect(q.get('bbox')).toBe('-122.94810,49.38990,-122.94790,49.39010');
  expect(q.get('skipGeometry')).toBe('true');

  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'test-results/screens/m9-alert-badge.png' });
  await badge.click();
  const panel = page.getByRole('dialog', { name: 'Notification Centre' });
  await expect(panel).toBeVisible();
  const rows = panel.locator('.alert-row');
  await expect(rows).toHaveCount(2);
  // Most severe first: the yellow warning, then the statement (no colour level).
  await expect(rows.nth(0).locator('.alert-title')).toHaveText('snowfall warning');
  await expect(rows.nth(0).locator('.alert-level')).toHaveText('yellow warning');
  await expect(rows.nth(0).locator('.alert-area')).toHaveText('City of Lethbridge');
  await expect(rows.nth(0).locator('.alert-times')).toHaveText(/^Issued \w{3} \d{1,2}(:\d\d)? [AP]M · Expires \w{3} \d{1,2}(:\d\d)? [AP]M$/);
  await expect(rows.nth(1).locator('.alert-title')).toHaveText('special weather statement');
  // ECCC's full message, word for word ("the app should explain what the warning is", Kaden, Dec 25 2026).
  const message = String(fixture('lethbridge-2026-11-17.json').features[0]!.properties.alert_text_en).trim();
  expect(await rows.nth(0).locator('.alert-message').textContent()).toBe(message);
  await expect(rows.nth(0).locator('.alert-message')).toBeVisible();
  // ECCC's legend colours: yellow for the warning, grey for the statement.
  expect(await rows.nth(0).locator('.alert-swatch').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(255, 255, 0)');
  expect(await rows.nth(1).locator('.alert-swatch').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(219, 219, 219)');
  const link = rows.nth(0).getByRole('link', { name: 'Read on weather.gc.ca' });
  // ECCC's page for the pin; the province page it linked to is gone ("I get a 404 error", Kaden, Dec 25 2026).
  await expect(link).toHaveAttribute('href', 'https://weather.gc.ca/en/location/index.html?coords=49.390,-122.948');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(panel.locator('.alert-source')).toHaveText(/^Environment and Climate Change Canada · fetched \d{1,2}(:\d\d)? [AP]M$/);
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/screens/m9-alerts.png' });
});

test('no alerts at the pin: a plain bell, and a panel that says so', async ({ page, context }) => {
  const asked = await stub(context, fixture('north-shore-2026-11-17.json'));
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-alerts', '0', { timeout: 45_000 });
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  const badge = page.locator('#alert-badge');
  // The button is always there, a plain bell with nothing in force (Kaden, Dec 24 2026: back at the left of the layers).
  await expect(badge).toHaveAttribute('data-count', '0');
  await expect(badge.locator('.alert-count')).toBeHidden();
  await expect(badge.locator('.alert-bell')).toBeVisible();
  await badge.click();
  const panel = page.getByRole('dialog', { name: 'Notification Centre' });
  await expect(panel.locator('.alert-none')).toHaveText('No alerts in force at the pin.');
  await expect(panel.locator('.alert-source')).toContainText('Environment and Climate Change Canada');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/screens/m9-alerts-none.png' });
});

test.describe('in the US', () => {
  test.use({ geolocation: { latitude: 46.79, longitude: -121.74 } });
  // Kaden, Dec 27 2026: "I'd like to now include USA in the mix".
  test('the National Weather Service’s alerts at the pin, as issued', async ({ page, context }) => {
    const eccc = await stub(context, fixture('north-shore-2026-11-17.json'));
    const saved = JSON.parse(readFileSync(new URL('../adapters/nws-alerts/fixtures/three-2026-12-30.json', import.meta.url), 'utf8')) as { features: { properties: Record<string, string | null> }[] };
    const shift = Date.now() - new Date('2026-12-31T03:15:00Z').getTime();
    for (const { properties: p } of saved.features) for (const k of ['sent', 'expires', 'ends']) if (p[k]) p[k] = new Date(new Date(p[k]!).getTime() + shift).toISOString();
    const asked: string[] = [];
    await context.route('**/api.weather.gov/alerts/**', (r) => { asked.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'application/geo+json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(saved) }); });
    await page.goto('/?insets=47,34');
    await expect(page.locator('#alert-badge .alert-count')).toHaveText('3', { timeout: 45_000 });
    expect(asked[0]).toContain('point=46.7900,-121.7400');
    // Far from the border Canada's service is not asked.
    expect(eccc).toEqual([]);
    await page.locator('#alert-badge').click();
    const panel = page.getByRole('dialog', { name: 'Notification Centre' }), first = panel.locator('.alert-row').first();
    await expect(first.locator('.alert-title')).toHaveText('Winter Storm Warning');
    await expect(first.locator('.alert-message')).toContainText('* WHAT...Heavy snow. Additional snow accumulations up to 8 inches. Winds gusting as high as 55 mph.');
    await expect(first.getByRole('link', { name: 'Read on weather.gov' })).toHaveAttribute('href', 'https://forecast.weather.gov/MapClick.php?lat=46.7900&lon=-121.7400');
    await expect(panel.locator('.alert-source')).toHaveText(/^US National Weather Service · fetched /);
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'test-results/screens/m9-alerts-us.png' });
  });
});
