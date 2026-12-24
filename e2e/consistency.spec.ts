// Area: data
import type { Page } from '@playwright/test';
import { expect, openSettings, pickLayer, test } from './fixtures';
import { HOME, YOU, dragChart, jump, readings, settled, steady, type MapHandle } from './readings';
import { useRecordedWeather } from './recorded';

// Is the number on screen the right one? These tests check that what the app
// shows depends only on what should change it (the pin, the time, the layer,
// the settings), never on how the map is looked at, the order things were
// tapped in, or the phone's time zone. They run on recorded weather, so the
// same answers come every time, and compare the app with itself: a value that
// changes when it should not is a bug, whatever the value is.

// Mt Seymour area, where the v8 screens place "You · 1,180 m" (e2e/readings.ts).
test.use({ geolocation: YOU, permissions: ['geolocation'] });

test('zooming, panning and tilting the map never change the numbers', async ({ page }) => {
  // Three layers, each at four views. On Wind the streaks redraw the map every
  // frame, which GitHub's machines draw in software: about 3.6 minutes on the
  // build machine with the Nov 28 set (the Nov 20 set lacked the wind, so it
  // did not animate). The time allowed, not any check, went from 4 to 6 minutes.
  test.setTimeout(360_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(HOME);
  await settled(page);
  // Where the time goes, in the log (Dec 11: this test ran out of time on GitHub's machines with the
  // glow drawn on the graphics chip, and nowhere else): the drawing, and each step's seconds and frames.
  const machine = await page.evaluate(() => {
    const g = document.createElement('canvas').getContext('webgl2');
    const ext = g?.getExtension('WEBGL_debug_renderer_info');
    (window as unknown as { framesDrawn: number }).framesDrawn = 0;
    (window as unknown as { tempestMap: { on(e: string, f: () => void): void } }).tempestMap.on('render', () => { (window as unknown as { framesDrawn: number }).framesDrawn++; });
    return `${ext && g ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?'} · ${navigator.hardwareConcurrency} cores`;
  });
  console.log(`[consistency] drawing: ${machine}`);
  let mark = Date.now();
  const lap = async (what: string) => {
    const [frames, why] = await page.evaluate(() => {
      const w = window as unknown as { framesDrawn: number; steadyWhy?: string[] };
      const n = w.framesDrawn;
      const y = w.steadyWhy ?? [];
      w.framesDrawn = 0;
      w.steadyWhy = [];
      return [n, y] as const;
    });
    const s = (Date.now() - mark) / 1000;
    console.log(`[consistency] ${what}: ${s.toFixed(1)} s, ${frames} frames (${(frames / Math.max(s, 0.001)).toFixed(1)} a second)${why.length ? `; not steady yet: ${[...new Set(why)].slice(0, 4).join(' | ').slice(0, 600)}` : ''}`);
    mark = Date.now();
  };
  await lap('opened');
  // A few hours ahead, so the values come from a forecast step, not the first hour.
  await dragChart(page, 0.4);
  await expect(page.locator('#cursor-note')).toHaveText(/^in \d+ h$/);
  const home = await page.evaluate(() => {
    const m = (window as unknown as { tempestMap: MapHandle }).tempestMap;
    const c = m.getCenter();
    return { center: [c.lng, c.lat], zoom: m.getZoom() };
  });

  for (const name of ['Precipitation', 'Temperature', 'Wind']) {
    if (name !== 'Precipitation') await pickLayer(page, name);
    await settled(page);
    await lap(`${name}: settled`);
    const first = await steady(page);
    await lap(`${name}: steady`);
    expect(first.readout, `${name}: a value at the pin`).toMatch(/\d|Dry|Calm/);

    // Close in on the pin, far out over BC, and off to one side tilted: the
    // weather picture is redrawn each time, the numbers must not move.
    for (const view of [
      { center: [YOU.longitude, YOU.latitude], zoom: 14.5 },
      { center: [-123.5, 50.5], zoom: 6.5 },
      { center: [home.center[0]! + 0.15, home.center[1]! - 0.08], zoom: home.zoom + 1, pitch: 50, bearing: 40 },
    ]) {
      await jump(page, view);
      await page.waitForTimeout(200);
      await settled(page);
      await lap(`${name} at zoom ${view.zoom}: settled`);
      expect(await steady(page), `${name} after moving the map to ${JSON.stringify(view)}`).toEqual(first);
      await lap(`${name} at zoom ${view.zoom}: steady`);
    }
    await jump(page, { ...home, pitch: 0, bearing: 0 });
  }
  expect(errors).toEqual([]);
});

test('quick taps end on the last choice: layers, pin and time', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(HOME);
  await settled(page);

  // The last spot tapped is (60, 180), clear of the map options button at the right (Kaden, Dec 24 2026: back above the
  // locate button) and of the peaks' tags, where a tap takes the peak. It is more than one model cell from your location:
  // nearer, your location's forecast stands in until the spot's own comes (Kaden, Dec 21 2026).

  // The answers reached slowly, one step at a time. (Precipitation for the
  // dropped pin: the recorded set holds the point forecast for your location
  // only, and precipitation reads the map files elsewhere.)
  const rainAtYou = await steady(page);
  await pickLayer(page, 'Temperature');
  await settled(page);
  const tempAtYou = await steady(page);
  await pickLayer(page, 'Precipitation');
  await settled(page);
  expect(await steady(page), 'precipitation again').toEqual(rainAtYou);
  await page.mouse.click(60, 180);
  await settled(page);
  const rainThere = await steady(page);
  expect(rainThere.place, 'the tap moved the pin').not.toBe(rainAtYou.place);
  // Your location's measured snow stays there, also where ECCC's measurements do not answer (none is recorded here).
  expect(rainAtYou.before, 'measured at your location').toMatch(/snow/);
  expect(rainThere.before, 'not your location’s measurement').toBe('Dry');
  await page.click('#locate');
  await settled(page);
  expect(await steady(page), 'back at your location').toEqual(rainAtYou);

  // Layers chosen one after another without waiting: what each started
  // loading must not land on top of the last one chosen.
  for (const name of ['Temperature', 'Wind', 'Precipitation', 'Wind', 'Temperature']) await pickLayer(page, name);
  await settled(page);
  expect(await steady(page), 'temperature after quick layer changes').toEqual(tempAtYou);
  await expect(page.locator('body')).toHaveAttribute('data-layer', 'temperature');
  await pickLayer(page, 'Precipitation');
  await settled(page);

  // The pin dropped in three places one after another: the last place wins.
  await page.mouse.click(120, 300);
  // Not (300, 420): the locate button floats there (Kaden, Dec 23 2026: the always-3D mockup's scheme).
  await page.mouse.click(180, 420);
  await page.mouse.click(60, 180);
  await settled(page);
  expect(await steady(page), 'the last tapped place').toEqual(rainThere);

  // Time dragged ahead, then Now: the same hour and the same numbers as before.
  await page.click('#locate');
  await settled(page);
  await dragChart(page, 0.6);
  await expect(page.locator('#cursor-note')).toHaveText(/^in \d+ h$/);
  await page.click('#now-button');
  await settled(page);
  expect(await steady(page), 'back at now').toEqual(rainAtYou);
  expect(errors).toEqual([]);
});

// Opens Save for offline and reads its day marks: the labels and where each sits on the strip.
async function saveCardDays(page: Page) {
  await openSettings(page);
  await page.locator('#save-data').click();
  await expect(page.locator('.ofl-card')).toBeVisible();
  const marks = page.locator('.ofl-days span');
  await expect(marks.first()).toBeVisible();
  const out = await marks.evaluateAll((els) => els.map((e) => ({ text: e.textContent ?? '', left: (e as HTMLElement).style.left })));
  const ofl = page.locator('.ofl-card');
  await ofl.screenshot({ path: `test-results/screens/save-card-days-${(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).replace('/', '-')}.png` });
  return { labels: out.map((m) => m.text), lefts: out.map((m) => m.left) };
}

test('the phone’s time zone does not change the times or days shown', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.goto(HOME);
  await settled(page);
  await page.click('#sheet-handle');
  await expect(page.locator('body')).toHaveAttribute('data-details', 'ready');
  const inBc = { ...(await readings(page)), cards: await page.locator('.details .card-title').allTextContents() };
  const saveCardBc = await saveCardDays(page);
  expect(saveCardBc.labels.length, 'the save card shows day labels').toBeGreaterThan(1);

  // The same app on a phone set to Tokyo time, on the same recorded weather and clock.
  const tokyo = await browser.newContext({
    timezoneId: 'Asia/Tokyo', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    geolocation: YOU, permissions: ['geolocation'],
  });
  try {
    await useRecordedWeather(tokyo);
    const other = await tokyo.newPage();
    await other.goto(HOME);
    await settled(other);
    await other.click('#sheet-handle');
    await expect(other.locator('body')).toHaveAttribute('data-details', 'ready');
    const inTokyo = { ...(await readings(other)), cards: await other.locator('.details .card-title').allTextContents() };
    // Interface rule 35 (Dec 4): a time whose clock differs from the phone's names its zone ("Sat 9 AM PST").
    // The same BC times and days show, with that name; nothing else may differ.
    expect(inTokyo.time, 'the time names the zone the phone is not in').toMatch(/ P[DS]T$/);
    const zoneName = / P[DS]T\b/g;
    expect(JSON.parse(JSON.stringify(inTokyo).replace(zoneName, ''))).toEqual(inBc);
    // The Save for offline card puts its day marks at BC midnight, not the phone's.
    expect(await saveCardDays(other)).toEqual(saveCardBc);
  } finally {
    await tokyo.close();
  }
});

test('the data’s age matches the run and the clock', async ({ page }) => {
  await page.goto(HOME);
  await settled(page);
  await page.click('#sheet-handle');
  await expect(page.locator('body')).toHaveAttribute('data-details', 'ready');
  // "HRDPS 2.5 km · 18Z run · 6 h old": the run's hour, and how old it is by the page's clock.
  const footer = (await page.locator('.details-footer').textContent()) ?? '';
  // Round 5 board (Kaden, Dec 15 2026): the source line reads "00Z run · 7 h old".
  const m = footer.match(/(\d\d)Z run · (\d+) h old/);
  expect(m, footer).not.toBeNull();
  const now = await page.evaluate(() => Date.now());
  const run = new Date(now);
  run.setUTCMinutes(0, 0, 0);
  run.setUTCHours(Number(m![1]));
  if (run.getTime() > now) run.setUTCDate(run.getUTCDate() - 1);
  const hours = Math.floor((now - run.getTime()) / 3_600_000);
  expect(Number(m![2])).toBe(hours);
  // The top bar says the same age.
  await expect(page.locator('#run-age')).toHaveText(new RegExp(`^${hours} h old · `));
});

test('imperial units show the same weather, converted', async ({ page, context }) => {
  test.setTimeout(180_000);
  const temp = (t: string) => Number(t.replace('−', '-').match(/-?\d+/)![0]);
  await page.goto(HOME);
  await pickLayer(page, 'Temperature');
  await settled(page);
  await steady(page); // parts of a forecast still land after "ready" on a slow machine (seen Nov 28: 1 km/h, then 5)
  const c = (await page.locator('.readout-text strong').textContent())!;
  const high = (await page.locator('#summary-before').textContent())!;
  await pickLayer(page, 'Wind');
  await settled(page);
  await steady(page);
  const kmh = (await page.locator('.readout-text strong').textContent())!;
  const gusts = (await page.locator('#summary-before').textContent())!;

  await context.addInitScript(() => {
    const p = JSON.parse(localStorage.getItem('tempest.prefs.v1') ?? '{}') as Record<string, unknown>;
    localStorage.setItem('tempest.prefs.v1', JSON.stringify({ ...p, units: 'imperial' }));
  });
  await page.reload();
  await settled(page);
  await steady(page);
  const mph = (await page.locator('.readout-text strong').textContent())!;
  const gustsMph = (await page.locator('#summary-before').textContent())!;
  await pickLayer(page, 'Temperature');
  await settled(page);
  await steady(page);
  const f = (await page.locator('.readout-text strong').textContent())!;
  const highF = (await page.locator('#summary-before').textContent())!;
  console.log(`${c} = ${f}; ${high} = ${highF}; ${kmh} = ${mph}; ${gusts} = ${gustsMph}`);

  // Each shown number is rounded: a °C shown can be up to half a degree off,
  // nine tenths of a °F once converted, plus the °F's own rounding.
  // The pin's label has no unit letter; the card says it (Kaden, Dec 23 2026: the always-3D mockup's scheme).
  expect(f).toMatch(/°$/);
  await expect(page.locator('#hero-unit')).toHaveText('°F');
  expect(Math.abs(temp(f) - (temp(c) * 9 / 5 + 32))).toBeLessThanOrEqual(1.4);
  const [hiC, loC] = [...high.matchAll(/[+−-]?\d+/g)].map((m) => temp(m[0]));
  const [hiF, loF] = [...highF.matchAll(/[+−-]?\d+/g)].map((m) => temp(m[0]));
  expect(Math.abs(hiF! - (hiC! * 9 / 5 + 32))).toBeLessThanOrEqual(1.4);
  expect(Math.abs(loF! - (loC! * 9 / 5 + 32))).toBeLessThanOrEqual(1.4);
  expect(mph).toMatch(/mph$|Calm/);
  if (!/Calm/.test(kmh)) expect(Math.abs(temp(mph) - temp(kmh) / 1.609344)).toBeLessThanOrEqual(1);
  expect(Math.abs(temp(gustsMph) - temp(gusts) / 1.609344)).toBeLessThanOrEqual(1);
});
