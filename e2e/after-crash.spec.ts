// Area: maps
import { expect, test } from './fixtures';

// The app opens on you; after a crash it opens where the map was (Kaden, Dec 24 2026).
const YOU = { latitude: 49.3895, longitude: -122.948 }, ELSEWHERE = [-122.95, 50.11] as const;
test.use({ geolocation: YOU, permissions: ['geolocation'] });

interface Handle { loaded(): boolean; getCenter(): { lng: number; lat: number }; getZoom(): number; jumpTo(o: object): void }
const KEY = 'tempest.open-view.v1';

test('opens on you, and after a crash where the map was', async ({ page }) => {
  const at = () => page.evaluate(() => { const m = (window as unknown as { tempestMap: Handle }).tempestMap, c = m.getCenter(); return [c.lng, c.lat, m.getZoom()] as const; });
  const isAt = async (lng: number, lat: number) => {
    await expect.poll(async () => { const [x, y] = await at().catch(() => [0, 0, 0] as const); return Math.hypot(x - lng, y - lat) < 0.01; }, { timeout: 30_000 }).toBe(true);
  };
  await page.goto('/');
  await isAt(YOU.longitude, YOU.latitude);
  await page.evaluate((c) => (window as unknown as { tempestMap: Handle }).tempestMap.jumpTo({ center: c, zoom: 14 }), ELSEWHERE);
  const noted = await page.evaluate((k) => localStorage.getItem(k), KEY);
  expect(noted).not.toBeNull();

  // Loaded again by hand: the usual opening.
  await page.reload();
  await isAt(YOU.longitude, YOU.latitude);

  // A crash leaves the note where it was.
  await page.goto('/icon.svg');
  await page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [KEY, noted]);
  await page.goto('/');
  await isAt(...ELSEWHERE);
  expect((await at())[2]).toBeCloseTo(14, 1);
});
