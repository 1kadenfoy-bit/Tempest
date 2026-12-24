// Saving an area as a finger does, and what the app then keeps on the phone:
// shared by the tests that save (e2e/offline.spec.ts, e2e/save-interrupted.spec.ts,
// e2e/update.spec.ts).
import { expect, openSettings, type Page } from './fixtures';

/** What the app keeps on the phone for saved areas: its files and the saved map pieces' addresses. */
export async function stored(page: Page) {
  return page.evaluate(async () => {
    const files: string[] = [];
    let bytes = 0;
    try {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('tempest');
      for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) {
        files.push(name);
        bytes += (await (await dir.getFileHandle(name)).getFile()).size;
      }
    } catch { /* no folder yet */ }
    const pieces = (await (await caches.open('tempest-saved-v1')).keys()).map((r) => r.url);
    let index: { id: string }[] = [];
    try {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('tempest');
      index = JSON.parse(await (await (await dir.getFileHandle('saved-areas.json')).getFile()).text()) as { id: string }[];
    } catch { /* nothing saved */ }
    return { files: files.sort(), pieces: pieces.length, areas: index.map((a) => a.id), bytes };
  });
}

/**
 * The finger goes down once the map is under it, as a person waits for the settings panel to slide away
 * (on a slow machine it may still cover the map when the card shows, and the stroke would land on it).
 */
export async function mapUnder(page: Page, at: [number, number]) {
  await expect.poll(() => page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x, y);
    return el?.closest('.maplibregl-canvas-container') ? 'the map' : `${el?.tagName}.${el?.className}`;
  }, at), { timeout: 30_000 }).toBe('the map');
}

/**
 * Trace an area on the save card, tick Temperature and Wind, stretch the time
 * frame to its end, and press Save: an area the recorded weather holds.
 * `beforeSave` runs just before the press.
 */
export async function startSaving(page: Page, beforeSave?: () => Promise<void>) {
  await openSettings(page);
  await page.locator('#save-data').click();
  const card = page.locator('.ofl-card');
  await expect(card).toBeVisible();
  const pts: [number, number][] = [[120, 300], [200, 260], [280, 300], [300, 380], [240, 440], [160, 430], [110, 370], [118, 305]];
  await mapUnder(page, pts[0]!);
  await page.mouse.move(...pts[0]!);
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(p[0], p[1], { steps: 8 });
  await page.mouse.up();
  // A rejected trace says how many points the app saw (app/map/draw-shape.ts): printed, to tell why.
  const rejected = await page.evaluate(() => document.body.dataset.drawRejected);
  if (rejected !== undefined) console.log(`the trace was rejected with ${rejected} points`);
  await expect(page.locator('.ofl-summary')).toContainText(/Area .* km²/);
  await page.locator('.ofl-handle').click();
  await expect(card).toHaveAttribute('data-state', 'up');
  for (const name of ['Temperature', 'Wind']) await page.locator('.ofl-row', { hasText: name }).locator('.ofl-tick').click();
  // Kaden, Dec 13, 2026 (the Sun layer he asked for adds a seventh row): ticking the rows can scroll the card's
  // list far enough that the time strip slides under its header, as it did on GitHub's slower machines. A person
  // scrolls back up to see the strip before dragging it; so does the test.
  await page.locator('.ofl-axis').scrollIntoViewIfNeeded();
  const end = (await page.locator('.ofl-frame [data-part="to"]').boundingBox())!;
  const axis = (await page.locator('.ofl-axis').boundingBox())!;
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
  await page.mouse.down();
  await page.mouse.move(axis.x + axis.width - 1, end.y + end.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.ofl-go')).toContainText(/Save data · [\d.]+ [kM]B/, { timeout: 60_000 });
  // The time frame chosen: printed, to tell why a save asks for hours the recorded weather lacks.
  console.log(`time to save: ${await page.locator('.ofl-span').textContent()}`);
  await beforeSave?.();
  await page.locator('.ofl-go').click();
  await expect(card).toBeHidden();
}

