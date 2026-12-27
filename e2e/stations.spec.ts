// Area: weather
import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page, reportDir, openMapOptions, pickLayer } from './fixtures';

// The weather stations overlay: the switch, markers over the layer, and a
// station's panel. Station answers are stubbed from saved real ones (ECCC,
// Nov 17, 2026; Avalanche Canada's published station list and its documented
// example readings), moved to the present. STATIONS_LIVE=1 leaves ECCC live.
const YOU = { latitude: 49.3895, longitude: -122.948 };
test.use({ geolocation: YOU, permissions: ['geolocation'], serviceWorkers: 'block' });

const LIVE = process.env.STATIONS_LIVE === '1';
const SHOTS = reportDir('stations');
const read = (path: string) => JSON.parse(readFileSync(new URL(`../adapters/${path}`, import.meta.url), 'utf8')) as Record<string, unknown>;
const H = 3_600_000;
const thisHour = () => Math.floor(Date.now() / H) * H;

/** ECCC features with their report times moved so the newest is this hour. */
function eccc(files: string[], newest: string) {
  const shift = thisHour() - new Date(newest).getTime();
  const features = files.flatMap((f) => (read(`eccc-swob/fixtures/${f}`).features as { properties: Record<string, unknown> }[]))
    .map((f) => ({ ...f, properties: { ...f.properties, 'date_tm-value': new Date(new Date(String(f.properties['date_tm-value'])).getTime() + shift).toISOString() } }));
  return { type: 'FeatureCollection', features, numberMatched: features.length, numberReturned: features.length };
}

async function stub(context: BrowserContext) {
  const asked: string[] = [];
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  if (!LIVE) {
    await context.route('**/api.weather.gc.ca/collections/swob-realtime/**', (r) => {
      const url = r.request().url();
      asked.push(url);
      return r.fulfill(json(new URL(url).searchParams.has('msc_id-value')
        ? eccc(['series-callaghan-valley-2026-11-17.json'], '2026-11-17T14:00:00Z')
        : eccc(['latest-cell-124-49-2026-11-17.json', 'latest-cell-124-50-2026-11-17.json'], '2026-11-17T14:00:00Z')));
    });
  }
  await context.route('**/weather.prod.avalanche.ca/**', (r) => {
    const url = r.request().url();
    asked.push(url);
    if (url.endsWith('/stations')) return r.fulfill(json(read('avcan-weather/fixtures/stations-from-page-2026-11-17.json')));
    // The documented example, hourly back from this hour.
    const example = read('avcan-weather/fixtures/measurements-docs-example.json') as unknown as Record<string, unknown>[];
    const rows = Array.from({ length: 48 }, (_, i) => ({ ...example[i % 2], measurementDateTime: new Date(thisHour() - (47 - i) * H).toISOString() }));
    return r.fulfill(json(rows));
  });
  return asked;
}

/**
 * The other networks (Dec 21, 2026), from answers saved that day and moved to
 * the present: the station helper's files, and the US and Austrian servers.
 */
async function stubOthers(context: BrowserContext) {
  const asked: string[] = [];
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  const cell = (key: string) => {
    const c = read(`station-relay/fixtures/cell-${key.replace(/^-/, '')}-2026-12-21.json`) as { stations: { rows: number[][] }[] };
    const newest = Math.max(...c.stations.flatMap((s) => s.rows.map((r) => r[0]!)));
    const shift = thisHour() / 60_000 - newest;
    return { ...c, stations: c.stations.map((s) => ({ ...s, rows: s.rows.map(([t, ...v]) => [t! + shift, ...v]) })) };
  };
  await context.route('**/raw.githubusercontent.com/**', (r) => {
    const path = new URL(r.request().url()).pathname.split('/station-data/')[1]!;
    asked.push(path);
    if (path === 'index.json') return r.fulfill(json({ cells: ['-125_45', '5_45'], us: { cells: ['-125_45'] } }));
    if (path.startsWith('us/')) return r.fulfill(json(read('station-relay/fixtures/us-125_45-2026-12-21.json')));
    return r.fulfill(json(cell(path.slice('cells/'.length, -'.json'.length))));
  });
  await context.route('**/api.weather.gov/**', (r) => {
    const url = r.request().url();
    asked.push(url);
    const f = read('nws-stations/fixtures/latest-ALP55-2026-12-21.json') as { properties: Record<string, unknown> };
    const at = (h: number) => ({ ...f, properties: { ...f.properties, timestamp: new Date(thisHour() - h * H).toISOString() } });
    return r.fulfill(json(url.includes('/latest') ? at(0) : { features: Array.from({ length: 48 }, (_, i) => at(i)) }));
  });
  await context.route('**/wcc.sc.egov.usda.gov/**', (r) => {
    asked.push(r.request().url());
    // The stations' clocks stand 8 hours behind UTC.
    const local = new Date(thisHour() - 8 * H).toISOString().slice(0, 16).replace('T', ' ');
    const data = [{ stationElement: { elementCode: 'TOBS', ordinal: 1, storedUnitCode: 'degF' }, values: [{ date: local, value: 23 }] }, { stationElement: { elementCode: 'SNWD', ordinal: 1, storedUnitCode: 'in' }, values: [{ date: local, value: 40 }] }];
    return r.fulfill(json(new URL(r.request().url()).searchParams.get('stationTriplets')!.split(',').map((stationTriplet) => ({ stationTriplet, data }))));
  });
  return asked;
}

const jump = (page: Page, center: [number, number], zoom: number) =>
  page.evaluate((o) => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo(o), { center, zoom });

/** No two of the added networks' markers stand on each other. */
async function apart(page: Page, sources: string[]) {
  const at = await page.locator('.station-marker').evaluateAll((ms) => ms.map((m) => { const b = m.querySelector('.station-dot')!.getBoundingClientRect(); return { id: (m as HTMLElement).dataset.station!, x: b.x + b.width / 2, y: b.y + b.height / 2 }; }));
  const added = at.filter((m) => sources.some((s) => m.id.startsWith(`${s}:`)));
  for (const a of added) for (const b of at) if (a.id !== b.id) expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.id} and ${b.id}`).toBeGreaterThan(36);
}

/** `in3d`: `?3d` draws the ground in 3D on a machine without a graphics chip (Kaden, Dec 23 2026: the map is always in 3D). */
async function started(page: Page, in3d = false) {
  await page.goto(`/?insets=47,34${in3d ? '&3d' : ''}`);
  await page.waitForFunction(() => document.body.dataset.idle === 'true', undefined, { timeout: 45_000 });
  // Howe Sound to Whistler: the North Shore, Sea to Sky and their stations.
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo({ center: [-123.1, 49.9], zoom: 8.8 }));
}

async function switchOn(page: Page) {
  await openMapOptions(page);
  const panel = page.getByRole('dialog', { name: 'Map' });
  const sw = panel.getByRole('button', { name: 'Weather stations' });
  await expect(sw).toHaveAttribute('aria-pressed', 'false');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel')).toHaveCount(0);
}

test('weather stations: switch on, markers with measured values, tap one for its panel', async ({ page, context }) => {
  const asked = await stub(context);
  await started(page);
  await expect(page.locator('.station-marker')).toHaveCount(0);
  await switchOn(page);

  await expect.poll(() => page.locator('.station-marker').count(), { timeout: 30_000 }).toBeGreaterThan(5);
  if (!LIVE) {
    // Asked politely: hourly reports, by whole-degree cell, only the fields used.
    const q = new URL(asked.find((u) => u.includes('swob-realtime') && u.includes('bbox'))!).searchParams;
    expect(q.get('bbox')).toMatch(/^-?\d+,-?\d+,-?\d+,-?\d+$/);
    expect(q.get('_is-minutely_obs-value')).toBe('false');
    expect(q.get('properties')).toContain('air_temp');
    // Avalanche Canada's mountain station above the North Shore sends no precipitation: not on this layer (Kaden,
    // Dec 26 2026: the stations "work via layer"; it was here without a number before). On Temperature it is, below.
    await expect(page.locator('body')).toHaveAttribute('data-stations', /^\d+$/, { timeout: 30_000 });
    await expect(page.locator('[data-station="avcan-weather:11"]')).toHaveCount(0);
  }
  // Precipitation (the first layer): the past hour's amount beside each marker that measures it.
  await expect(page.locator('.station-value:visible').first()).toHaveText(/ mm$/);
  await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/map.png` });

  // Remembered.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tempest.prefs.v1')!).stations)).toBe(true);

  // Tap a station: its panel, and the pin stays where it was.
  const pinBefore = await page.locator('#place-text').textContent();
  const id = 'eccc-swob:1101300'; // Callaghan Valley
  await page.locator(`[data-station="${id}"]`).click();
  const panel = page.getByRole('dialog').filter({ has: page.locator('.station-panel') });
  await expect(panel).toBeVisible();
  if (!LIVE) {
    await expect(panel.locator('.panel-title')).toHaveText('Callaghan Valley');
    await expect(panel.locator('.panel-caption')).toHaveText('MSC · 887 m');
    await expect(panel.locator('.fact', { hasText: 'Elevation' })).toContainText('887 m');
    await expect(panel.locator('.fact', { hasText: 'From the pin' })).toContainText(/ km$/);
    await expect(panel.locator('.station-when')).toHaveText(/ago|just now/);
    await expect(panel.locator('.station-values .fact-label')).toHaveText(['Air', 'Wind', 'Gust', 'Past hour', 'Snow depth']);
    await expect(panel.locator('.station-values .fact', { hasText: 'Air' })).toContainText('°C');
    await expect(panel.locator('.station-source')).toContainText('Environment and Climate Change Canada');
  }
  await expect(panel.locator('.station-panel')).toHaveAttribute('data-series', 'ready', { timeout: 30_000 });
  // Kaden, Dec 15 2026 (Rounds 7–9): three charts in the layers' style (air, wind, precipitation), all the same height.
  await expect(panel.locator('canvas.station-chart').first()).toBeVisible();
  const heights = await panel.locator('canvas.station-chart').evaluateAll((cs) => cs.map((c) => Math.round(c.getBoundingClientRect().height)));
  expect(heights.length).toBeGreaterThanOrEqual(2);
  expect(new Set(heights).size).toBe(1);
  // Kaden, Dec 21 2026: a snow depth chart, and the times under every chart.
  const blocks = panel.locator('.station-chart-block');
  expect(await blocks.evaluateAll((bs) => bs.every((b) => b.querySelectorAll('.grid-axis span').length >= 4))).toBe(true);
  if (!LIVE) await expect(panel.locator('[data-chart="snow"] .station-chart-note')).toContainText('cm on the ground');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/station.png` });
  // Kaden's weather rule 1 (Dec 3): the panel stands on the bottom edge wherever
  // the marker is, and scrolled to its end, its last line is on screen.
  const fit = await panel.evaluate((p) => {
    const body = p.querySelector('.panel-body')!;
    body.scrollTop = body.scrollHeight;
    const kids = p.querySelectorAll('.station-panel > *');
    return { bottom: p.getBoundingClientRect().bottom, last: kids[kids.length - 1]!.getBoundingClientRect().bottom, screen: innerHeight, anchored: p.style.bottom !== '' };
  });
  expect(fit.anchored).toBe(true);
  expect(fit.bottom).toBeLessThanOrEqual(fit.screen);
  expect(fit.last).toBeLessThanOrEqual(fit.bottom);
  await page.keyboard.press('Escape');
  await expect(page.locator('#place-text')).toHaveText(pinBefore ?? '');
  if (!LIVE) {
    await pickLayer(page, 'Temperature');
    await expect(page.locator('[data-station="avcan-weather:11"]')).toHaveAttribute('aria-label', /Mt\. Strachan, 1,420 m, air /, { timeout: 30_000 });
  }
});

test('weather stations: wind layer labels with arrows, units follow the setting; light theme and 3D terrain', async ({ page, context }) => {
  test.skip(LIVE, 'stubbed only');
  await stub(context);
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ stations: true, layer: 'wind', units: 'imperial', theme: 'light' })));
  await started(page, true);
  const marker = page.locator('[data-station="eccc-swob:10459NN"]'); // Howe Sound - Pam Rocks
  await expect(marker).toBeVisible({ timeout: 30_000 });
  await expect(marker).toHaveAttribute('data-arrow', 'true');
  await expect(marker.locator('.station-value')).toHaveText(/^\d+$/);
  await expect(marker).toHaveAttribute('aria-label', /wind \d+ mph from/);
  // Light theme: the markers take the light tokens (dark ink on white).
  expect(await marker.locator('.station-dot').evaluate((e) => getComputedStyle(e).borderTopColor)).toBe('rgb(14, 27, 36)');
  // 3D terrain: tilted, the markers stand on the ground (MapLibre raises them with the terrain).
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo({ center: [-123.1, 49.75], zoom: 9.5, pitch: 55 }));
  await page.waitForFunction(() => document.body.dataset.stations !== 'loading', undefined, { timeout: 60_000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${SHOTS}/light-3d-wind.png` });
});

// Kaden, Dec 26 2026: "on precip layer. Every weather station that has precip is visible on the map. Same for tides or wind".
test('weather stations follow the layer: only those that measure what it shows, each with its value', async ({ page, context }) => {
  test.skip(LIVE, 'stubbed only');
  await stub(context);
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ stations: true, layer: 'map' })));
  await started(page);
  const settled = () => expect(page.locator('body')).toHaveAttribute('data-stations', /^\d+$/, { timeout: 30_000 });
  const ids = (sel = '') => page.locator(`.station-marker${sel}`).evaluateAll((ms) => ms.map((m) => (m as HTMLElement).dataset.station!).sort());
  // The map alone: every station, none with a number.
  await settled();
  const all = await ids();
  expect(all.length).toBeGreaterThan(5);
  await expect(page.locator('.station-value:visible')).toHaveCount(0);

  const seen: Record<string, string[]> = {};
  for (const layer of ['Precipitation', 'Wind', 'Snow'] as const) {
    await pickLayer(page, layer);
    await settled();
    seen[layer] = await ids();
    expect(seen[layer]!.length, layer).toBeGreaterThan(0);
    await expect(page.locator('.station-value:visible'), layer).toHaveCount(seen[layer]!.length);
    await page.screenshot({ path: `${SHOTS}/layer-${layer.toLowerCase()}.png` });
  }
  // Mt. Strachan measures wind and snow depth, but sends no precipitation.
  expect(all).toContain('avcan-weather:11');
  expect(seen.Wind).toContain('avcan-weather:11');
  expect(seen.Precipitation).not.toContain('avcan-weather:11');
  expect(seen.Snow!.length).toBeLessThan(all.length);
  await expect(page.locator('.station-value:visible').first()).toHaveText(/ cm$/);

  // Nothing a station measures: none on the map, and the switch says why.
  await pickLayer(page, 'Clouds');
  await expect(page.locator('body')).toHaveAttribute('data-stations', 'none');
  await expect(page.locator('.station-marker')).toHaveCount(0);
  await openMapOptions(page);
  await expect(page.locator('.toggle-note')).toHaveText('No weather station measures what Clouds shows');
});

test('weather stations offline: the switch says it needs a connection', async ({ page, context }) => {
  await stub(context);
  await started(page);
  await context.setOffline(true);
  await openMapOptions(page);
  const panel = page.getByRole('dialog', { name: 'Map' });
  await expect(panel.getByRole('button', { name: 'Weather stations' })).toBeDisabled();
  await expect(panel.locator('.toggle-note')).toHaveText('Needs a connection');
  await context.setOffline(false);
});

// Kaden, Dec 21, 2026: "make the weather station data source bigger", then "implement them all".
test('more station networks: the US, the Alps and BC\u2019s snow stations, spread out, each with its panel', async ({ page, context }) => {
  test.skip(LIVE, 'stubbed only');
  test.setTimeout(150_000);
  await stub(context);
  const asked = await stubOthers(context);
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ stations: true, layer: 'temperature' })));
  await started(page);

  // BC: a high snow station, between ECCC's and Avalanche Canada's.
  await jump(page, [-121.1, 49.7], 9.5);
  const snow = page.locator('[data-station="bc-snow:BC-ENV-ASW_1C45P"]');
  await expect(snow).toHaveAttribute('aria-label', 'Weather station July Mountain, 1,860 m, air \u221210\u00b0', { timeout: 30_000 });

  // Snoqualmie Pass: SNOTEL and the National Weather Service. The US lists come once; each marker is one request, 20 at most.
  await jump(page, [-121.43, 47.4], 10);
  await expect(page.locator('[data-station^="usda-snotel:"]').first()).toBeVisible({ timeout: 30_000 });
  const summit = page.locator('[data-station="nws-stations:ALP55"]');
  await expect(summit).toBeVisible({ timeout: 30_000 });
  await apart(page, ['usda-snotel', 'nws-stations']);
  expect(asked.filter((u) => u.includes('/observations/latest')).length).toBeLessThanOrEqual(20);
  expect(asked.filter((u) => u.startsWith('us/'))).toEqual(['us/-125_45.json']);
  await summit.click();
  const panel = page.getByRole('dialog').filter({ has: page.locator('.station-panel') });
  await expect(panel.locator('.panel-title')).toHaveText('Alpental Summit');
  await expect(panel.locator('.station-panel')).toHaveAttribute('data-series', 'ready', { timeout: 30_000 });
  await expect(panel.locator('.station-source')).toContainText('National Weather Service');
  await page.screenshot({ path: `${SHOTS}/us-panel.png` });
  await page.keyboard.press('Escape');

  // A moved map keeps the markers still on screen while it asks again (Kaden, Dec 21: "flash in and out when zooming and panning").
  const there = page.locator('.station-marker[data-station^="nws-stations:"], .station-marker[data-station^="usda-snotel:"]');
  await page.evaluate(() => {
    const w = window as unknown as { gone: string[] };
    w.gone = [];
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.removedNodes) if (n instanceof HTMLElement && n.dataset.station) w.gone.push(n.dataset.station); }).observe(document.querySelector('.maplibregl-canvas-container')!, { childList: true });
  });
  const had = await there.count();
  expect(had).toBeGreaterThan(1);
  await jump(page, [-121.4, 47.41], 10);
  // Past the pause before it asks (600 ms), then until every source has answered.
  await page.waitForTimeout(800);
  await page.waitForFunction(() => document.body.dataset.stations !== 'loading', undefined, { timeout: 30_000 });
  expect(await page.evaluate(() => (window as unknown as { gone: string[] }).gone)).toEqual([]);
  expect(await there.count()).toBeGreaterThanOrEqual(had);

  // Zermatt: Swiss avalanche stations, from the helper alone.
  await jump(page, [7.75, 46.05], 9.5);
  const swiss = page.locator('[data-station="slf:ZER1"]');
  await expect(swiss).toBeVisible({ timeout: 30_000 });
  await apart(page, ['slf']);
  await swiss.click();
  await expect(panel.locator('.station-source')).toContainText('SLF');
  await expect(panel.locator('canvas.station-chart').first()).toBeVisible();
});

test('more station networks: when the helper cannot be reached, Canada\u2019s stations show as before', async ({ page, context }) => {
  test.skip(LIVE, 'stubbed only');
  await stub(context);
  await context.route('**/raw.githubusercontent.com/**', (r) => r.fulfill({ status: 500, body: '' }));
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ stations: true, layer: 'temperature' }))); // Temperature: this station sends no precipitation (Kaden's rule 38, Dec 26 2026).
  await started(page);
  await expect(page.locator('[data-station="avcan-weather:11"]')).toBeVisible({ timeout: 30_000 });
  expect(await page.locator('.station-marker').count()).toBeGreaterThan(5);
});

// Kaden, Dec 22 2026, in Ontario: "there are none within a large radius". Zoomed out, the stations went.
test('weather stations zoomed out: still there, thinned so they do not cover each other, and asked by larger boxes', async ({ page, context }) => {
  const asked = await stub(context);
  await started(page);
  await switchOn(page);
  await expect.poll(() => page.locator('.station-marker').count(), { timeout: 30_000 }).toBeGreaterThan(5);
  // The first view's own questions are all asked before the next view's are counted: Avalanche Canada's come last.
  await expect(page.locator('body')).toHaveAttribute('data-stations', /^\d+$/, { timeout: 30_000 });
  asked.length = 0;
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo({ center: [-123.1, 49.9], zoom: 6.5 }));
  await expect.poll(() => asked.some((u) => u.includes('bbox')), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('body')).toHaveAttribute('data-stations', /^\d+$/, { timeout: 30_000 });
  const boxes = asked.filter((u) => u.includes('bbox')).map((u) => new URL(u).searchParams.get('bbox')!.split(',').map(Number));
  expect(boxes.every(([w, s, e, n]) => e! - w! === 5 && n! - s! === 5)).toBe(true);
  // Avalanche Canada answers one station at a time: not asked for a view this wide.
  expect(asked.some((u) => u.includes('weather.prod.avalanche.ca'))).toBe(false);
  const spots = await page.locator('.station-marker').evaluateAll((els) => els.map((el) => { const r = el.querySelector('.station-dot')!.getBoundingClientRect(); return [r.x, r.y] as const; }));
  expect(spots.length).toBeGreaterThan(1);
  for (const [i, a] of spots.entries()) for (const b of spots.slice(i + 1)) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(38);
});

// Kaden, Dec 22, 2026: "Add home stations but make their icon unique so I know it's less reliable. Find stations for all of North America".
// Kaden, Dec 22, 2026, later: "I don't like the house icon ... like a regular station but a orange yellow".
test('home stations are orange-yellow and say so; US airports and industry stations need no asking', async ({ page, context }) => {
  test.skip(LIVE, 'stubbed only');
  await stub(context);
  const asked = await stubOthers(context);
  const at = thisHour() / 60_000;
  const row = (id: string, name: string, lat: number, lon: number, network: string, air: number) => [id, name, lat, lon, 229, network, at, air, 11, 240, 20, 0, null, 86, null];
  await context.route('**/station-data/index.json', (r) => r.fulfill({ json: { cells: [], latest: ['-80_40'], us: { cells: ['-80_40'] } }, headers: { 'access-control-allow-origin': '*' } }));
  await context.route('**/station-data/us/**', (r) => r.fulfill({ json: { nws: [['KBUF', 'Buffalo', 43.0, -78.85, 215, 'NWS']], snotel: [] }, headers: { 'access-control-allow-origin': '*' } }));
  await context.route('**/station-data/latest/**', (r) => r.fulfill({ json: { stations: [
    row('KBUF', 'Buffalo Niagara Intl', 43.0, -78.85, 'Airport', 2), row('NYT01', 'I-190 Bridge', 43.15, -78.95, 'NYSDOT', 1),
    row('AV321', 'Innisfil', 43.2, -79.25, 'APRSWXNET', 3),
    // A home station on the airport's doorstep gives way to it.
    row('EW1', 'Buffalo', 43.005, -78.855, 'APRSWXNET', 9),
  ] }, headers: { 'access-control-allow-origin': '*' } }));
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ stations: true, layer: 'temperature' })));
  await started(page);
  await jump(page, [-79.0, 43.07], 9);
  const mine = page.locator('[data-station="home-stations:AV321"]');
  await expect(mine).toHaveAttribute('aria-label', 'Home weather station Innisfil, 229 m, air 3\u00b0', { timeout: 30_000 });
  const ring = (m: typeof mine) => m.locator('.station-dot').evaluate((e) => getComputedStyle(e).borderTopColor);
  // The warning colour of the always-3D mockup's scheme (Kaden, Dec 23 2026; before, rgb(245, 184, 61)).
  expect(await ring(mine)).toBe('rgb(246, 184, 102)');
  const airport = page.locator('[data-station="nws-stations:KBUF"]');
  await expect(airport).toBeVisible();
  expect(await ring(airport)).not.toBe(await ring(mine));
  await expect(page.locator('[data-station="noaa-madis:NYT01"]')).toBeVisible();
  await expect(page.locator('[data-station="home-stations:EW1"]')).toHaveCount(0);
  expect(asked.filter((u) => u.includes('/observations/latest'))).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/home.png` });
  await mine.click();
  const panel = page.getByRole('dialog').filter({ has: page.locator('.station-panel') });
  await expect(panel.locator('.panel-caption')).toHaveText('Home station \u00b7 229 m');
  await expect(panel.locator('.station-home')).toContainText('trust it less than an official one');
  await expect(panel.locator('.station-panel')).toHaveAttribute('data-series', 'ready', { timeout: 30_000 });
  await expect(panel.locator('.station-source')).toContainText('NOAA and its data providers disclaim liability');
  await page.screenshot({ path: `${SHOTS}/home-panel.png` });
});

// Kaden, Dec 26, 2026: "Bouyus and weather stations in the water should be added like weather stations".
test('buoys stand on the water like any station, with their waves and the water\u2019s temperature', async ({ page, context }) => {
  test.skip(LIVE, 'recorded answers');
  await stub(context);
  const now = thisHour() / 60_000;
  const rows = Array.from({ length: 48 }, (_, i) => [now - (47 - i) * 60, 8.6, 43.2, 100, 54, null, null, null, null, 1.7, 5, 8.1]);
  const cors = { headers: { 'access-control-allow-origin': '*' } };
  await context.route('**/raw.githubusercontent.com/**', (r) => (r.request().url().endsWith('index.json')
    ? r.fulfill({ json: { cells: ['-125_45'], latest: [], us: { cells: [] } }, ...cors })
    : r.fulfill({ json: { notices: [], stations: [{ id: '46146', src: 'buoys', name: 'Halibut Bank buoy', by: 'Environment and Climate Change Canada', lat: 49.34, lon: -123.73, elev: null, rows }] }, ...cors })));
  await page.addInitScript(() => localStorage.setItem('tempest.prefs.v1', JSON.stringify({ stations: true, layer: 'wind' })));
  await started(page);
  await jump(page, [-123.73, 49.42], 9);
  const buoy = page.locator('[data-station="buoys:46146"]');
  await expect(buoy).toHaveAttribute('aria-label', 'Weather station Halibut Bank buoy, wind 43 km/h from E', { timeout: 30_000 });
  await buoy.click();
  const panel = page.getByRole('dialog').filter({ has: page.locator('.station-panel') });
  await expect(panel.locator('.station-values')).toContainText('Waves1.7 m');
  await expect(panel.locator('.station-values')).toContainText('Between waves5 s');
  await expect(panel.locator('.station-values')).toContainText('Water8 \u00b0C');
  await expect(panel.locator('.station-panel')).toHaveAttribute('data-series', 'ready', { timeout: 30_000 });
  await expect(panel.locator('[data-chart="waves"]')).toBeVisible();
  await expect(panel.locator('[data-chart="water"]')).toBeVisible();
  await expect(panel.locator('.station-link')).toHaveAttribute('href', 'https://www.ndbc.noaa.gov/station_page.php?station=46146');
});
