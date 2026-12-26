// What every browser test imports instead of @playwright/test: the same API,
// with recorded weather on by default (e2e/recorded.ts), so tests show the same
// weather every run and never spend the forecast servers' free limits.
//
// A test file that needs live data says test.use({ weather: 'live' }).
// WEATHER=live (or WEATHER=<set>) changes it for a whole run.
//
// While a set is recorded (RECORD=<set>, tools/record-weather.mjs) every test
// runs on that set, live-weather ones too, and what the set lacks is asked
// live and kept (e2e/recorded.ts). Checks do not stop a test then (they are
// "soft"): a check that fails on the new day must not stop the test before
// it has asked for everything it reads.
import { expect as baseExpect, test as base, type Page } from '@playwright/test';
import { RECORDING, useRecordedWeather, type Missing } from './recorded';
import { politeTo } from './pace';

export * from '@playwright/test';

export const expect = RECORDING ? baseExpect.configure({ soft: true }) : baseExpect;

export const test = base.extend<{ weather: string }>({
  weather: [RECORDING ?? process.env.WEATHER ?? 'default', { option: true }],
  context: async ({ context, weather }, use, testInfo) => {
    const missing: Missing = [];
    const set = RECORDING ?? weather;
    if (set !== 'live') await useRecordedWeather(context, set, missing);
    // Asking the live service (live weather, or filling a set): one polite count for every test on the machine (e2e/pace.ts).
    if (set === 'live' || RECORDING) await politeTo(context, set === 'live');
    await use(context);
    if (missing.length && RECORDING) {
      console.log(`[${testInfo.title}] asked ${new Set(missing).size} answer(s) live for the set "${RECORDING}"`);
    } else if (missing.length) {
      // Not a failure by itself (a test may expect a gap), but the likely cause of one.
      const unique = [...new Set(missing)];
      const note = `${unique.length} answer(s) not in the recorded weather "${weather}" (a new set must cover them: docs/tasks/test-upkeep.md):\n  ${unique.slice(0, 8).join('\n  ')}${unique.length > 8 ? `\n  … and ${unique.length - 8} more` : ''}`;
      console.log(`[${testInfo.title}] ${note}`);
      testInfo.annotations.push({ type: 'not recorded', description: note });
    }
  },
});

/** The app's settings, from the Layers window (Kaden, Dec 23 2026: the always-3D mockup's scheme has no settings button on the map). */
export async function openSettings(page: Page) {
  await page.click('#layer-button');
  await page.click('#open-settings');
  const panel = page.getByRole('dialog', { name: 'Settings' });
  await expect(panel).toBeVisible();
  return panel;
}

/** The map options, from their button at the right of the layer pill (Kaden, Dec 25 2026: "move the map layers … beside the weather layer right"). */
export async function openMapOptions(page: Page) {
  await page.click('#map-layers');
}

/**
 * Find: the hikes on the map, opened from the plain Map layer's card (Kaden, Dec 25 2026: "I want to get rid of the 3
 * selector map/find/trip … Make the map layer in the weather layer do those jobs"; the Find tab from Dec 23).
 */
export async function openFind(page: Page) {
  await openMapLayer(page);
  await page.click('#open-find');
  await expect(page.locator('body')).toHaveAttribute('data-page', 'find');
}

/** Your trips, from the same card. */
export async function openTrips(page: Page) {
  await openMapLayer(page);
  await page.click('#open-trips');
  await expect(page.locator('body')).toHaveAttribute('data-page', 'trips');
}

/** The plain Map layer: from Find, Trips or a trip with their back button, from a weather layer in the Layers window. */
export async function openMapLayer(page: Page) {
  if (await page.evaluate(() => document.body.dataset.routes === 'route')) await page.click('#trip-back');
  if (await page.evaluate(() => document.body.dataset.layer === 'routes')) await page.click('#trip-back');
  if (await page.evaluate(() => document.body.dataset.layer !== 'map')) await pickLayer(page, 'Map');
}

/** Types a hike's name in Find's window and opens the first one found. */
export async function findHike(page: Page, name: string) {
  await page.click('#find-button');
  const window = page.getByRole('dialog', { name: 'Find a trip' });
  await window.getByRole('searchbox', { name: 'Search all hikes' }).fill(name);
  await window.locator('.find-found .route-item').first().click();
  await expect(window).toHaveCount(0);
}

/** Choose a condition layer from the Layers window. */
export async function pickLayer(page: Page, name: string) {
  await page.click('#layer-button');
  await page.getByRole('dialog', { name: 'Layers' }).getByRole('button', { name }).last().click();
  await expect(page.locator('#layer-name')).toHaveText(name);
}

/** A layer's own round button stands straight above the locate button (Kaden, Dec 25 2026: "they should go to the right. Above the locate button"). */
export async function aboveLocate(page: Page, button: string) {
  await expect(page.locator(button)).toBeVisible();
  // Both places in one look: the buttons ride on the card, which may still be sliding.
  await expect.poll(() => page.evaluate((own) => {
    const [a, b] = [own, '#locate'].map((s) => document.querySelector(s)!.getBoundingClientRect());
    return { left: Math.round(a!.x - b!.x), gap: Math.round(b!.y - a!.bottom) };
  }, button)).toEqual({ left: 0, gap: 10 });
}

/**
 * Where a test's report pictures go: test-results/reports/<name> on every run,
 * docs/reports/<name> only with REPORTS=1, so a test run never leaves
 * changed pictures in the working copy to be committed by mistake.
 */
export const reportDir = (name: string) => `${process.env.REPORTS === '1' ? 'docs/reports' : 'test-results/reports'}/${name}`;

/**
 * A wait long enough for live weather (the point service can be slow or
 * refuse), cut on recorded weather, which answers at once: there a missing
 * answer fails in a minute or two instead of after ten (Kaden, Nov 27).
 */
export const upTo = (liveMs: number, recordedMs = 90_000) => (process.env.WEATHER === 'live' || RECORDING ? liveMs : Math.min(liveMs, recordedMs));
