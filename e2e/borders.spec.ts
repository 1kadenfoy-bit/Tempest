// Model borders, the zoom glitch and the source menus (Kaden, Dec 5, 2026).
//
// Auto fills every spot from the best source that reaches it and draws a
// labelled line where the source changes; a source picked by hand shows only
// itself (grey beyond, "HRDPS ends here", the time bar ends where it ends, a
// pin outside says so); every layer's menu lists all its sources, grouped.
// The glitch: Temperature on Auto, centred on Squamish (-123.15, 49.75),
// zoomed out from 10 to 3 lost its fill at zoom 6 to 4.5 and said "the
// forecast service is busy" for ever (the screen reached past HRDPS, and the
// point service refused the whole request for the nodes outside it).
//
// Runs on the set "borders" (recorded/borders: Squamish and the US border,
// zoomed out; Dec 5), recorded by these tests (npm run weather:record).
import { expect, test, upTo, reportDir, type Page } from './fixtures';

test.use({ weather: 'borders' });

const SQUAMISH = { latitude: 49.75, longitude: -123.15 };
const SHOTS = reportDir('borders');
const body = (page: Page, key: string) => page.evaluate((k) => document.body.dataset[k] ?? '', key);

/** Opens the app with the phone (and so the pin) at a place, on a layer, with any source picked by hand. */
async function openAt(page: Page, at: { latitude: number; longitude: number }, layer: string, models: Record<string, string> = {}) {
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation(at);
  await page.addInitScript(([l, m]) => {
    const key = 'tempest.prefs.v1';
    const old = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    localStorage.setItem(key, JSON.stringify({ ...old, layer: l, layerModels: m }));
  }, [layer, models] as const);
  await page.goto('/?insets=47,34');
  await page.waitForFunction(() => document.body.dataset.run === 'ready', null, { timeout: 90_000 });
}

/** Moves the map and waits for the fill drawn for that view. */
async function view(page: Page, lon: number, lat: number, zoom: number) {
  await page.evaluate(() => { document.body.dataset.fill = ''; });
  await page.evaluate(([x, y, z]) => (window as unknown as { tempestMap: { jumpTo(o: object): void } }).tempestMap.jumpTo({ center: [x, y], zoom: z }), [lon, lat, zoom] as const);
  await page.waitForFunction(() => document.body.dataset.fill === 'ready', null, { timeout: upTo(120_000) });
  // The border and the top bar follow the fill.
  await page.waitForTimeout(300);
}

const ZOOMS = [10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6, 5.5, 5, 4.5, 4, 3.5, 3];

for (const [id, name] of [['temperature', 'Temperature'], ['wind', 'Wind'], ['precipitation', 'Precipitation']] as const) {
  test(`${name}, Auto: a fill at every zoom from 10 to 3 and back, and a labelled border past HRDPS`, async ({ page }) => {
    // Live or recording, each zoomed-out step reads every model's map pieces through the recorder (about a minute each).
    // On recorded weather Wind took 9.6 minutes on the build machine (Dec 5): its streaks redraw the map every frame,
    // which these machines draw in software, so each check waits for a frame (as in consistency.spec.ts). The time
    // allowed, not any check, is 15 minutes.
    test.setTimeout(upTo(2_400_000, 900_000));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openAt(page, SQUAMISH, id);
    for (const z of [...ZOOMS, ...ZOOMS.slice(0, -1).reverse()]) {
      await view(page, SQUAMISH.longitude, SQUAMISH.latitude, z);
      // Something is drawn: the models the map shows are named, and nothing says the service is busy.
      expect(await body(page, 'mapSources'), `sources at zoom ${z}`).not.toBe('');
      await expect(page.locator('#chart-status')).not.toHaveText(/busy|not available|did not load/);
      const on = (await body(page, 'borderOnScreen')).split('|').filter(Boolean);
      if (z <= 3) {
        // The map above the sheet reaches past HRDPS: the line is on screen, each side named with its grid
        // (at zoom 3.5 to 4 it runs under the sheet or the map's credits: only HRDPS shows).
        expect(on, `border at zoom ${z}`).toContain('HRDPS 2.5 km');
        expect(on.length, `both sides named at zoom ${z}`).toBeGreaterThan(1);
      }
      // The top bar says "beyond the line" exactly when a line shows above the sheet and the credits.
      if (on.length) await expect(page.locator('#run-age')).toContainText('beyond the line');
      else await expect(page.locator('#run-age')).not.toContainText('beyond the line');
      if (z >= 8) expect(await body(page, 'border'), `no border at zoom ${z}`).toBe('');
    }
    if (id === 'temperature') {
      await view(page, SQUAMISH.longitude, SQUAMISH.latitude, 4);
      await page.screenshot({ path: `${SHOTS}/coast-auto-temperature.png` });
    }
    expect(errors).toEqual([]);
  });
}

test('HRDPS picked by hand: grey beyond with "HRDPS ends here", the time bar ends at 48 h, a pin outside says so', async ({ page }) => {
  test.setTimeout(upTo(300_000, 180_000));
  // The phone (and the pin) on Hawaii's Big Island, outside HRDPS's area (on land: the open sea has no
  // ground height to read, so its pin would wait for one).
  await openAt(page, { latitude: 19.7, longitude: -155.5 }, 'temperature', { temperature: 'hrdps' });
  // Zoom 3: at 3.5 HRDPS's edge runs under the sheet, where no label is put (as in the zoom tests).
  await view(page, SQUAMISH.longitude, SQUAMISH.latitude, 3);
  await expect(page.locator('#model-pill-label')).toHaveText('HRDPS');
  // Only HRDPS on the map, and the line where it ends.
  expect(await body(page, 'mapSources')).toBe('hrdps');
  const on = (await body(page, 'borderOnScreen')).split('|');
  expect(on).toContain('HRDPS ends here');
  expect(on).toContain('HRDPS 2.5 km');
  await expect(page.locator('#run-age')).toContainText('this view reaches outside HRDPS');
  // The time line is HRDPS's alone: at most 48 hours, and the week strip names its end.
  const [models, first, last] = (await body(page, 'timeline')).split('|');
  expect(models).toBe('hrdps');
  expect((Date.parse(last!) - Date.parse(first!)) / 3_600_000).toBeLessThanOrEqual(48);
  await expect(page.locator('#week-beyond')).toHaveText('Beyond HRDPS');
  // The pin outside: no borrowed value from another model.
  await expect(page.locator('.pin-readout')).toContainText('Outside HRDPS');
  expect(await body(page, 'series')).toBe('outside');
  await page.screenshot({ path: `${SHOTS}/coast-hrdps-by-hand.png` });
});

test('the US border: Auto hands over from HRDPS to HRRR, each side labelled; HRRR by hand ends at its edge', async ({ page }) => {
  test.setTimeout(upTo(300_000, 180_000));
  await openAt(page, { latitude: 49, longitude: -120 }, 'precipitation');
  // South along -120°: HRDPS reaches to about 40° N there, where HRRR takes over.
  await view(page, -120, 42, 4);
  const on = (await body(page, 'borderOnScreen')).split('|');
  expect(on).toContain('HRDPS 2.5 km');
  expect(on).toContain('HRRR 3 km');
  await page.screenshot({ path: `${SHOTS}/us-border-auto.png` });
  // HRRR by hand: HRRR only, grey north of it, and where it ends.
  await page.click('#model-pill');
  await page.getByRole('dialog', { name: 'Model' }).locator('.model-row[data-source="hrrr"]').click();
  await expect(page.locator('#model-pill-label')).toHaveText('HRRR');
  // HRRR's own northern edge is near BC's border.
  await view(page, -120, 47, 4);
  expect(await body(page, 'mapSources')).toBe('hrrr');
  expect((await body(page, 'borderOnScreen')).split('|')).toContain('HRRR ends here');
  await page.screenshot({ path: `${SHOTS}/us-border-hrrr-by-hand.png` });
});

test('every layer’s source menu lists all its sources, grouped by whether they cover the view', async ({ page }) => {
  test.setTimeout(upTo(300_000, 180_000));
  await openAt(page, SQUAMISH, 'precipitation');
  const menu = async (title: string) => {
    await page.click('#model-pill');
    const d = page.getByRole('dialog', { name: title });
    await expect(d).toBeVisible();
    // Each row's age is checked when the menu opens.
    await expect(d.locator('.model-age', { hasText: 'checking' })).toHaveCount(0, { timeout: 30_000 });
    const rows = await d.locator('.model-row').evaluateAll((els) => els.map((e) => ({ name: e.querySelector('.model-name')?.textContent ?? '', group: (e as HTMLElement).dataset.group ?? '', grid: e.querySelector('.model-grid')?.textContent ?? '' })));
    const titles = await d.locator('.group-title').allTextContents();
    return { d, rows, titles };
  };
  const close = async () => { await page.keyboard.press('Escape'); await expect(page.locator('.panel')).toHaveCount(0); };
  const ALL = ['HRDPS', 'RDPS', 'GDPS', 'ECMWF IFS', 'HRRR', 'RRFS', 'GFS', 'ICON-D2', 'ICON-EU', 'ICON'];
  for (const layer of ['Precipitation', 'Temperature', 'Wind']) {
    if (layer !== 'Precipitation') {
      await page.click('#layer-button');
      await page.getByRole('dialog', { name: 'Condition layer' }).getByRole('button', { name: layer }).last().click();
    }
    const { rows, titles } = await menu('Model');
    expect(rows[0]!.name).toBe('Auto');
    expect(new Set(rows.slice(1).map((r) => r.name))).toEqual(new Set(ALL));
    expect(titles).toEqual(['COVERS THIS VIEW', 'ELSEWHERE']);
    // Over Squamish: Canada's models cover the view; the Alps' do not.
    expect(rows.find((r) => r.name === 'HRDPS')!.group).toBe('covers');
    expect(rows.find((r) => r.name === 'ICON-D2')!.group).toBe('elsewhere');
    // ECMWF IFS is listed for temperature and wind too, and says what it lacks.
    const ecmwf = rows.find((r) => r.name === 'ECMWF IFS')!;
    if (layer === 'Precipitation') expect(ecmwf.grid).not.toContain('no terrain detail');
    else expect(ecmwf.grid).toContain('no terrain detail');
    // The menu grows from its button: the picture once it has finished.
    if (layer === 'Temperature') { await page.waitForTimeout(600); await page.screenshot({ path: `${SHOTS}/model-menu.png` }); }
    await close();
  }
  for (const [layer, sources] of [['Air quality', ['ECCC RAQDPS (FireWork)', 'CAMS global']], ['Radar', ['ECCC radar']], ['Avalanche', ['Avalanche Canada']], ['Map', ['Protomaps']]] as const) {
    await page.click('#layer-button');
    await page.getByRole('dialog', { name: 'Condition layer' }).getByRole('button', { name: layer }).last().click();
    const { rows, titles } = await menu('Source');
    expect(rows.map((r) => r.name)).toEqual(['Auto', ...sources]);
    expect(titles[0]).toBe('COVERS THIS VIEW');
    await close();
  }
});

test('ECMWF IFS by hand on temperature: its own 2 m temperature, said to have no terrain detail', async ({ page }) => {
  test.setTimeout(upTo(300_000, 180_000));
  await openAt(page, SQUAMISH, 'temperature', { temperature: 'ecmwf' });
  await view(page, SQUAMISH.longitude, SQUAMISH.latitude, 8);
  expect(await body(page, 'mapSources')).toBe('ecmwf');
  await expect(page.locator('#run-age')).toContainText('no terrain detail');
  // The pin reads ECMWF's own 2 m temperature: a number, not "–".
  await expect(page.locator('.pin-readout')).toContainText('°', { timeout: upTo(90_000) });
});

test('air quality, Auto: RAQDPS, CAMS beyond, and the line between them', async ({ page }) => {
  test.setTimeout(upTo(300_000, 180_000));
  await openAt(page, SQUAMISH, 'air-quality');
  await page.evaluate(() => (window as unknown as { tempestMap: { jumpTo(o: object): void } }).tempestMap.jumpTo({ center: [-125, 50], zoom: 4 }));
  await page.waitForFunction(() => document.body.dataset.airSources === 'eccc,cams' || document.body.dataset.airSources === 'cams,eccc', null, { timeout: upTo(120_000) });
  await page.waitForFunction(() => (document.body.dataset.borderOnScreen ?? '').includes('RAQDPS 10 km'), null, { timeout: 30_000 });
  expect((await body(page, 'borderOnScreen')).split('|').some((x) => x.startsWith('CAMS 40 km'))).toBe(true);
  await expect(page.locator('#run-age')).toContainText('RAQDPS · CAMS beyond the line');
  await page.screenshot({ path: `${SHOTS}/air-auto.png` });
});

// Kaden, Dec 5: "the pin should just use the elevation of that body of water". The terrain
// service has no tile over the open sea (it answers 404): that reads as sea level, not a wait.
test('a pin on the open sea reads sea level, and its value, instead of waiting', async ({ page }) => {
  test.setTimeout(upTo(300_000, 180_000));
  await openAt(page, { latitude: 36, longitude: -142 }, 'temperature');
  const readout = page.locator('.pin-readout');
  await expect(readout).toHaveAttribute('data-loading', 'false', { timeout: upTo(90_000) });
  await expect(readout).toContainText('0 m');
  await expect(readout).toContainText('°');
  await page.screenshot({ path: `${SHOTS}/pin-on-the-sea.png` });
});
