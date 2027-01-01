// Area: weather
// The Rivers layer (Kaden, Dec 26, 2026: "Once updated river mockup. Start
// implementing it"): how high the rivers stand, at the pin and on the map, the
// rapids, and the gauges, marked as weather stations are.
//
// No recorded set holds the river gauges or their forecast, so their answers
// are made up here in the sources' own form: every river at the middle of its
// own record until now, then rising to twice that in a day.
import { readFileSync } from 'node:fs';
import { expect, test, pickLayer, type Page } from './fixtures';

test.use({ serviceWorkers: 'block' });
const H = 3_600_000, NOW = Date.parse('2026-11-28T06:30:00Z'), hour = Math.floor(NOW / H), headers = { 'access-control-allow-origin': '*' };
const listed = (file: string) => (JSON.parse(readFileSync(`public/rivers/${file}`, 'utf8')) as { gauges: { id: string; prov: string; fc?: 1; pct?: number[] }[] }).gauges;
const gauges = [...listed('gauges.json'), ...listed('gauges-us.json')];
const PLACES = {
  squamish: { lng: -123.2032, lat: 49.795, label: 'Squamish River' },
  // On the river since Dec 30, 2026: a pin a kilometre off it, as before, now has no river (Kaden, Dec 27: "if far say no river").
  elaho: { lng: -123.47841, lat: 50.1332, label: 'Elaho River' },
  bow: { lng: -115.5718, lat: 51.1722, label: 'Bow River' },
  skykomish: { lng: -121.6668, lat: 47.8373, label: 'Skykomish River' },
  monroe: { lng: -121.9922, lat: 47.8386, label: 'Skykomish River' },
  canyon: { lng: -112.13461, lat: 36.09938, label: 'Colorado River' },
  lynn: { lng: -123.0189, lat: 49.3445, label: 'North Vancouver' },
  ridge: { lng: -123.4, lat: 49.42, label: 'Ridge' },
};

async function open(page: Page, at: keyof typeof PLACES, files = true, before = async () => {}, opened = async () => {}) {
  await page.route(/api\.weather\.gc\.ca.*hydrometric/, (r) => {
    const one = /STATION_NUMBER=(\w+)/.exec(r.request().url())?.[1], prov = /PROV_TERR_STATE_LOC=(\w+)/.exec(r.request().url())?.[1], list = gauges.filter((g) => (one ? g.id === one : g.prov === prov));
    const features = list.flatMap((g) => Array.from({ length: one ? 72 : 2 }, (_, k) => ({ properties: { STATION_NUMBER: g.id, DATETIME: new Date(NOW - 30 * 60_000 - k * H).toISOString(), LEVEL: 2, DISCHARGE: g.pct?.[4] ?? 1 } })));
    return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ features }) });
  });
  await page.route('**/station-data/rivers/*.json', (r) => {
    if (!files) return r.fulfill({ status: 404, headers, body: '' });
    const from = hour - (hour % 3), prov = /past-?(\w*)\.json$/.exec(r.request().url())?.[1], body = prov !== undefined
      ? { made: NOW, from: hour - 72, gauges: Object.fromEntries(gauges.filter((g) => g.prov === (prov || 'BC')).map((g) => [g.id, [new Array(73).fill(2), new Array(73).fill(g.pct?.[4] ?? 1)]])) }
      : { made: NOW, asked: NOW, step: 3, gauges: Object.fromEntries(gauges.filter((g) => g.fc && g.pct).map((g) => { const q = Array.from({ length: 80 }, (_, i) => g.pct![4]! * Math.min(2, 1 + i / 8)); return [g.id, { issued: NOW - 12 * H, from, q, lo: q.map((v) => v * 0.8), hi: q.map((v) => v * 1.4) }]; })) };
    return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify(body) });
  });
  await page.route('**/station-data/rivers/year/*.json', (r) => (files ? r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ from: Math.floor(NOW / (24 * H)) - 366, flow: Array.from({ length: 367 }, (_, i) => 150 + 100 * Math.sin(i / 20)) }) }) : r.fulfill({ status: 404, headers, body: '' })));
  await page.addInitScript((pin) => {
    if (!localStorage.getItem('tempest.prefs.v1')) localStorage.setItem('tempest.prefs.v1', JSON.stringify({ lastPin: pin }));
  }, PLACES[at]);
  await before();
  await page.goto('/?insets=47,34');
  await pickLayer(page, 'Rivers');
  await opened();
  await expect(page.locator('body')).toHaveAttribute('data-river-pin', /./, { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-rivers', files ? 'ready' : 'part', { timeout: 60_000 });
}
const marks = (page: Page) => page.locator('.river-gauge');
/** Out to where several gauges are on screen. */
const wide = (page: Page) => page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo({ center: [-123.1, 49.75], zoom: 9 }));

test('at a gauge the card says the level, how that is for the river, and the rapids', async ({ page }) => {
  await open(page, 'squamish');
  await expect(page.locator('body')).toHaveAttribute('data-river-pin', '08GA022');
  await expect(page.locator('#hero-value')).toHaveText(/^2\.\d\d$/);
  await expect(page.locator('#hero-chip-text')).toHaveText('Usual for this river');
  await expect(page.locator('#bin-picker button')).toHaveText(['1 h', '3 h', '6 h']);
  await expect(page.locator('#chart')).toHaveAttribute('data-bars', 'true');
  await expect(page.locator('#run-age')).toContainText('Gauge read');
  await page.click('#sheet-handle');
  const details = page.locator('#sheet');
  await expect(details).toContainText('Devil’s Elbow');
  await expect(details).toContainText('Steamroller');
  await expect(details).toContainText('The past year');
  await expect(details).toContainText(/November average .+, \d+ years/);
  await expect(details).toContainText('This past year');
  await expect(details).not.toContainText(/rafting/i);
  await expect(page.getByRole('link', { name: 'Flood warnings' })).toHaveAttribute('href', /^https:/);
});

// Since Dec 31, 2026 the flow is estimated from the gauges down and up the same
// river (Kaden, Dec 27: "you can estimate its flow along that river based on
// the gauge"), so here the card leads with it instead of with "Usual".
test('without a gauge it estimates the flow, says that it does, and which gauges say so', async ({ page }) => {
  await open(page, 'elaho');
  await expect(page.locator('body')).toHaveAttribute('data-river-pin', 'estimate');
  await expect(page.locator('#hero-value')).toHaveText(/^~\d+$/);
  await expect(page.locator('#hero-chip-text')).toHaveText('Estimate · usual');
  await expect(page.locator('#sheet')).toContainText('Likely');
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toContainText('Flow worked out from');
  await expect(page.locator('#sheet')).toContainText('High or low, from these gauges');
});

// Dec 31, 2026, North Vancouver: the river lines come with the app and the
// readings over the network, so the river at the pin is often found first.
test('a river found before the gauges have answered waits for them', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let answer = () => {};
  const held = new Promise<void>((done) => { answer = done; });
  await open(page, 'lynn', true, async () => {
    await page.route(/hydrometric|station-data\/rivers/, async (r) => { await held; await r.fallback(); });
  }, async () => {
    await expect(page.locator('body')).toHaveAttribute('data-river-pin', 'estimate', { timeout: 60_000 });
    await expect(page.locator('#hero-value')).not.toHaveText(/\d/);
    answer();
  });
  await expect(page.locator('#hero-value')).toHaveText(/^(~[\d.]+|Usual)$/);
  expect(errors).toEqual([]);
});

test('gauges stand on the map as weather stations do, with a window of what was measured', async ({ page }) => {
  await open(page, 'squamish');
  await wide(page);
  await expect(marks(page).first()).toBeAttached();
  await expect(marks(page).first()).toHaveAttribute('aria-label', /^River gauge .+(, rising)?$/);
  // Change: the same gauges say the day ahead.
  await page.locator('#map-switch').getByRole('button', { name: 'Change' }).click();
  await expect(marks(page).locator('.station-value').filter({ hasText: /^\+\d+%$/ }).first()).toBeAttached();
  await marks(page).first().dispatchEvent('click');
  const win = page.getByRole('dialog');
  await expect(win).toContainText('Latest measured');
  await expect(win.locator('.station-panel')).toHaveAttribute('data-series', 'ready', { timeout: 30_000 });
  await expect(win).toContainText('Water Survey of Canada');
  await win.getByRole('button', { name: /on the card/ }).click();
  await expect(win).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveAttribute('data-river-pin', '08GA022');
});

test('the switch in the map options shows the gauges over another layer', async ({ page }) => {
  await open(page, 'ridge');
  await expect(page.locator('body')).toHaveAttribute('data-river-pin', 'none');
  await wide(page);
  await expect(marks(page).first()).toBeAttached();
  await pickLayer(page, 'Precipitation');
  await expect(marks(page)).toHaveCount(0);
  await page.click('#map-layers');
  await page.locator('#gauges-switch').click();
  await page.keyboard.press('Escape');
  await expect(marks(page).first()).toBeAttached();
  await expect(marks(page).first()).toHaveAttribute('data-coloured', 'false');
});

test('without the copied forecast the rivers still show what the gauges read now', async ({ page }) => {
  await open(page, 'squamish', false);
  await expect(page.locator('#hero-value')).toHaveText(/^2\.\d\d$/);
  await wide(page);
  await expect(marks(page).first()).toBeAttached();
});

// Kaden, Dec 27, 2026: "When you click off the river it should snap to the
// river if close enough or if far say no river or no data".
test('a tap beside a river lands on it, and one far from any says there is none', async ({ page }) => {
  await open(page, 'ridge');
  const tap = async (lng: number, lat: number) => {
    const at = await page.evaluate(([x, y]) => {
      const map = (window as unknown as { tempestMap: { jumpTo(o: unknown): void; project(p: unknown): { x: number; y: number } } }).tempestMap;
      map.jumpTo({ center: [x, y], zoom: 13, pitch: 0 });
      return map.project([x!, y!]);
    }, [lng, lat]);
    await page.waitForTimeout(500);
    await page.mouse.click(at.x, at.y);
  };
  const pin = () => page.evaluate(() => (JSON.parse(localStorage.getItem('tempest.prefs.v1')!) as { lastPin: { lng: number; lat: number } }).lastPin);
  // 150 m east of the spot on the Elaho.
  await tap(PLACES.elaho.lng + 0.0021, PLACES.elaho.lat);
  await expect(page.locator('body')).toHaveAttribute('data-river-pin', 'estimate');
  const from = async (lng: number, lat: number) => { const p = await pin(); return Math.hypot((p.lng - lng) * 71_300, (p.lat - lat) * 111_200); };
  // The river runs aslant here, so its nearest point is between the two: moved off the tap, and closer to the spot.
  await expect.poll(() => from(PLACES.elaho.lng + 0.0021, PLACES.elaho.lat)).toBeGreaterThan(50);
  expect(await from(PLACES.elaho.lng, PLACES.elaho.lat)).toBeLessThan(120);
  await tap(-123.4, 49.42);
  await expect(page.locator('body')).toHaveAttribute('data-river-pin', 'none');
  await expect(page.locator('#hero-value')).toHaveText('No river');
});

// Kaden, Dec 27, 2026: "The river data is currently just for bc. Find all the
// data for all of Canada".
test('outside BC a gauge reads the same, and the rivers round it are drawn', async ({ page }) => {
  await open(page, 'bow');
  await expect(page.locator('body')).toHaveAttribute('data-river-pin', '05BB001');
  await expect(page.locator('#hero-chip-text')).toHaveText('Usual for this river');
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo({ center: [-114.6, 51.1], zoom: 8.5 }));
  await expect(marks(page).first()).toBeAttached();
  await expect.poll(() => page.evaluate(() => (window as unknown as { tempestMap: { queryRenderedFeatures(o: unknown): unknown[] } }).tempestMap.queryRenderedFeatures({ layers: ['rivers-line'] }).length), { timeout: 30_000 }).toBeGreaterThan(10);
});

// Kaden, Dec 27, 2026: "make all of North America unified".
test('in the US a gauge reads the same, with its own services named', async ({ page }) => {
  await open(page, 'skykomish');
  await expect(page.locator('body')).toHaveAttribute('data-river-pin', '12134500');
  await expect(page.locator('#hero-chip-text')).toHaveText('Usual for this river');
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toContainText('Gauge 12134500, US Geological Survey');
  await expect(page.locator('#sheet')).toContainText('US National Weather Service');
  await page.click('#sheet-handle');
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: unknown): void } }).tempestMap.jumpTo({ center: [-121.7, 47.7], zoom: 8.5 }));
  await expect(marks(page).first()).toBeAttached();
  await expect.poll(() => page.evaluate(() => (window as unknown as { tempestMap: { queryRenderedFeatures(o: unknown): unknown[] } }).tempestMap.queryRenderedFeatures({ layers: ['rivers-line'] }).length), { timeout: 30_000 }).toBeGreaterThan(10);
});

test('in the US the rapids on record are named, with who marked them', async ({ page }) => {
  await open(page, 'canyon');
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toContainText('Horn Creek Rapids');
  await expect(page.locator('#sheet')).toContainText('Marked by the US Geological Survey and OpenStreetMap');
});

test('in the US the flow between gauges is estimated as in BC', async ({ page }) => {
  await open(page, 'monroe');
  await expect(page.locator('body')).toHaveAttribute('data-river-pin', 'estimate');
  await expect(page.locator('#hero-value')).toHaveText(/^~\d+$/);
  await page.click('#sheet-handle');
  const sheet = page.locator('#sheet');
  await expect(sheet).toContainText('Flow worked out from');
  // One river system: the gauge below, those above, and the branch that joins on the way.
  for (const name of ['Snohomish River', 'Sultan River', 'Snoqualmie River']) await expect(sheet).toContainText(name);
  await expect(sheet).toContainText('Other branch');
});
