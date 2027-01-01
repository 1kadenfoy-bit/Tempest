// Area: weather
import type { Page } from '@playwright/test';
import { expect, openFind, openMapLayer, pickLayer, test, openMapOptions } from './fixtures';
import { HOME, YOU, jump, settled } from './readings';

// The freezing line and the rain/snow line (Kaden, Dec 22 2026; Weather rule 20):
// shown on every layer, and still when the map zooms, like a contour line.
// The profiles are made here, not recorded: a freezing level near 1,100 m that
// varies over a few kilometres, as it does between valleys and ridges, so a line
// drawn from nodes that change with the zoom would move.

test.use({ geolocation: YOU, permissions: ['geolocation'] });

const freezingAt = (lat: number, lon: number) => 1100 + 120 * Math.sin(lon * 9) + 90 * Math.sin(lat * 170) * Math.cos(lon * 150);

function profiles(url: string): string {
  const q = new URL(url).searchParams;
  const lats = q.get('latitude')!.split(',').map(Number), lons = q.get('longitude')!.split(',').map(Number);
  const start = q.get('start_hour') ? Date.parse(`${q.get('start_hour')}Z`) : Date.parse('2026-11-26T00:00Z');
  const end = q.get('end_hour') ? Date.parse(`${q.get('end_hour')}Z`) : Date.parse('2026-12-01T00:00Z');
  const time = Array.from({ length: (end - start) / 3_600_000 + 1 }, (_, i) => start / 1000 + i * 3600);
  const places = lats.map((lat, k) => {
    const value = (name: string) => {
      const p = /_(\d+)hPa$/.exec(name);
      const z = p ? 44330 * (1 - (Number(p[1]) / 1013.25) ** 0.1903) : 1000;
      if (name.startsWith('geopotential_height')) return z;
      if (name.startsWith('temperature') || name.startsWith('dew_point')) return (freezingAt(lat, lons[k]!) - z) * 0.0065;
      if (name.startsWith('relative_humidity')) return 85;
      if (name.startsWith('wind_direction')) return 270;
      return name.startsWith('wind') ? 20 : 0;
    };
    return { latitude: lat, longitude: lons[k], hourly: { time, ...Object.fromEntries(q.get('hourly')!.split(',').map((v) => [v, time.map(() => value(v))])) } };
  });
  return JSON.stringify(places.length === 1 ? places[0] : places);
}

type Feature = { properties: { label: string }; geometry: { coordinates: [number, number][] } };
type Win = { tempestMap: { getSource(id: string): { getData(): Promise<{ features: Feature[] }> } } };
const line = (page: Page, id: string) => page.evaluate(async (s) => (await (window as unknown as Win).tempestMap.getSource(s).getData()).features, id);

/** The line once it is the same twice, a second apart. */
async function steadyLine(page: Page, id: string): Promise<Feature[]> {
  let last = '', now: Feature[] = [];
  await expect.poll(async () => {
    now = await line(page, id);
    const s = JSON.stringify(now), same = now.length > 0 && s === last;
    last = s;
    return same;
  }, { timeout: 60_000, intervals: [1000] }).toBe(true);
  return now;
}

async function open(page: Page, layer: string, layerModels: Record<string, string> = {}) {
  await page.route('https://api.open-meteo.com/v1/forecast?**', (r) => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: profiles(r.request().url()) }));
  await page.addInitScript(([l, m]) => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ layer: l, layerModels: m, features: { freezingLine: true, snowLine: true } })), [layer, layerModels] as const);
  await page.goto(HOME);
  await settled(page);
}

test('the freezing and rain/snow lines show on every layer', async ({ page }) => {
  await open(page, 'temperature');
  const both = async (name: string) => {
    await expect.poll(async () => (await line(page, 'freezing-line')).length, { message: `${name}: freezing line`, timeout: 60_000 }).toBeGreaterThan(0);
    await expect.poll(async () => (await line(page, 'snow-line')).length, { message: `${name}: rain/snow line`, timeout: 60_000 }).toBeGreaterThan(0);
  };
  await openFind(page);
  await both('Find');
  await openMapLayer(page);
  await both('Map');
  // Rivers since Dec 26 2026 (Kaden: "Start implementing it").
  for (const name of ['Precipitation', 'Temperature', 'Wind', 'Radar', 'Clouds', 'Avalanche', 'Air quality', 'Sun', 'Tides', 'Waves', 'Rivers', 'Summary']) {
    await pickLayer(page, name);
    await both(name);
  }
  // Off again: gone at once. The Summary opens with the card up, over the map options button (Kaden, Dec 24 2026).
  await page.click('#sheet-handle');
  await openMapOptions(page);
  for (const id of ['freezingLine', 'snowLine']) await page.locator(`.toggle-tile[data-feature="${id}"]`).click();
  await expect.poll(async () => (await line(page, 'freezing-line')).length + (await line(page, 'snow-line')).length).toBe(0);
});

test('the freezing line stays where it is as the map zooms', async ({ page }) => {
  await open(page, 'temperature');
  // Mount Seymour's ridge, where the line crosses the slopes.
  const center: [number, number] = [-122.945, 49.385];
  const at: Record<number, Feature[]> = {};
  for (const zoom of [13, 12, 11, 10, 9]) {
    await jump(page, { center, zoom, pitch: 0 });
    await page.waitForTimeout(1500);
    at[zoom] = await steadyLine(page, 'freezing-line');
    await page.screenshot({ path: `test-results/screens/freezing-line-${zoom}.png` });
  }
  const kx = 111_320 * Math.cos((center[1] * Math.PI) / 180), ky = 111_320;
  const near = (f: Feature[]) => f.flatMap((x) => x.geometry.coordinates).filter(([x, y]) => Math.abs(x - center[0]) < 0.02 && Math.abs(y - center[1]) < 0.02);
  const ref = at[13]!.flatMap((f) => f.geometry.coordinates.slice(1).map((q, i) => [f.geometry.coordinates[i]!, q] as const));
  const away = ([px, py]: [number, number]) => Math.min(...ref.map(([a, b]) => {
    const ax = (a[0] - px) * kx, ay = (a[1] - py) * ky, dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(ax + t * dx, ay + t * dy);
  }));
  expect(near(at[13]!).length).toBeGreaterThan(20);
  for (const zoom of [12, 11, 10, 9]) {
    const d = near(at[zoom]!).map(away).sort((a, b) => a - b);
    const median = d[Math.floor(d.length / 2)]!;
    const pixel = (156_543 * Math.cos((center[1] * Math.PI) / 180)) / 2 / 2 ** zoom;
    console.log(`zoom ${zoom}: ${d.length} points, median ${Math.round(median)} m (${(median / pixel).toFixed(1)} px) from the line at zoom 13`);
    // Within 3 screen points: the ground itself is drawn more coarsely further out, as contour lines are.
    expect(median / pixel, `zoom ${zoom}`).toBeLessThan(3);
  }
});

// Kaden's photo, Dec 31 2026: the Summary said HRDPS while its lines came from the model picked on Temperature.
test('the lines on the Summary are from the model its card names', async ({ page }) => {
  await open(page, 'wind', { temperature: 'hrdps-west' });
  await pickLayer(page, 'Summary');
  await expect(page.locator('#model-pill')).toContainText(/^HRDPS$/);
  await expect.poll(async () => (await line(page, 'freezing-line')).map((f) => f.properties.label)[0], { timeout: 60_000 }).toMatch(/^0 °C · [\d,]+ m$/);
  // The made-up profiles' freezing level, which only a model with temperatures by height reads.
  const heights = (await line(page, 'freezing-line')).map((f) => Number(f.properties.label.replace(/^.*· |\D/g, '')));
  for (const h of heights) expect(Math.abs(h - 1100)).toBeLessThan(230);
});

// Kaden, Jan 1 2027: "It should use elevation data like the other models." ECMWF's temperatures by height come under
// another name than its surface values, which answer nothing by height.
test('ECMWF IFS is read at the real ground\'s height, like the other models', async ({ page }) => {
  const levels = new Set<string>();
  page.on('request', (r) => { if (/api\.open-meteo\.com\/v1\/forecast/.test(r.url()) && /hPa/.test(r.url())) levels.add(new URL(r.url()).searchParams.get('models')!); });
  await open(page, 'temperature', { temperature: 'ecmwf' });
  await expect.poll(async () => (await line(page, 'freezing-line')).map((f) => f.properties.label)[0], { timeout: 60_000 }).toMatch(/^0 °C · [\d,]+ m$/);
  const heights = (await line(page, 'freezing-line')).map((f) => Number(f.properties.label.replace(/^.*· |\D/g, '')));
  for (const h of heights) expect(Math.abs(h - 1100)).toBeLessThan(230);
  expect([...levels]).toEqual(['ecmwf_ifs025']);
  await expect(page.locator('#run-age')).not.toContainText('terrain detail');
});
