// Area: interface
// Moving the card with a finger (Kaden, Dec 24 2026: "scrolling up and down on the card can be impossible").
// The finger is a real touch, so the browser decides between scrolling and dragging as a phone does.
import type { Page } from '@playwright/test';
import { expect, findHike, openFind, test } from './fixtures';
import { HOME, settled } from './readings';

/** A finger put down at a place and moved by (dx, dy), then lifted after resting (no flick). */
async function swipe(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  const cdp = await page.context().newCDPSession(page);
  const at = (k: number) => [{ x: from.x + dx * k, y: from.y + dy * k }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 12) });
  await page.waitForTimeout(80);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
const middle = async (page: Page, what: string) => {
  // The page may be drawn again just then, and the part be gone for a moment.
  let b: { x: number; y: number; width: number; height: number } | null = null;
  await expect.poll(async () => { b = await page.locator(what).first().boundingBox(); return b !== null; }, `${what} on the screen`).toBe(true);
  return { x: b!.x + b!.width / 2, y: b!.y + b!.height / 2 };
};
const sheet = (page: Page) => page.locator('body');
const scrolled = (page: Page) => page.locator('.sheet-scroll').evaluate((e) => e.scrollTop);

test('the weather card follows the finger from anywhere on it: bars, buttons and place name', async ({ page }) => {
  await page.goto(HOME);
  await settled(page);
  const now = await page.locator('#cursor-note').textContent();
  for (const part of ['.chart', '#place-line', '#play-button', '#model-pill']) {
    await expect(sheet(page)).toHaveAttribute('data-sheet', 'collapsed');
    await page.waitForTimeout(400); // the card's own slide
    await swipe(page, await middle(page, part), 4, -420);
    await expect(sheet(page), `pulled up by ${part}`).toHaveAttribute('data-sheet', 'up');
    // Moving the card presses nothing and moves no time.
    await expect(page.locator('#cursor-note')).toHaveText(now!);
    await expect(page.locator('#play-button')).toHaveAttribute('aria-label', 'Play through time');
    await page.waitForTimeout(400);

    // Up: the page scrolls from the same place, there and back.
    await swipe(page, await middle(page, part), 4, -200);
    expect(await scrolled(page), `scrolled from ${part}`).toBeGreaterThan(80);
    await swipe(page, { x: 195, y: 300 }, 0, 400);
    await expect.poll(() => scrolled(page)).toBe(0);
    await expect(sheet(page)).toHaveAttribute('data-sheet', 'up');
    // At the top, a pull down lowers the card.
    await page.waitForTimeout(300);
    await swipe(page, { x: 195, y: 330 }, 0, 420);
  }
  // Sideways on the bars still moves time and never the card, however the finger drifts.
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'collapsed');
  await page.waitForTimeout(400);
  await swipe(page, await middle(page, '.chart'), -90, 40);
  await expect(page.locator('#cursor-note')).toHaveText(/^in \d+ h$/);
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'collapsed');
});

test('the hike card in Find and the trip page move and scroll from anywhere', async ({ page }) => {
  await page.goto('/?insets=47,34');
  await openFind(page);
  await findHike(page, 'Garibaldi Lake Trail');
  // The page is drawn again as the weather and the heights come in: the finger waits for it to rest.
  await expect(page.locator('.day-chart')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 60_000 });
  await page.waitForTimeout(2_000);
  if ((await sheet(page).getAttribute('data-sheet')) !== 'up') {
    await swipe(page, await middle(page, '.day-cards'), 3, -420);
    await expect(sheet(page)).toHaveAttribute('data-sheet', 'up');
    await page.waitForTimeout(400);
  }
  for (const part of ['.day-cards', '.look-menu', '.day-chart']) {
    await page.locator('.sheet-scroll').evaluate((e) => { e.scrollTop = 0; });
    await page.locator(part).first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const dot = await page.locator('.day-chart').getAttribute('aria-valuenow');
    const before = await scrolled(page);
    await swipe(page, await middle(page, part), 4, -180);
    await expect.poll(() => scrolled(page), `scrolled from ${part}`).toBeGreaterThan(before + 60);
    expect(await page.locator('.day-chart').getAttribute('aria-valuenow'), 'the dot stays').toBe(dot);
  }

  // Again and again, a tremble the other way first, after a finger whose lift never came because the page was drawn
  // again under it (Kaden, Dec 24 2026: "after my first scroll up and down on this page it's really hard to scroll again").
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: 195, y }] });
  // A finger at the top whose lift never reaches the card: sent by hand, as this browser always delivers it.
  await page.locator('.sheet-scroll').evaluate((e) => { e.scrollTop = 0; });
  await page.waitForTimeout(300);
  await page.locator('.day-cards').first().evaluate((e) => {
    e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 77, clientX: 195, clientY: 300 }));
  });
  // The next one starts part way down the page, and lower on the screen than the first.
  const from = await page.locator('.sheet-scroll').evaluate((e) => { e.scrollTop = 200; return e.scrollTop; });
  await touch('touchStart', 700);
  for (let k = 1; k <= 8; k++) await touch('touchMove', 700 - k * 25);
  await page.waitForTimeout(80);
  await touch('touchEnd');
  await expect.poll(() => scrolled(page), 'the scroll after the page was drawn again').toBeGreaterThan(from + 100);
  await page.locator('.sheet-scroll').evaluate((e) => { e.scrollTop = 0; });
  for (let round = 0; round < 4; round++) {
    await expect.poll(() => scrolled(page)).toBe(0);
    await page.waitForTimeout(300);
    const y = 700;
    await touch('touchStart', y);
    await touch('touchMove', y + 2);
    for (let k = 1; k <= 10; k++) await touch('touchMove', y - k * 30);
    await page.waitForTimeout(80);
    await touch('touchEnd');
    await expect.poll(() => scrolled(page), `scroll ${round + 1}`).toBeGreaterThan(150);
    await expect(sheet(page)).toHaveAttribute('data-sheet', 'up');
    // The back button is still there to press, over the page.
    expect(await page.evaluate(() => { const b = document.querySelector('#trip-back')!.getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('button')?.id; })).toBe('trip-back');
    await touch('touchStart', 300);
    for (let k = 1; k <= 10; k++) await touch('touchMove', 300 + k * 45);
    await page.waitForTimeout(80);
    await touch('touchEnd');
  }
});

/** Moves one finger through places down the screen, then lifts it after a rest. */
async function finger(page: Page, x: number, ys: number[]) {
  const cdp = await page.context().newCDPSession(page);
  for (const [k, y] of ys.entries()) await cdp.send('Input.dispatchTouchEvent', { type: k ? 'touchMove' : 'touchStart', touchPoints: [{ x, y }] });
  await page.waitForTimeout(80);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
const upward = (from: number, by: number) => Array.from({ length: 10 }, (_, k) => from - ((k + 1) * by) / 10);

// Kaden, Dec 24 2026: "I selected ossa. But I can't seem to scroll down. I tried again and now it's working. When I am
// able to scroll down there is a black bar that appears at the top". His app has its clock on a bar of its own, so the
// page has no room for a notch: no ?insets here.
test('a hike just opened from Find scrolls at once, stays where it was scrolled, and never shows the map under its top band', async ({ page }) => {
  await page.goto('/');
  await openFind(page);
  // The heights wait, as with a weak signal.
  let go = () => {};
  const gate = new Promise<void>((r) => { go = r; });
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 60_000 });
  // On the whole context: the map's terrain worker asks for them.
  await page.context().route(/mapterhorn/, async (r) => { await gate; await r.fallback(); });
  await findHike(page, 'Ossa Mountain');
  await expect(sheet(page)).toHaveAttribute('data-page', 'trip');
  await page.waitForTimeout(400);
  await expect(page.locator('#layer-card')).toContainText('Reading the heights…');
  await finger(page, 195, [700, ...upward(700, 200)]);
  await expect.poll(() => scrolled(page), 'scrolls while the heights are read').toBeGreaterThan(100);
  const was = await scrolled(page);
  go();
  await expect(page.locator('.day-chart')).toBeAttached({ timeout: 30_000 });
  expect(await scrolled(page), 'the page stays where the finger left it').toBe(was);

  // A finger that first goes a little the wrong way still scrolls, in the same touch.
  await page.locator('.sheet-scroll').evaluate((e) => { e.scrollTop = 0; });
  await page.waitForTimeout(300);
  await finger(page, 195, [600, 606, 612, ...upward(612, 320)]);
  await expect.poll(() => scrolled(page), 'the scroll after a start the other way').toBeGreaterThan(100);
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'up');

  // Wherever the page stands, the band at the top is there only with the page right under it, corners and all.
  for (let y = 0; y <= 420; y += 20) {
    await page.locator('.sheet-scroll').evaluate((e, to) => { e.scrollTop = to; }, y);
    await page.waitForTimeout(200);
    const at = await page.evaluate(() => {
      const band = getComputedStyle(document.body, '::after'), box = document.querySelector('.sheet-content')!;
      return { on: Number(band.opacity) > 0.5, band: parseFloat(band.height), top: box.getBoundingClientRect().top, corner: parseFloat(getComputedStyle(box).borderTopLeftRadius) };
    });
    if (at.on) expect(at.top + at.corner, `no map between the band and the page, scrolled ${y}`).toBeLessThanOrEqual(at.band);
    if (y === 420) expect(at.on, 'the band behind the back button').toBe(true);
  }
  // At the top, a pull down still lowers the card.
  await page.locator('.sheet-scroll').evaluate((e) => { e.scrollTop = 0; });
  await page.waitForTimeout(300);
  await finger(page, 195, [480, ...upward(480, -330)]);
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'collapsed');
});
