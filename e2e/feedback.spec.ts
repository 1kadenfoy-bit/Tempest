// Area: performance
import type { Page } from '@playwright/test';
import { expect, openSettings, test } from './fixtures';
import type { Report } from '../core/feedback/report';

// The temporary tester feedback (Kaden, Dec 31 2026). GitHub is stood in for:
// no test ever writes to the real repository.
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'] });

const key = `github_pat_${'a1B2'.repeat(10)}`;
const link = `/?insets=47,34#tester=${key}.2099-01-01`;

interface Saved { path: string; auth: string | undefined; content: string }

/** Stands in for GitHub: keeps what is saved, answers as told. */
async function github(page: Page, status: () => number = () => 201): Promise<Saved[]> {
  const saved: Saved[] = [];
  await page.context().route('https://api.github.com/**', async (r) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, content-type', 'access-control-allow-methods': 'GET, PUT' };
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (req.method() === 'PUT' && status() === 201) saved.push({ path: req.url().split('/contents/')[1]!, auth: (await req.allHeaders()).authorization, content: (req.postDataJSON() as { content: string }).content });
    return r.fulfill({ status: req.method() === 'PUT' ? status() : 200, headers: cors, json: {} });
  });
  return saved;
}

const report = (s: Saved[]) => JSON.parse(Buffer.from(s.find((x) => x.path.endsWith('/report.json'))!.content, 'base64').toString('utf8')) as Report;

async function ready(page: Page) {
  await expect(page.locator('body')).toHaveAttribute('data-pin', 'ready', { timeout: 90_000 });
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 90_000 });
}

test('the private link turns the button on; a marked comment goes out with its picture', async ({ page }) => {
  test.setTimeout(240_000);
  const saved = await github(page);
  await page.goto('/?insets=47,34');
  await ready(page);
  await expect(page.locator('.fb-tab')).toHaveCount(0);

  await page.goto('about:blank');
  await page.goto(link);
  await ready(page);
  await expect(page.locator('.fb-tab')).toBeVisible();
  expect(page.url()).not.toContain('tester');
  await page.screenshot({ path: 'test-results/screens/feedback-tab.png' });

  await page.click('.fb-tab');
  const form = page.getByRole('dialog', { name: 'Feedback' });
  await expect(form).toBeVisible({ timeout: 20_000 });
  await form.locator('.fb-picture').click({ position: { x: 150, y: 420 } });
  await form.getByLabel('Comment 1').fill('This number looks wrong');
  await page.screenshot({ path: 'test-results/screens/feedback-form.png' });
  await form.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(form).toContainText('Sent. Thank you!');

  expect(saved.map((s) => s.path.split('/').pop())).toEqual(['picture.jpg', 'report.json']);
  expect(saved[0]!.path).toMatch(/^reports\/\d{4}-\d\d-\d\d\/\d{6}-bug-[a-z0-9]{6}\/picture\.jpg$/);
  expect(saved[0]!.auth).toBe(`Bearer ${key}`);
  const r = report(saved);
  expect(r.notes[0]!.text).toBe('This number looks wrong');
  expect(r.place!.pin!.lat).toBeCloseTo(49.3895, 3);
  // The key never goes into a report.
  for (const s of saved) expect(Buffer.from(s.content, 'base64').toString('latin1')).not.toContain(key);
  // The cards are in the picture, not the map alone.
  expect(await form.locator('.fb-status').count()).toBe(0);
  const { writeFileSync } = await import('node:fs');
  writeFileSync('test-results/screens/feedback-sent.jpg', Buffer.from(saved[0]!.content, 'base64'));
});

test('without the place, no picture, position or pin is sent; without signal, a report waits', async ({ page }) => {
  test.setTimeout(240_000);
  let up = false;
  const saved = await github(page, () => (up ? 201 : 503));
  await page.goto(link);
  await ready(page);
  await page.click('.fb-tab');
  const form = page.getByRole('dialog', { name: 'Feedback' });
  await expect(form).toBeVisible({ timeout: 20_000 });
  await form.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(form).toContainText('Write a few words first.');
  await form.getByLabel('Comment on the whole screen').fill('An idea');
  await form.getByRole('button', { name: 'Idea' }).click();
  await form.getByRole('switch', { name: 'Include the place' }).click();
  await expect(form.locator('.fb-picture')).toBeHidden();
  await form.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(form).toContainText('Saved on this phone');
  expect(saved).toHaveLength(0);

  up = true;
  await page.reload();
  await expect.poll(() => saved.length, { timeout: 60_000 }).toBe(1);
  const r = report(saved);
  expect(r).toMatchObject({ kind: 'idea', withPlace: false, notes: [{ text: 'An idea' }] });
  expect(JSON.stringify(r)).not.toMatch(/49\.\d{2}|122\.\d{2}|"place"/);
});

test('Settings takes a key and gives a link; the automatic check puts everything back', async ({ page }) => {
  test.setTimeout(300_000);
  const saved = await github(page);
  await page.goto('/?insets=47,34');
  await ready(page);
  let panel = await openSettings(page);
  await panel.getByLabel('Tester link').fill('hello');
  await panel.getByRole('button', { name: 'Turn on feedback' }).click();
  await expect(panel).toContainText('That is not a tester link');
  await panel.getByLabel('Tester link').fill(key);
  await panel.getByRole('button', { name: 'Turn on feedback' }).click();
  await expect(panel.getByRole('button', { name: 'Share the tester link' })).toBeVisible();
  await expect(page.locator('.fb-tab')).toBeVisible();

  const choices = await page.evaluate(() => localStorage.getItem('tempest.prefs.v1'));
  const pin = await page.locator('#place-text').textContent();
  await panel.locator('#check-everything').click();
  await page.getByRole('dialog', { name: 'Check everything' }).getByRole('button', { name: 'Quick check' }).click();
  // A phone that will not keep its screen on is asked first.
  const start = page.locator('.perf-start');
  await expect(page.locator('.check-stop').or(start)).toBeVisible({ timeout: 20_000 });
  if (await start.isVisible()) await start.click();
  await expect(page.locator('.perf-banner')).toContainText('Check:');
  await page.waitForTimeout(8000);
  await page.locator('.check-stop').click();
  const card = page.getByRole('dialog', { name: 'Check results' });
  await expect(card).toBeVisible({ timeout: 120_000 });
  await expect(card).toContainText('the check was stopped');
  expect(await page.evaluate(() => localStorage.getItem('tempest.prefs.v1'))).toBe(choices);
  await expect(page.locator('#place-text')).toHaveText(pin!);
  await card.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(card).toContainText('Sent. Thank you!');
  const sent = saved.map((s) => s.path.split('/').pop());
  expect(sent).toContain('check.json');
  for (const s of saved.filter((x) => x.path.endsWith('.json'))) expect(Buffer.from(s.content, 'base64').toString('utf8')).not.toMatch(/49\.\d{2}|122\.\d{2}/);
  await card.getByRole('button', { name: 'Close' }).click();

  panel = await openSettings(page);
  await panel.getByRole('button', { name: 'Stop sending feedback' }).click();
  await expect(page.locator('.fb-tab')).toHaveCount(0);
});
