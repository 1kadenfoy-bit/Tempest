// The borders tests' shared parts (Dec 5): opening the app at a place on a
// layer, moving the map and waiting for its fill, and the zoom test, one file
// per layer (e2e/borders-zoom-*.spec.ts) so the GitHub machines share them:
// each takes 10 to 15 minutes there, too long for one machine together
// (Dec 10). The rest of the borders tests are in e2e/borders.spec.ts.
import { expect, test, upTo, reportDir, type Page } from './fixtures';

export const SQUAMISH = { latitude: 49.75, longitude: -123.15 };
export const SHOTS = reportDir('borders');
export const body = (page: Page, key: string) => page.evaluate((k) => document.body.dataset[k] ?? '', key);

/** Opens the app with the phone (and so the pin) at a place, on a layer, with any source picked by hand. */
export async function openAt(page: Page, at: { latitude: number; longitude: number }, layer: string, models: Record<string, string> = {}) {
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation(at);
  await page.addInitScript(([l, m]) => {
    const key = 'tempest.prefs.v1';
    const old = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    localStorage.setItem(key, JSON.stringify({ ...old, layer: l, layerModels: m }));
  }, [layer, models] as const);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.run === 'ready', null, { timeout: 90_000 });
}

/** Moves the map and waits for the fill drawn for that view. */
export async function view(page: Page, lon: number, lat: number, zoom: number) {
  await page.evaluate(() => { document.body.dataset.fill = ''; });
  await page.evaluate(([x, y, z]) => (window as unknown as { tempestMap: { jumpTo(o: object): void } }).tempestMap.jumpTo({ center: [x, y], zoom: z }), [lon, lat, zoom] as const);
  await page.waitForFunction(() => document.body.dataset.fill === 'ready', null, { timeout: upTo(120_000) });
  // The border and the top bar follow the fill.
  await page.waitForTimeout(300);
}

export const ZOOMS = [10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6, 5.5, 5, 4.5, 4, 3.5, 3];

/** Auto at Squamish, zoomed out from 10 to 3 and back: a fill at every zoom, and a labelled border past HRDPS. */
export function zoomTest(id: 'temperature' | 'wind' | 'precipitation', name: string): void {
  test(`${name}, Auto: a fill at every zoom from 10 to 3 and back, and a labelled border past HRDPS`, async ({ page }) => {
    // Live or recording, each zoomed-out step reads every model's map pieces through the recorder (about a minute each).
    // On recorded weather Wind took 9.6 minutes on the build machine (Dec 5): its streaks redraw the map every frame,
    // which these machines draw in software, so each check waits for a frame (as in consistency.spec.ts). On GitHub's
    // machines Temperature took 13.6 minutes and Wind ran past 15 (Dec 10, about 30 s a step: the build machine
    // slowed four times took 13.8). The time allowed, not any check, is 25 minutes.
    test.setTimeout(upTo(2_400_000, 1_500_000));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openAt(page, SQUAMISH, id);
    for (const z of [...ZOOMS, ...ZOOMS.slice(0, -1).reverse()]) {
      await view(page, SQUAMISH.longitude, SQUAMISH.latitude, z);
      // Something is drawn: the models the map shows are named, and nothing says the service is busy.
      expect(await body(page, 'mapSources'), `sources at zoom ${z}`).not.toBe('');
      await expect(page.locator('#chart-status')).not.toHaveText(/busy|not available|did not load/);
      const on = (await body(page, 'borderOnScreen')).split('|').filter(Boolean);
      if (z <= 3) {
        // The map reaches past HRDPS: the line is drawn, each side named with its grid. Kaden's Round 5 card
        // (Dec 15 2026) stands taller than the v8 card while the map's centre stays where it was, so at zoom 3
        // the line can run under the card; whether it shows above it is checked with the top bar below.
        const drawn = (await body(page, 'border')).split('|').filter(Boolean);
        expect(drawn, `border at zoom ${z}`).toContain('HRDPS 2.5 km');
        expect(drawn.length, `both sides named at zoom ${z}`).toBeGreaterThan(1);
      }
      // The top bar says "beyond the line" exactly when a line shows above the sheet and the credits.
      if (on.length) await expect(page.locator('#run-age')).toContainText('beyond the line');
      else await expect(page.locator('#run-age')).not.toContainText('beyond the line');
      if (z >= 8) expect(await body(page, 'border'), `no border at zoom ${z}`).toBe('');
    }
    if (id === 'temperature') {
      await view(page, SQUAMISH.longitude, SQUAMISH.latitude, 4);
      await page.screenshot({ path: `${SHOTS}/coast-auto-temperature.png` });
    }
    expect(errors).toEqual([]);
  });
}

