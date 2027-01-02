// Area: weather
import { readFileSync } from 'node:fs';
import { DANGER_COLOURS } from '../core/avalanche/danger';
import { expect, test, type BrowserContext, type Page, pickLayer, reportDir } from './fixtures';

/** The time the page sees: the recorded set's moment, or now with WEATHER=live. */
function pageNow(): number {
  const set = process.env.WEATHER ?? 'default';
  if (set === 'live') return Date.now();
  return Date.parse((JSON.parse(readFileSync(`recorded/${set}/meta.json`, 'utf8')) as { now: string }).now);
}

// The avalanche layer with Avalanche Canada's answers stubbed from saved real
// ones (Nov 17, 2026: early season everywhere), so it runs without live data.
// Report photos are a local test image (Cloudinary is not reachable from the
// cloud session). Does not wait for the pin's weather forecast.
test.use({ geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation'], serviceWorkers: 'block' });

const fixture = (name: string) => readFileSync(new URL(`../adapters/avalanche-canada/fixtures/${name}`, import.meta.url), 'utf8');
const SHOTS = reportDir('avalanche');

/** A drawn test picture (sky and snow) in place of the report's photos, which come from Cloudinary. */
const PHOTO = readFileSync(new URL('./avalanche-test-photo.png', import.meta.url));

/** Products from the saved answer; `rated` gives the BC product three rated days from today (made-up test ratings). */
function products(rated: boolean): string {
  if (!rated) return fixture('products-2026-11-17.json');
  const list = JSON.parse(fixture('products-2026-11-17.json')) as { area: { id: string }; report: Record<string, unknown> }[];
  const bc = list.find((p) => p.area.id.startsWith('53bb614c'))!;
  // Days counted from the page's clock: frozen at the recorded weather's moment (e2e/recorded.ts), or now on live data.
  const day = (k: number) => new Date(pageNow() + k * 86_400_000);
  const r = (v: string, d: string) => ({ rating: { value: v, display: d } });
  const levels: [string, string][][] = [
    [['considerable', 'Considerable'], ['moderate', 'Moderate'], ['low', 'Low']],
    [['high', 'High'], ['considerable', 'Considerable'], ['moderate', 'Moderate']],
    [['extreme', 'Extreme'], ['high', 'High'], ['norating', 'No Rating']],
  ];
  bc.report.dateIssued = day(0).toISOString();
  bc.report.validUntil = day(1).toISOString();
  bc.report.dangerRatings = levels.map((l, k) => ({
    date: { value: day(k).toISOString(), display: new Intl.DateTimeFormat('en-US', { timeZone: 'America/Vancouver', weekday: 'long' }).format(day(k)) },
    ratings: { alp: { display: 'Alpine', ...r(...l[0]!) }, tln: { display: 'Treeline', ...r(...l[1]!) }, btl: { display: 'Below Treeline', ...r(...l[2]!) } },
  }));
  return JSON.stringify(list);
}

async function stub(context: BrowserContext, rated = false) {
  const asked: string[] = [];
  const json = (body: string) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
  await context.route('**/api.avalanche.ca/**', (r) => {
    const u = new URL(r.request().url());
    asked.push(u.pathname + u.search);
    if (u.pathname === '/forecasts/en/areas') return r.fulfill(json(fixture('areas-2026-11-17.json')));
    if (u.pathname === '/forecasts/en/products') return r.fulfill(json(products(rated)));
    if (u.pathname === '/min/submissions') return r.fulfill(json(fixture('min-submissions-2026-11-03_2026-11-17.json')));
    if (u.pathname.startsWith('/min/submissions/')) return r.fulfill(json(fixture('min-submission-5dc16163.json')));
    return r.fulfill({ status: 404, body: '' });
  });
  await context.route('**/res.cloudinary.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' }, body: PHOTO }));
  // No fatal incidents unless a test gives some.
  await context.route('**/incidents-api.avalanche.ca/**', (r) => r.fulfill(json('[]')));
  await context.route('**/collections/weather-alerts/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ type: 'FeatureCollection', features: [], numberMatched: 0, numberReturned: 0 }) }));
  return asked;
}

async function pickAvalanche(page: Page) {
  await page.goto('/?insets=47,34');
  await expect(page.locator('body')).toHaveAttribute('data-pin', /pending|ready/, { timeout: 45_000 });
  await page.click('#layer-button');
  const menu = page.getByRole('dialog', { name: 'Layers' });
  await menu.getByRole('button', { name: 'Avalanche' }).click();
  await expect(page.locator('#layer-name')).toHaveText('Avalanche');
  await expect(page.locator('body')).toHaveAttribute('data-avalanche-map', 'ready', { timeout: 30_000 });
}

/** The value the map's colour lookup holds for the region at a point. */
const regionValue = (page: Page, lng: number, lat: number) => page.evaluate(([x, y]) => {
  const map = (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap;
  const p = map.project([x!, y!]);
  const f = map.queryRenderedFeatures(p, { layers: ['avy-fill'] })[0];
  return f ? (map.getFeatureState({ source: 'avy-regions', id: f.id! }).value as string) : null;
}, [lng, lat]);

test('avalanche: regions coloured as issued, region forecast, report with photos', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const asked = await stub(context);
  await pickAvalanche(page);
  // Areas, products and the last 7 days of reports (BC dates).
  await expect.poll(() => asked.filter((a) => a.startsWith('/min/submissions?')).length).toBeGreaterThan(0);
  const q = new URLSearchParams(asked.find((a) => a.startsWith('/min/submissions?'))!.split('?')[1]);
  expect((new Date(q.get('todate')!).getTime() - new Date(q.get('fromdate')!).getTime()) / 86_400_000).toBe(6);

  // The BC product is early season (valid to Nov 26): the North Shore's region holds that value.
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-122.6, 50.1], zoom: 6.2 }));
  await page.waitForTimeout(800);
  const now = pageNow();
  const expected = now < Date.parse('2026-11-26T00:00:00Z') ? 'earlyseason' : 'none';
  expect(await regionValue(page, -123.08, 49.6)).toBe(expected);
  await expect(page.locator('#legend-row')).toContainText('Early season');
  await expect(page.locator('#run-age')).toContainText(/^Issued /);
  // The source button names the source Auto uses (Kaden, Dec 24 2026: the card should say its source); its menu has
  // Auto first, then Avalanche Canada (Auto in every source menu: Kaden's interface rule, Nov 21).
  await expect(page.locator('#model-pill')).toHaveText('Avalanche Canada');
  await page.locator('#model-pill').click();
  const sources = page.getByRole('dialog', { name: 'Source' });
  await expect(sources.locator('.model-name')).toHaveText(['Auto', 'Avalanche Canada']);
  await expect(sources.locator('.model-age')).toContainText('ago');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/source-menu.png` });
  await sources.locator('.model-row', { hasText: 'Avalanche Canada' }).click();
  await expect(sources).toBeHidden();
  // Report pins: one per report with a place (21 in the saved answer).
  await expect(page.locator('.avy-report-pin')).toHaveCount(21);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}/map.png` });

  // Tap the region: the pin moves there and the region's forecast fills the card.
  // Kaden, Dec 15 2026: "clicking the map brings up a window. It should instead fill the card with the
  // forecast for that area/region." The danger table is card down's; the rest is card up's.
  const box = (await page.locator('#map').boundingBox())!;
  const at = await page.evaluate(() => { const m = (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap; return m.project([-123.3, 49.75]); });
  // Kaden, Dec 15 2026 (Round 9 comment): tapping moves the pin and fills the card but leaves the
  // card where it is (it used to pull the card up).
  const stateBefore = (await page.locator('#sheet').getAttribute('data-state'))!;
  await page.mouse.click(box.x + at.x, box.y + at.y);
  await expect(page.getByRole('dialog', { name: /more regions$/ })).toHaveCount(0);
  await expect(page.locator('#card-peek .card-danger .danger-cell')).toHaveCount(9);
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', stateBefore);
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'up');
  const table = page.locator('#card-peek .card-danger');
  await expect(table.locator('.danger-band')).toHaveText(['Alpine', 'Treeline', 'Below treeline']);
  await expect(table.locator('.danger-cell')).toHaveCount(9);
  await expect(table.locator('.danger-cell.current').first()).toContainText('Early Season');
  // Avalanche Canada's early-season blue.
  await expect.poll(() => table.locator('.danger-cell').first().evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(0, 114, 198)');
  await expect(table.locator('.danger-note')).toContainText('issued');
  const details = page.locator('.details');
  await expect(details.getByRole('link', { name: 'Full bulletin ↗' })).toHaveAttribute('href', /^https:\/\/avalanche\.ca\/forecasts\//);
  await expect(details).toContainText('Daily avalanche forecasts will begin November 25 at 4 PM.');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/region.png` });
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'collapsed');

  // A report pin: the report as written, with its photos.
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-117.6, 51.33], zoom: 9 }));
  await page.waitForTimeout(600);
  const pinBefore = await page.locator('#place-text').textContent();
  await page.locator('.avy-report-pin[data-report="5dc16163-4d1e-4e1a-afbf-1b3590ff3c14"]').click();
  const report = page.getByRole('dialog', { name: /Hope you like rocks/ });
  await expect(report).toBeVisible();
  // Tapping a report does not move the pin.
  expect(await page.locator('#place-text').textContent()).toBe(pinBefore);
  await expect(report.locator('.avy-times')).toContainText('2026-11-15 · by Nathan Britt');
  await expect(report.locator('.avy-observations')).toContainText('Went for a trundle up hermit today');
  await expect(report.locator('.avy-thumb')).toHaveCount(8);
  // Thumbnails ask for a small copy, not the 2000 px original.
  await expect(report.locator('.avy-thumb img').first()).toHaveAttribute('src', /\/image\/upload\/c_limit,w_320,q_auto\//);
  await expect(report.getByRole('link', { name: 'Open this report on avalanche.ca' })).toHaveAttribute('href', 'https://avalanche.ca/mountain-information-network/submissions/5dc16163-4d1e-4e1a-afbf-1b3590ff3c14');
  await report.locator('.avy-photos').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/report.png` });
  await report.locator('.avy-thumb').first().click();
  const photo = page.getByRole('dialog', { name: 'Photo 1 of 8' });
  await expect(photo).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/photo.png` });
  await expect(photo.locator('img')).toHaveAttribute('src', /c_limit,w_\d+,q_auto/);
  expect(await photo.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  // Kaden, Dec 18 2026: "when I click photos I want to be able to swipe between photos".
  const view = (await page.locator('.avy-photo-view').boundingBox())!;
  const swipe = async (from: number, to: number) => {
    await page.mouse.move(view.x + view.width * from, view.y + view.height / 2);
    await page.mouse.down();
    await page.mouse.move(view.x + view.width * to, view.y + view.height / 2, { steps: 5 });
    await page.mouse.up();
  };
  await swipe(0.8, 0.2);
  await expect(page.getByRole('dialog', { name: 'Photo 2 of 8' })).toBeVisible();
  await expect(page.locator('.avy-photo-caption')).toContainText('2 / 8');
  await swipe(0.2, 0.8);
  await expect(page.getByRole('dialog', { name: 'Photo 1 of 8' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog', { name: 'Photo 2 of 8' })).toBeVisible();
  await page.getByRole('button', { name: 'Close photo' }).click();
  await expect(page.locator('.avy-photo-view')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('avalanche: three rated days in the official colours, and the save panel keeps it online only (test ratings)', async ({ page, context }) => {
  await stub(context, true);
  await pickAvalanche(page);
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-122.6, 50.1], zoom: 6.2 }));
  await page.waitForTimeout(800);
  // Highest band today: Considerable.
  expect(await regionValue(page, -123.08, 49.6)).toBe('considerable');
  // The pin names the rating; its number is in the card's danger table, checked below (Kaden,
  // Dec 23 2026: the always-3D mockup's scheme).
  await expect(page.locator('.pin-readout')).toContainText('Considerable');
  // The region's forecast fills the card, the danger table first (Kaden, Dec 15 2026: no window over the map).
  const box = (await page.locator('#map').boundingBox())!;
  const at = await page.evaluate(() => { const m = (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap; return m.project([-123.3, 49.75]); });
  const stateBefore = (await page.locator('#sheet').getAttribute('data-state'))!;
  await page.mouse.click(box.x + at.x, box.y + at.y);
  // The card stays where it was (Kaden, Dec 15 2026, Round 9 comment).
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', stateBefore);
  const cells = page.locator('#card-peek .danger-cell');
  await expect(cells).toHaveCount(9);
  // The card redraws as the time line settles: read the colours once they hold.
  const bg = () => page.locator('#card-peek .danger-cell').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
  // Rows: alpine, treeline, below; columns: today, tomorrow, the day after.
  await expect.poll(bg).toEqual([
    'rgb(247, 148, 30)', 'rgb(237, 28, 36)', 'rgb(35, 31, 32)',
    'rgb(255, 242, 0)', 'rgb(247, 148, 30)', 'rgb(237, 28, 36)',
    'rgb(80, 184, 72)', 'rgb(255, 242, 0)', 'rgb(255, 255, 255)',
  ]);
  await expect(cells.nth(0)).toHaveText('3Considerable');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/region-test-ratings.png` });
  // The card is still down (Kaden, Dec 15 2026, Round 9: a map tap leaves it where it is), so no handle tap here.

  // By height (Kaden, Dec 15 2026): zoomed in, each slope takes its band's colour, the region's edge its highest.
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-123.05, 49.4], zoom: 10.5 }));
  await expect(page.locator('body')).toHaveAttribute('data-avalanche-slopes', 'ready', { timeout: 30_000 });
  expect(await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.getLayoutProperty('avy-slopes', 'visibility'))).toBe('visible');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/slopes.png` });
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-122.6, 50.1], zoom: 6.2 }));
  await page.waitForTimeout(800);

  // The layer settings: band choice recolours the map.
  await page.locator('#sheet-handle').click();
  await page.locator('#layer-settings').click();
  const settings = page.getByRole('dialog', { name: 'Avalanche settings' });
  await settings.getByRole('button', { name: 'Below' }).click();
  await expect.poll(() => regionValue(page, -123.08, 49.6)).toBe('low');
  await settings.getByRole('switch', { name: /Field reports/ }).click();
  await expect(page.locator('.avy-report-pin')).toHaveCount(0);
});

/**
 * An evening in BC (made-up test bulletins on the saved answer's shape): the
 * current BC bulletin was issued at 4 PM and starts tomorrow; Avalanche
 * Canada's archive has today's, with other problems. Shapes as published
 * Dec 17, 2026 (aspectElevations, likelihood ranges, South spelled "s").
 */
async function stubEvening(context: BrowserContext) {
  const asked: string[] = [];
  const json = (body: string) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
  const zone = 'America/Vancouver';
  const ymd = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  const today = ymd(pageNow());
  const plus = (date: string, k: number) => new Date(Date.parse(`${date}T12:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10);
  const aspect = (v: string) => ({ value: v, display: ({ n: 'North', ne: 'Northeast', e: 'East', se: 'Southeast', s: 's', sw: 'Southwest', w: 'West', nw: 'Northwest' } as Record<string, string>)[v] });
  const r = (v: string) => ({ rating: { value: v, display: v[0]!.toUpperCase() + v.slice(1) } });
  const product = (first: string, alp: string, problem: Record<string, unknown>, issued: string) => {
    const list = JSON.parse(fixture('products-2026-11-17.json')) as { area: { id: string }; report: Record<string, unknown> }[];
    const bc = list.find((p) => p.area.id.startsWith('53bb614c'))!;
    bc.report.dateIssued = issued;
    bc.report.validUntil = `${first}T23:00:00Z`;
    bc.report.timezone = zone;
    bc.report.dangerRatings = [0, 1, 2].map((k) => ({
      date: { value: `${plus(first, k)}T20:00:00Z`, display: new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'long' }).format(new Date(`${plus(first, k)}T20:00:00Z`)) },
      ratings: { alp: r(k ? 'considerable' : alp), tln: r('considerable'), btl: r('moderate') },
    }));
    bc.report.problems = [problem];
    return JSON.stringify([bc]);
  };
  // Now: from tomorrow, a storm slab on every aspect at alpine and treeline, likely to possible, size 1 to 2.5.
  const current = product(plus(today, 1), 'high', {
    type: { display: 'Storm Slab' }, comment: '<p>Storm slabs will grow through the day.</p>',
    data: { elevations: [{ value: 'alp', display: 'Alpine' }, { value: 'tln', display: 'Treeline' }], aspects: ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'].map(aspect), likelihood: { value: 'likely_possible', display: 'likely_possible' }, expectedSize: { min: '1.0', max: '2.5' } },
  }, new Date(pageNow() - 3_600_000).toISOString());
  // Archived for each past day asked (today among them): a wind slab on north and northeast alpine slopes only, very likely.
  // Built for the date asked, as the archive answers: the recorded clock is near midnight in BC, so the cursor's
  // nearest hour can fall on either side of it.
  const archived = (date: string) => product(date, 'extreme', {
    type: { display: 'Wind Slab' }, comment: '<p>Fresh wind slabs on north-facing alpine slopes.</p>',
    data: { elevations: [{ value: 'alp', display: 'Alpine' }], aspects: [aspect('n'), aspect('ne')], aspectElevations: ['n_alp', 'ne_alp'], likelihood: { value: 'veryLikely', display: 'veryLikely' }, expectedSize: { min: '2.0', max: '3.0' } },
  }, `${plus(date, -1)}T23:00:00Z`);
  await context.route('**/api.avalanche.ca/**', (route) => {
    const u = new URL(route.request().url());
    asked.push(u.pathname + u.search);
    const at = u.searchParams.get('date');
    if (u.pathname === '/forecasts/en/areas') return route.fulfill(json(fixture('areas-2026-11-17.json')));
    if (u.pathname === '/forecasts/en/products') return route.fulfill(json(!at ? current : archived(ymd(Date.parse(at)))));
    if (u.pathname === '/min/submissions') return route.fulfill(json('[]'));
    return route.fulfill({ status: 404, body: '' });
  });
  await context.route('**/collections/weather-alerts/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ type: 'FeatureCollection', features: [], numberMatched: 0, numberReturned: 0 }) }));
  return { asked, today };
}

// Kaden, Dec 18 2026: "Sometimes when I pick the avalanche layer it won't display any colours on the map"
// (a BC evening: the new bulletins start tomorrow and today was never read from the archive); "you should
// be able to select past days and see what the report said that day"; and the card's slopes, chances and
// sizes must match Avalanche Canada's exactly (it lit only South, nothing for a range of chances, and size 3
// for 1 to 2.5).
test('avalanche: an evening shows today from the archive with its own report; problems drawn as issued', async ({ page, context }) => {
  const { asked, today } = await stubEvening(context);
  await pickAvalanche(page);
  // The recorded clock is late evening in BC: today's bulletin comes from the archive without pulling the card up.
  await expect.poll(() => asked.some((a) => a.startsWith('/forecasts/en/products?date=') && a.includes(today))).toBe(true);
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-122.6, 50.1], zoom: 6.2 }));
  await expect.poll(() => regionValue(page, -123.08, 49.6), { timeout: 15_000 }).toBe('extreme');

  // Card up: today's whole report as archived, and today's column in the danger table.
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'up');
  const details = page.locator('.details');
  await expect(details).toContainText('the bulletin as issued');
  const problem = details.locator('.card-avy-problem');
  await expect(problem).toHaveCount(1);
  await expect(problem.locator('.avy-problem-title')).toHaveText('Wind Slab');
  const lit = () => problem.locator('path.avy-lit').evaluateAll((els) => els.map((e) => (e as SVGElement).dataset.slope));
  await expect.poll(lit).toEqual(['N_alp', 'NE_alp']);
  const on = (title: string) => problem.locator('.avy-q', { hasText: title }).locator('.avy-step.on');
  await expect(on('CHANCES')).toHaveText(['Very Likely']);
  await expect(on('EXPECTED SIZE')).toHaveText(['3 Large2 – 3', '2 Large']);
  // Three past days as issued, then the three forecast days.
  await expect(page.locator('#card-peek .danger-cell')).toHaveCount(18);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/evening-today-archived.png` });

  // A tap on tomorrow in the danger table (Kaden, Dec 18 2026: past days, and any day, can be picked): the current bulletin.
  await page.getByRole('button', { name: /^Show / }).nth(3).click();
  await expect(problem.locator('.avy-problem-title')).toHaveText('Storm Slab');
  await expect(details).not.toContainText('the bulletin as issued');
  // Every aspect at alpine and treeline, none below treeline.
  await expect.poll(async () => (await lit()).length).toBe(16);
  expect((await lit()).some((x) => x!.endsWith('_btl'))).toBe(false);
  await expect(on('CHANCES')).toHaveText(['Likely', 'Possible']);
  // 1 to 2.5 lights sizes 1 and 2, never 3, in Avalanche Canada's words.
  await expect(on('EXPECTED SIZE')).toHaveText(['2 Large1 – 2.5', '1 Small']);
  await problem.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/evening-tomorrow-problem.png` });
  // And back to the oldest past day.
  await page.getByRole('button', { name: /^Show / }).first().click();
  await expect(problem.locator('.avy-problem-title')).toHaveText('Wind Slab');
});

// Kaden, Dec 18 2026: "Every feature the Canadian avalanche map has this map should also have." Conditions
// reports (the guides', as published Dec 18) and Special Public Avalanche Warnings (made-up test area and expiry:
// none was in effect when this was written).
test('avalanche: conditions reports, fatal incidents and a warning area, as on Avalanche Canada’s map', async ({ page, context }) => {
  await stub(context);
  const json = (body: string) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
  const square = { type: 'Polygon', coordinates: [[[-123.4, 49.2], [-122.7, 49.2], [-122.7, 49.6], [-123.4, 49.6], [-123.4, 49.2]]] };
  // Registered after stub(), so these answer first.
  await context.route('**/api.avalanche.ca/mcr', (r) => r.fulfill(json(fixture('mcr-2026-12-18.json'))));
  await context.route('**/api.avalanche.ca/spaw/en/areas', (r) => r.fulfill(json(JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: square }] }))));
  await context.route('**/api.avalanche.ca/spaw/en/products', (r) => r.fulfill(json(JSON.stringify({ expiryDateTime: new Date(pageNow() + 2 * 86_400_000).toISOString() }))));
  await context.route('**/incidents-api.avalanche.ca/v1/public/en/incidents/current-season', (r) => r.fulfill(json(fixture('incidents-2026-12-18.json'))));
  await context.route('**/mountainconditions.ca/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' }, body: PHOTO }));
  await pickAvalanche(page);
  // The warned area, outlined and named. Not in red since Jan 1 2027: Kaden read it as a High rating ("red when there is no red forecasted").
  await expect(page.locator('body')).toHaveAttribute('data-avalanche-warnings', '1');
  expect(await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.getLayoutProperty('avy-spaw-line', 'visibility'))).toBe('visible');
  const line = await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.getPaintProperty('avy-spaw-line', 'line-color') as string);
  expect(Object.values(DANGER_COLOURS).concat('#FF0000')).not.toContain(line.toUpperCase());
  // The reports' age is counted from the page's clock (the recorded weather's day): pick 30 days so the list shows.
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'up');
  await page.locator('#layer-settings').click();
  const settings = page.getByRole('dialog', { name: 'Avalanche settings' });
  await expect(settings.getByRole('switch', { name: /Conditions reports/ })).toBeVisible();
  await settings.getByRole('button', { name: '30 days' }).click();
  await page.keyboard.press('Escape');
  // Every report observed on or after the first of the 30 days (the recorded day is before some were written, and they still count).
  const expected = (JSON.parse(fixture('mcr-2026-12-18.json')) as { dates: string[] }[]).filter((r) => Date.parse(r.dates[0]!) >= pageNow() - 31 * 86_400_000).length;
  await expect(page.locator('body')).toHaveAttribute('data-avalanche-conditions', String(expected));

  // The pin is inside the warned area: the card says so first and links to the warning.
  const details = page.locator('.details');
  await expect(details.locator('.card-link').first()).toContainText('Special Public Avalanche Warning in effect here until');
  await expect(details.getByRole('link', { name: 'Read the warning ↗' })).toHaveAttribute('href', 'https://avalanche.ca/spaw');
  // The card is drawn again as each answer comes in (Dec 24 2026: twice within 20 ms), so the scroll takes the newest one.
  await expect(() => details.locator('.card-link').first().scrollIntoViewIfNeeded({ timeout: 2_000 })).toPass({ timeout: 15_000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/warning-card.png` });

  // A guide's report: its own pin, the report as written, its author and credentials, and its page.
  await page.click('#sheet-handle');
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-117.5, 51.3], zoom: 9 }));
  await page.waitForTimeout(600);
  await page.locator('.avy-mcr-pin[data-report="mcr-6177"]').click();
  const report = page.getByRole('dialog', { name: /./ }).filter({ hasText: 'Mountain Conditions Report' });
  await expect(report).toBeVisible();
  await expect(report.locator('.avy-times')).toContainText('Alex Geary');
  await expect(report.locator('.avy-times')).toContainText('ACMG/IFMGA Mountain Guide');
  await expect(report.getByRole('link', { name: 'Open this report on mountainconditions.ca' })).toHaveAttribute('href', /^https:\/\/mountainconditions\.ca\/reports\//);
  await expect(report.locator('.avy-thumb')).toHaveCount(3);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/conditions-report.png` });
  await page.keyboard.press('Escape');

  // This season's fatal incident: its own pin, Avalanche Canada's description and details, and its page.
  await expect(page.locator('body')).toHaveAttribute('data-avalanche-incidents', '1');
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-117.47, 52.3], zoom: 9 }));
  await page.waitForTimeout(600);
  await page.locator('.avy-incident-pin[data-report="incident-600"]').click();
  const incident = page.getByRole('dialog', { name: /Mt\. Alberta, AB/ });
  await expect(incident).toBeVisible();
  await expect(incident.locator('.avy-times')).toContainText('2026-12-06, 12:30');
  await expect(incident.locator('.avy-times')).toContainText('Mountaineering · 1 fatality');
  await expect(incident).toContainText('Two alpinists were climbing');
  await expect(incident.locator('.avy-facts')).toContainText('Wind Slab');
  await expect(incident.locator('.avy-thumb')).toHaveCount(1);
  await expect(incident.getByRole('link', { name: 'View the full report on avalanche.ca' })).toHaveAttribute('href', 'https://incidents.avalanche.ca/incident/600');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/fatal-incident.png` });
});

// Seen Dec 24, 2026: Avalanche straight to Radar left the danger colours and the report pins under the radar.
test('avalanche: its colours and report pins leave the map when Radar is picked', async ({ page, context }) => {
  await stub(context, true);
  await pickAvalanche(page);
  await expect(page.locator('body')).toHaveAttribute('data-avalanche-map', 'ready', { timeout: 45_000 });
  await expect(page.locator('.avy-report-pin').first()).toBeAttached({ timeout: 30_000 });
  const shown = () => page.evaluate(() => {
    const m = (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap;
    return ['avy-fill', 'avy-casing', 'avy-line'].map((id) => m.getLayoutProperty(id, 'visibility') as string);
  });
  expect(await shown()).toEqual(['visible', 'visible', 'visible']);
  await pickLayer(page, 'Radar');
  await expect.poll(shown).toEqual(['none', 'none', 'none']);
  await expect(page.locator('.avy-report-pin')).toHaveCount(0);
});

test('avalanche: light theme and 3D terrain', async ({ page, context }) => {
  await stub(context, true);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('avy-seeded')) return;
    sessionStorage.setItem('avy-seeded', '1');
    localStorage.setItem('tempest.prefs.v1', JSON.stringify({ layer: 'avalanche', theme: 'light' }));
  });
  // `?3d` draws the ground in 3D on a machine without a graphics chip (Kaden, Dec 23 2026: the map is always in 3D).
  await page.goto('/?insets=47,34&3d');
  await expect(page.locator('#layer-name')).toHaveText('Avalanche');
  await expect(page.locator('body')).toHaveAttribute('data-avalanche-map', 'ready', { timeout: 45_000 });
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-123.1, 49.5], zoom: 9.5, pitch: 55, bearing: 20 }));
  await page.waitForTimeout(2500);
  // The outlines and fills lie on the terrain; the report pins stand on it.
  const draped = await page.evaluate(() => {
    const m = (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap;
    return { terrain: !!m.getTerrain(), fill: m.getLayoutProperty('avy-fill', 'visibility'), casing: m.getPaintProperty('avy-casing', 'line-color') };
  });
  expect(draped.terrain).toBe(true);
  expect(draped.fill).toBe('visible');
  // Light theme: the neutral casing follows the surface token (white).
  expect(String(draped.casing)).toMatch(/255, 255, 255/);
  await page.screenshot({ path: `${SHOTS}/light-3d.png` });
});

// Kaden's phone (Nov 17): "Saved data only" was on with nothing saved, and the
// avalanche layer never asked Avalanche Canada. With nothing saved the switch
// has no effect anywhere (one rule, app/data/connection.ts).
test('avalanche: loads with "saved data only" on and nothing saved', async ({ page, context }) => {
  const asked = await stub(context);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('avy-seeded')) return;
    sessionStorage.setItem('avy-seeded', '1');
    localStorage.setItem('tempest.prefs.v1', JSON.stringify({ savedOnly: true }));
  });
  await pickAvalanche(page);
  expect(asked.some((a) => a.startsWith('/forecasts/en/products'))).toBe(true);
  await expect(page.locator('#run-age')).toContainText(/^Issued /);
});

test('avalanche: a labelled line where the forecasts end, the issued colours unchanged (Dec 5)', async ({ page, context }) => {
  await stub(context);
  await pickAvalanche(page);
  const fillPaint = () => page.evaluate(() => JSON.stringify((window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.getPaintProperty('avy-fill', 'fill-color')));
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-122.6, 50.1], zoom: 6.2 }));
  await page.waitForTimeout(800);
  const before = { value: await regionValue(page, -123.08, 49.6), paint: await fillPaint() };
  // North of the regions: the line, the inside named Avalanche Canada.
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-126, 53], zoom: 5 }));
  await page.waitForFunction(() => (document.body.dataset.borderOnScreen ?? '').includes('Avalanche Canada ends here'), null, { timeout: 30_000 });
  expect((await page.evaluate(() => document.body.dataset.borderOnScreen ?? '')).split('|')).toContain('Avalanche Canada');
  await page.screenshot({ path: `${SHOTS}/forecast-edge.png` });
  // The line is drawn over the map: the regions' colours are exactly as issued.
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-122.6, 50.1], zoom: 6.2 }));
  await page.waitForTimeout(800);
  expect({ value: await regionValue(page, -123.08, 49.6), paint: await fillPaint() }).toEqual(before);
});

// Kaden's first recording (Dec 31 2026): 25 to 46 pictures a second on Avalanche close in and tilted. The colours and
// the edge line were handed to the map again twice a second while it moved, and each time it painted the 3D ground again.
test('avalanche: moving the map hands it nothing that has not changed', async ({ page, context }) => {
  await stub(context);
  await pickAvalanche(page);
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-126, 53], zoom: 5 }));
  await page.waitForFunction(() => (document.body.dataset.borderOnScreen ?? '').includes('Avalanche Canada ends here'), null, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  const handed = await page.evaluate(async () => {
    const map = (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap;
    const line = map.getSource('source-border') as import('maplibre-gl').GeoJSONSource, labels = map.getSource('source-border-labels') as import('maplibre-gl').GeoJSONSource;
    const n = { colours: 0, line: 0, labels: 0 };
    const colour = map.setFeatureState.bind(map), one = line.setData.bind(line), two = labels.setData.bind(labels);
    map.setFeatureState = (...a) => { n.colours += 1; return colour(...a); };
    line.setData = (...a) => { n.line += 1; return one(...a); };
    labels.setData = (...a) => { n.labels += 1; return two(...a); };
    await new Promise<void>((done) => { map.once('moveend', () => done()); map.panBy([40, 30], { duration: 1500 }); });
    await new Promise((r) => setTimeout(r, 600));
    return n;
  });
  // The names along the line still follow the screen; the colours and the line, painted on the ground, stay.
  expect(handed.labels).toBeGreaterThan(0);
  expect(handed).toMatchObject({ colours: 0, line: 0 });
  expect((await page.evaluate(() => document.body.dataset.borderOnScreen ?? '')).split('|')).toContain('Avalanche Canada');
});

// The US avalanche centres (Kaden, Dec 18 2026: "the states has the same system"),
// through avalanche.org, stubbed from saved real answers of Dec 18, 2026 (NWAC,
// Stevens Pass), moved by whole days so their current day is the page's today.
const usFixture = (name: string) => readFileSync(new URL(`../adapters/avalanche-org/fixtures/${name}`, import.meta.url), 'utf8');
function shifted(body: string): string {
  const day = 86_400_000;
  // The NWAC forecast was published 6 PM Pacific the evening before its day: put it 29 h before the page's clock.
  const by = Math.round((pageNow() - 29 * 3_600_000 - Date.parse('2026-12-18T02:00:00Z')) / day) * day;
  return body.replace(/(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?(\+00:00|Z)/g, (_m, t: string) => new Date(Date.parse(`${t}Z`) + by).toISOString().replace('.000Z', '+00:00'));
}
async function stubUs(context: BrowserContext): Promise<string[]> {
  const asked: string[] = [];
  const json = (body: string) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
  await context.route('**/api.avalanche.org/**', (r) => {
    const u = new URL(r.request().url());
    asked.push(u.pathname + u.search);
    if (u.pathname === '/v2/public/products/map-layer') return r.fulfill(json(usFixture('map-layer-2026-12-18.json')));
    if (u.pathname === '/v2/public/avalanche-center/NWAC') return r.fulfill(json(usFixture('center-NWAC-2026-12-18.json')));
    if (u.pathname === '/v2/public/products' && u.searchParams.get('avalanche_center_id') === 'NWAC') return r.fulfill(json(shifted(usFixture('products-NWAC-2026-12-14_2026-12-19.json'))));
    if (u.pathname === '/v2/public/product' && u.searchParams.get('zone_id') === '3024') return r.fulfill(json(shifted(usFixture('product-NWAC-3024-2026-12-18.json'))));
    return r.fulfill({ status: 404, body: '' });
  });
  return asked;
}

test('avalanche: a US zone, coloured and laid out as its centre issued it, with its band heights and field reports link', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await stub(context);
  const asked = await stubUs(context);
  await pickAvalanche(page);
  await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.jumpTo({ center: [-121.3, 47.7], zoom: 7 }));
  // Stevens Pass: Considerable in every band on its day, as NWAC issued it.
  await expect.poll(() => regionValue(page, -121.09, 47.745), { timeout: 20_000 }).toBe('considerable');
  // Only NWAC (the centre on screen) was asked for its bulletins; the zones once for the whole US.
  expect(asked.filter((a) => a === '/v2/public/products/map-layer')).toHaveLength(1);
  expect(asked.filter((a) => a.startsWith('/v2/public/products?')).every((a) => a.includes('avalanche_center_id=NWAC'))).toBe(true);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/us-map.png` });

  // Tap the zone: the pin moves there, the full forecast is asked, and the card fills.
  const box = (await page.locator('#map').boundingBox())!;
  const at = await page.evaluate(() => (window as unknown as { tempestMap: import('maplibre-gl').Map }).tempestMap.project([-121.09, 47.745]));
  await page.mouse.click(box.x + at.x, box.y + at.y);
  await expect.poll(() => asked.some((a) => a.startsWith('/v2/public/product?') && a.includes('zone_id=3024'))).toBe(true);
  await page.click('#sheet-handle');
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'up');
  const table = page.locator('#card-peek .card-danger');
  // The centre's own names for its bands.
  await expect(table.locator('.danger-band')).toHaveText(['Upper Elevations', 'Middle Elevations', 'Lower Elevations']);
  await expect(table.locator('.danger-note')).toContainText('Northwest Avalanche Center');
  const details = page.locator('.details');
  const problem = details.locator('.card-avy-problem');
  await expect(problem.locator('.avy-problem-title')).toHaveText(['Storm Slab', 'Wet Loose']);
  const wet = problem.nth(1);
  const lit = () => wet.locator('path.avy-lit').evaluateAll((els) => els.map((e) => (e as SVGElement).dataset.slope));
  await expect.poll(async () => (await lit()).length).toBe(8);
  expect((await lit()).every((x) => x!.endsWith('_btl'))).toBe(true);
  const on = (title: string) => problem.first().locator('.avy-q', { hasText: title }).locator('.avy-step.on');
  // The US scales, in the centres' own words: "Likely", sizes 1 Small to 4 Historic.
  await expect(on('CHANCES')).toHaveText(['Likely']);
  await expect(problem.first().locator('.avy-q', { hasText: 'CHANCES' }).locator('.avy-step')).toHaveText(['Certain', 'Almost Certain', 'Very Likely', 'Likely', 'Possible', 'Unlikely']);
  await expect(on('EXPECTED SIZE')).toHaveText(['2 Large1 – 2', '1 Small']);
  await expect(details.getByRole('link', { name: 'Field reports on nwac.us ↗' })).toHaveAttribute('href', 'https://nwac.us/observations');
  await expect(details.getByRole('link', { name: 'Full bulletin ↗' })).toHaveAttribute('href', 'https://nwac.us/forecasts/avalanche/stevens-pass');
  await expect(details).toContainText('as Northwest Avalanche Center publishes them for Stevens Pass');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/us-zone.png` });
  expect(errors).toEqual([]);
});
