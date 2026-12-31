// Area: weather
// The precipitation by height graphs with models other than HRDPS (Kaden, Dec 31 2026: "The precip by height graphs
// only seem to work with hrps"). The recorded days are dry at the pin, so the point service's answer is made up here:
// 1 mm every hour, 0 °C at 1,000 m, and no temperatures by height for ECMWF IFS, as the service answers.
import { expect, test, upTo } from './fixtures';

test.use({ serviceWorkers: 'block' });

const FROM = Date.parse('2026-11-26T00:00:00Z');
const HOURS = 18 * 24;

function answer(url: URL) {
  const q = url.searchParams;
  const time = Array.from({ length: HOURS }, (_, k) => (FROM + k * 3_600_000) / 1000);
  const hourly: Record<string, (number | null)[]> = { time };
  for (const name of q.get('hourly')!.split(',')) {
    const level = /^(.*)_(\d+)hPa$/.exec(name);
    const z = level ? 44_330 * (1 - (Number(level[2]) / 1013.25) ** 0.1903) : 0;
    const value = !level ? (name === 'precipitation' ? 1 : name === 'snowfall_water_equivalent' ? 0.5 : name === 'relative_humidity_2m' ? 95 : 2)
      : q.get('models') === 'ecmwf_ifs' ? null
      : level[1] === 'geopotential_height' ? z : level[1] === 'temperature' ? 6.5 - z * 0.0065 : level[1] === 'relative_humidity' ? 95 : 10;
    hourly[name] = time.map(() => value);
  }
  const lats = q.get('latitude')!.split(','), lons = q.get('longitude')!.split(',');
  const all = lats.map((lat, i) => ({ latitude: Number(lat), longitude: Number(lons[i]), hourly }));
  return all.length === 1 ? all[0] : all;
}

for (const model of ['gdps', 'ecmwf'] as const) {
  test(`precipitation by height with ${model}`, async ({ page }) => {
    test.setTimeout(upTo(240_000, 120_000));
    await page.route(/api\.open-meteo\.com\/v1\/forecast/, (r) => r.fulfill({
      contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer(new URL(r.request().url()))),
    }));
    await page.addInitScript((m) => localStorage.setItem('tempest.prefs.v1', JSON.stringify({
      layer: 'precipitation', layerModels: { precipitation: m }, lastPin: { lng: -122.948, lat: 49.3895, label: 'Mount Seymour' },
    })), model);
    await page.goto('/?insets=47,34');
    await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(120_000) });
    if ((await page.locator('body').getAttribute('data-sheet')) !== 'up') await page.click('#sheet-handle');
    const graphs = page.locator('.card-height-bars');
    if (model === 'ecmwf') {
      await expect(page.locator('.card-status')).toContainText('No graphs by height from ECMWF IFS');
      await expect(graphs).toHaveCount(0);
      return;
    }
    await expect(graphs.locator('.hb-total b')).toHaveText([/^[1-9]\d* cm$/, /cm/, /^[1-9]\d* mm$/]);
    await expect(graphs.locator('.card-note')).toHaveCount(0);
  });
}
