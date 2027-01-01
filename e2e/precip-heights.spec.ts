// Area: weather
// The precipitation by height graphs with models other than HRDPS (Kaden, Dec 31 2026: "The precip by height graphs
// only seem to work with hrps"). The recorded days are dry at the pin, so the point service's answer is made up here:
// 1 mm every hour, 0 °C at 1,000 m. As the service answers: ECMWF's levels under ecmwf_ifs025 and not ecmwf_ifs, and for
// HRDPS West no levels at all, only values near its own ground, with that ground's height.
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
      : ['ecmwf_ifs', 'gem_hrdps_west'].includes(q.get('models')!) ? null
      : level[1] === 'geopotential_height' ? z : level[1] === 'temperature' ? 6.5 - z * 0.0065 : level[1] === 'relative_humidity' ? 95 : 10;
    hourly[name] = time.map(() => value);
  }
  const lats = q.get('latitude')!.split(','), lons = q.get('longitude')!.split(',');
  const own = q.get('elevation')?.includes('nan');
  const all = lats.map((lat, i) => {
    const elevation = own ? (i * 137) % 1900 : 0;
    const near = Object.fromEntries(Object.keys(hourly).filter((k) => own && /^temperature_\d+m$/.test(k))
      .map((k) => [k, time.map(() => 6.5 - (elevation + Number(/\d+/.exec(k)![0])) * 0.0065)]));
    return { latitude: Number(lat), longitude: Number(lons[i]), elevation, hourly: { ...hourly, ...near } };
  });
  return all.length === 1 ? all[0] : all;
}

for (const model of ['gdps', 'ecmwf', 'hrdps-west'] as const) {
  test(`precipitation by height with ${model}`, async ({ page }) => {
    test.setTimeout(upTo(240_000, 120_000));
    await page.route(/api\.open-meteo\.com\/v1\/forecast/, (r) => r.fulfill({
      contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer(new URL(r.request().url()))),
    }));
    // The recorded days have no run of HRDPS West: one from that day's first hours, as its own file gives it.
    if (model === 'hrdps-west') await page.route(/cmc_gem_hrdps_west\/latest\.json/, (r) => r.fulfill({
      contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({
        completed: true, crs_wkt: '', last_modified_time: '2026-11-28T07:00:00Z', reference_time: '2026-11-28T00:00:00Z', temporal_resolution_seconds: 3600,
        valid_times: Array.from({ length: 49 }, (_, h) => new Date(Date.parse('2026-11-28T00:00Z') + h * 3_600_000).toISOString().replace(':00.000Z', 'Z')),
        variables: ['precipitation', 'snowfall_water_equivalent', 'temperature_2m', 'temperature_40m', 'relative_humidity_2m'],
      }) }));
    await page.addInitScript((m) => localStorage.setItem('tempest.prefs.v1', JSON.stringify({
      layer: 'precipitation', layerModels: { precipitation: m }, lastPin: { lng: -122.948, lat: 49.3895, label: 'Mount Seymour' },
    })), model);
    await page.goto('/?insets=47,34');
    await expect(page.locator('body')).toHaveAttribute('data-series', 'ready', { timeout: upTo(120_000) });
    if ((await page.locator('body').getAttribute('data-sheet')) !== 'up') await page.click('#sheet-handle');
    const graphs = page.locator('.card-height-bars');
    // ECMWF IFS and HRDPS West said "No graphs by height" here until Jan 1 2027 (Kaden: "It should use elevation data like the other models").
    await expect(graphs.locator('.hb-total b')).toHaveText([/^[1-9]\d* cm$/, /cm/, /^[1-9]\d* mm$/]);
    await expect(graphs.locator('.card-note')).toHaveCount(0);
  });
}
