// Area: interface
// Moving time with a finger on a chart (Kaden, Dec 24 2026: "You should be able to pan through the time in the uv
// (this should be true with every layer, except maybe avalanche)", and "When I try and pan on the cloud graphs it
// like jumps really far! … It goes past the models data").
//
// The finger is a real touch. The charts under the card's first one are drawn again at every step of time, so what
// is checked is that the drag goes on through that, and that time moves as far as the finger did.
import { expect, pickLayer, test, upTo, type Page } from './fixtures';

const SEYMOUR = { lng: -122.948, lat: 49.3895 };
test.use({ serviceWorkers: 'block' });

/** Clouds at the pin for the hours asked, in the point service's shape (no recorded set has humidity by height). */
function airAnswer(url: URL) {
  const at = (key: string) => Date.parse(`${url.searchParams.get(key)}Z`);
  const time: number[] = [];
  for (let t = at('start_hour'); t <= at('end_hour'); t += 3_600_000) time.push(t / 1000);
  const hourly: Record<string, number[]> = { time };
  for (const name of url.searchParams.get('hourly')!.split(',')) {
    // The app also asks for the humidity at 2 m since the clouds start where the lowest air condenses (Kaden, Dec 25, 2026).
    if (name === 'relative_humidity_2m') { hourly[name] = time.map(() => 70); continue; }
    const [, kind, p] = /^(.*)_(\d+)hPa$/.exec(name)!;
    const z = 44_330 * (1 - (Number(p) / 1013.25) ** 0.1903);
    hourly[name] = time.map(() => (kind === 'geopotential_height' ? z : kind === 'temperature' ? Math.max(-55, 6 - z * 0.0062) : z > 600 && z < 1700 ? 100 : 30));
  }
  return { latitude: SEYMOUR.lat, longitude: SEYMOUR.lng, hourly };
}

/** Hours from now, from the time line's words ("now", "in 6 h", "3 h ago", "in 2 d"). */
async function hoursAway(page: Page): Promise<number> {
  const text = (await page.locator('#cursor-note').textContent())!;
  if (text === 'now') return 0;
  const m = /(\d+) (h|d)/.exec(text);
  if (!m) throw new Error(`not a time from now: ${text}`);
  return Number(m[1]) * (m[2] === 'd' ? 24 : 1) * (text.endsWith('ago') ? -1 : 1);
}

/** A finger sideways across a chart, in steps the page has time to draw. */
async function drag(page: Page, x: number, y: number, dx: number, steps = 8) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let k = 1; k <= steps; k++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * k) / steps, y }] });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

for (const [layer, chart, hours] of [
  ['Clouds', '.cloud-canvas.grid-canvas', 0],
  ['Temperature', '.card-grid .grid-canvas', 0],
  ['Wind', '.card-grid .grid-canvas', 0],
  ['Precipitation', '.card-height-bars .hb-canvas', 0],
  ['Sun', '.sky-canvas', 24],
  ['Sun', '#chart', 0],
  // The Summary's picture was here until Kaden, Dec 31 2026, picked "Days, then layers": it has no chart along time, and a day is tapped (summary.spec.ts).
] as const) {
  test(`${layer}: a finger on ${chart} moves time as far as it goes`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.route(/api\.open-meteo\.com\/v1\/forecast.*relative_humidity_450hPa/, (r) => r.fulfill({
      contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(airAnswer(new URL(r.request().url()))),
    }));
    await page.addInitScript((pin) => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: { ...pin, label: 'Mount Seymour' } })), SEYMOUR);
    await page.goto('/?insets=47,34');
    await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(360_000) });
    await pickLayer(page, layer);
    if (layer === 'Clouds') await expect(page.locator('body')).toHaveAttribute('data-clouds-pin', 'ready', { timeout: 60_000 });
    if ((await page.locator('body').getAttribute('data-sheet')) !== 'up') await page.click('#sheet-handle');
    await expect(page.locator('body')).toHaveAttribute('data-details', 'ready');
    const box = page.locator(`#sheet ${chart}`).first();
    // One step, tried again when it fails: the cards are made anew as each answer lands, and a chart found a moment ago can be gone.
    let b = { x: 0, y: 0, width: 0, height: 0 };
    await expect(async () => {
      await box.evaluate((e) => e.scrollIntoView({ block: 'center' }), undefined, { timeout: 5_000 });
      await page.locator('#sheet').evaluate((e) => Promise.allSettled(e.getAnimations().map((a) => a.finished)));
      const at = await box.boundingBox();
      expect(at).not.toBeNull();
      b = at!;
    }).toPass({ timeout: 30_000 });
    // The chart's own width: the time line under it, without the room for the heights.
    // The cards are drawn again as answers land: a chart replaced just as it is measured has no width, so the new one is measured.
    let plot = 0;
    await expect.poll(async () => (plot = await box.evaluate((e) => (e.closest('.card')?.querySelector('.grid-axis') ?? e).clientWidth))).toBeGreaterThan(0);
    const span = hours || Number(/^(\d)/.exec((await page.locator('#bin-picker [aria-pressed="true"]').textContent())!)![1]) * Math.max(8, Math.round((await page.locator('#chart').evaluate((e) => e.clientWidth || 334)) / 21));
    expect(await hoursAway(page)).toBe(0);

    await drag(page, b.x + b.width * 0.85, b.y + b.height / 2, -180);
    const ahead = await hoursAway(page);
    expect(Math.abs(ahead - (180 / plot) * span), `${ahead} h for 180 px of ${plot}, ${span} h across`).toBeLessThanOrEqual(1.5);
    // Nothing kept for the finger is left behind, and a second finger brings the time back.
    await expect(page.locator('.finger-part')).toHaveCount(0);
    await drag(page, b.x + b.width * 0.85 - 180, b.y + b.height / 2, 180);
    expect(Math.abs(await hoursAway(page))).toBeLessThanOrEqual(1);

    // Far past the end: it stops at the last hour the pin has clouds for, with the chart still there.
    if (layer !== 'Clouds') return;
    for (let k = 0; k < 12; k++) await drag(page, b.x + b.width * 0.9, b.y + b.height / 2, -300, 2);
    await expect(box).toBeVisible();
    await expect(page.locator('#sheet')).not.toContainText('outside the model');
  });
}
