// Area: maps
import { crc32, deflateSync } from 'node:zlib';
import { expect, openMapOptions, test, type Page } from './fixtures';
import { KINDS, type Kind } from '../core/landscape/plants';

// The 3D trees around The Black Tusk (Kaden, Dec 24 2026: "How hard would it be to make actual trees?"; Maps rule 56).

// The switch was "3D trees (Black Tusk)" until the landscapes joined it the same day (Kaden: "I like all of those! Implement them!"; rule 60).

type Win = { tempestMap: import('maplibre-gl').Map; tempestTrees?: { drawn: number; rising: boolean; pieces: { kind: number; count: number; risen: number; held: { zoom: number } }[] } };
const trees = (page: Page) => page.evaluate(() => (window as unknown as Win).tempestTrees?.drawn ?? 0);

test('3D trees stand in the forest close in, not from far off, and the switch puts them away', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34&3d');
  await page.waitForFunction(() => (window as unknown as Win).tempestMap?.getLayer('hillshade'), null, { timeout: 60_000 });
  // The forest below Taylor Meadows.
  await page.evaluate(() => (window as unknown as Win).tempestMap.jumpTo({ center: [-123.063, 49.947], zoom: 15.7 }));
  await expect.poll(() => trees(page), { timeout: 90_000 }).toBeGreaterThan(5000);
  const press = async () => {
    await openMapOptions(page);
    const panel = page.locator('.panel[data-open="true"][aria-label="Map options"]');
    await panel.getByRole('button', { name: '3D landscapes', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  };
  await press();
  await expect.poll(() => trees(page), { timeout: 30_000 }).toBe(0);
  await press();
  await expect.poll(() => trees(page), { timeout: 30_000 }).toBeGreaterThan(5000);
  await page.screenshot({ path: 'test-results/screens/3d-trees.png' });
  // Out here none is left to see. (Zoom 11 until Dec 31 2026; Kaden, Dec 27: "it would be nice to display 3d objects farther away".)
  await page.evaluate(() => (window as unknown as Win).tempestMap.jumpTo({ zoom: 9.5 }));
  await expect.poll(() => trees(page), { timeout: 60_000 }).toBe(0);
  expect(errors).toEqual([]);
});

// Kaden, Dec 27 2026: "it would be nice to display 3d objects farther away. I'd like to minimize popin" (Maps rules 59 and 74).
test('trees stand on the far hills, come up a little at a time, and then the map rests', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34&3d');
  await page.waitForFunction(() => (window as unknown as Win).tempestMap?.getLayer('hillshade'), null, { timeout: 60_000 });
  await page.evaluate(() => {
    const w = window as unknown as Win & { partly: number };
    w.partly = 0;
    // Partway up: seen while the pieces come in.
    w.tempestMap.on('render', () => { if (w.tempestTrees?.pieces.some((p) => p.risen > 0 && p.risen < 1)) w.partly++; });
    w.tempestMap.jumpTo({ center: [-116.18, 51.42], zoom: 12, bearing: 20 });
  });
  const furthest = () => page.evaluate(() => (window as unknown as Win).tempestTrees?.pieces.filter((p) => p.held.zoom === 11).reduce((s, p) => s + p.count, 0) ?? 0);
  await expect.poll(furthest, { timeout: 90_000 }).toBeGreaterThan(5000);
  await expect.poll(() => page.evaluate(() => (window as unknown as { partly: number }).partly), { timeout: 60_000 }).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).tempestTrees!.rising), { timeout: 90_000 }).toBe(false);
  await page.screenshot({ path: 'test-results/screens/3d-trees-far.png' });
  expect(errors).toEqual([]);
});

test('away from the surveyed trees, the land cover puts each landscape\'s own plants on the ground, in the season picked', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?insets=47,34&3d');
  await page.waitForFunction(() => (window as unknown as Win).tempestMap?.getLayer('hillshade'), null, { timeout: 60_000 });
  const pick = async (season: string) => {
    await openMapOptions(page);
    await page.locator('.panel[data-open="true"]').getByRole('button', { name: season, exact: true }).click();
    await page.keyboard.press('Escape');
  };
  await pick('Fall');
  // The hills north-west of Kamloops: ponderosa pine, sagebrush and grass.
  await page.evaluate(() => (window as unknown as Win).tempestMap.jumpTo({ center: [-120.42, 50.79], zoom: 16 }));
  const drawn = (kind: string) => page.evaluate((k) => (window as unknown as Win).tempestTrees?.pieces.filter((p) => p.kind === k).reduce((s, p) => s + p.count, 0) ?? 0, KINDS.indexOf(kind as Kind));
  for (const kind of ['pine', 'sage', 'grass']) await expect.poll(() => drawn(kind), { timeout: 90_000, message: kind }).toBeGreaterThan(200);
  expect(await drawn('cedar')).toBe(0);
  // No flowers in fall.
  expect(await drawn('flower')).toBe(0);
  // Spring has the first ones, and its own snow, left on the high ground (Kaden, Dec 27 2026: "the season landscape is missing spring").
  await pick('Spring');
  await expect.poll(() => drawn('flower'), { timeout: 60_000 }).toBeGreaterThan(20);
  await expect(page.locator('body')).toHaveAttribute('data-snow-line', /^1\d{3}$/);
  await pick('Summer');
  await expect(page.locator('body')).toHaveAttribute('data-snow-line', '');
  await expect.poll(() => drawn('flower'), { timeout: 60_000 }).toBeGreaterThan(20);
  await page.screenshot({ path: 'test-results/screens/3d-landscape.png' });
  expect(errors).toEqual([]);
});

/** A PNG of 512 × 512 points in one colour. */
function flatPicture(hex: string): Buffer {
  const side = 512, row = Buffer.concat([Buffer.from([0]), Buffer.from(hex.repeat(side), 'hex')]);
  const part = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name), data]), size = Buffer.alloc(4), check = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, check]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0);
  head.writeUInt32BE(side, 4);
  head.set([8, 2], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', head), part('IDAT', deflateSync(Buffer.concat(Array<Buffer>(side).fill(row)))), part('IEND', Buffer.alloc(0))]);
}

// Kaden, Dec 27 2026: "make all of North America unified". The US land cover comes from a map server; here it answers with one picture, all shrub.
test('the desert of the US has its saguaros and sagebrush, from the US land cover', async ({ page }) => {
  test.setTimeout(180_000);
  let asked = 0;
  await page.context().route('https://www.mrlc.gov/**', (route) => {
    asked++;
    return route.fulfill({ body: flatPicture('ccba7c'), contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto('/?insets=47,34&3d');
  await page.waitForFunction(() => (window as unknown as Win).tempestMap?.getLayer('hillshade'), null, { timeout: 60_000 });
  // The hills west of Tucson.
  await page.evaluate(() => (window as unknown as Win).tempestMap.jumpTo({ center: [-111.17, 32.25], zoom: 16 }));
  const drawn = (kind: Kind) => page.evaluate((k) => (window as unknown as Win).tempestTrees?.pieces.filter((p) => p.kind === k).reduce((s, p) => s + p.count, 0) ?? 0, KINDS.indexOf(kind));
  for (const kind of ['cactus', 'sage'] as const) await expect.poll(() => drawn(kind), { timeout: 90_000, message: kind }).toBeGreaterThan(50);
  expect(await drawn('cedar')).toBe(0);
  expect(asked).toBeGreaterThan(0);
  await page.screenshot({ path: 'test-results/screens/3d-landscape-us.png' });
});
