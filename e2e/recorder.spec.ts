// Area: performance
import { readFileSync } from 'node:fs';
import { expect, openSettings, test } from './fixtures';
import type { Recording } from '../core/perf/recording';

// The performance recorder (Settings, Performance; Kaden, Dec 27): on, use the
// app, close and open it, stop, share. The file holds no place.
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

test('records use across a reopening, and shares a file without places', async ({ page }) => {
  test.setTimeout(240_000);
  const ready = async () => {
    await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 90_000 });
    await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 90_000 });
  };
  await page.goto('/?insets=47,34');
  await ready();
  await expect(page.locator('#recording')).toHaveCount(0);
  const panel = await openSettings(page);
  await panel.locator('#start-recording').click();
  await expect(page.locator('#recording')).toContainText('Recording 0:');
  await expect(page.locator('.panel')).toHaveCount(0);

  await page.mouse.move(195, 330);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(195 - i * 10, 330); await page.waitForTimeout(60); }
  await page.mouse.up();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'test-results/screens/recorder-on.png' });
  // A finger whose lift is never heard (Kaden's second recording, Jan 1, 2027): what comes after is still written down by itself.
  await page.evaluate(() => document.querySelector('#map canvas')!.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 99, isPrimary: true, bubbles: true, clientX: 195, clientY: 330 })));
  await page.click('#layer-button');
  await page.waitForTimeout(500);
  await page.getByRole('dialog', { name: 'Layers' }).getByRole('button', { name: 'Tides' }).click();
  await page.waitForTimeout(3000);

  await page.reload();
  await expect(page.locator('#recording')).toBeVisible({ timeout: 60_000 });
  await ready();
  await page.click('#recording');
  const card = page.getByRole('dialog', { name: 'Performance recording' });
  await expect(card).toBeVisible();
  await expect(page.locator('#recording')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/screens/recorder-card.png' });

  const got = page.waitForEvent('download');
  await card.locator('.rec-share').click();
  const text = readFileSync(await (await got).path(), 'utf8');
  const r = JSON.parse(text) as Recording;
  expect(r.sessions).toHaveLength(2);
  expect(r.sessions.some((s) => s.cutOff)).toBe(false);
  expect(r.sessions[1]!.open?.firstMap).toBeGreaterThan(0);
  const what = r.actions.map((a) => a.what);
  expect(what).toContain('Pan the map');
  expect(what).toContain('Tap: layer button');
  expect(what).toContain('Switch to tide');
  expect(r.actions.find((a) => a.what === 'Pan the map')!.steps.length).toBeGreaterThan(0);
  expect(r.sessions[0]!.byLayer!.tide!.seconds).toBeGreaterThan(1);
  expect(Object.values(r.sessions[0]!.byLayer!).reduce((n, l) => n + l.mapDraws, 0)).toBeGreaterThan(0);
  expect(text).not.toMatch(/49\.\d{2}|122\.\d{2}|lat|https?:/i);

  await card.locator('.rec-delete').click();
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('tempest.recording.v1'))).toBeNull();
});
