// Area: weather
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
// The zoom tests, one file per layer: e2e/borders-zoom-*.spec.ts (Dec 10).
//
// Runs on the set "borders" (recorded/borders: Squamish and the US border,
// zoomed out; Dec 5), recorded by these tests (npm run weather:record).
import { readFileSync } from 'node:fs';
import { expect, test, upTo } from './fixtures';
import { SQUAMISH, SHOTS, body, openAt, view } from './borders-zoom';

test.use({ weather: 'borders' });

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
  // Kaden, Dec 18 2026: HRDPS West added at his request (eleven models).
  const ALL = ['HRDPS', 'HRDPS West', 'RDPS', 'GDPS', 'ECMWF IFS', 'HRRR', 'RRFS', 'GFS', 'ICON-D2', 'ICON-EU', 'ICON'];
  for (const layer of ['Precipitation', 'Temperature', 'Wind']) {
    if (layer !== 'Precipitation') {
      await page.click('#layer-button');
      await page.getByRole('dialog', { name: 'Layers' }).getByRole('button', { name: layer }).last().click();
    }
    const { rows, titles } = await menu('Model');
    expect(rows[0]!.name).toBe('Auto');
    expect(new Set(rows.slice(1).map((r) => r.name))).toEqual(new Set(ALL));
    // Titles are in sentence case since Dec 23 2026 (Kaden: the always-3D mockup's scheme).
    expect(titles).toEqual(['Covers this view', 'Elsewhere']);
    // Over Squamish: Canada's models cover the view; the Alps' do not.
    expect(rows.find((r) => r.name === 'HRDPS')!.group).toBe('covers');
    expect(rows.find((r) => r.name === 'ICON-D2')!.group).toBe('elsewhere');
    // ECMWF IFS is listed for temperature and wind too, and says what it lacks.
    const ecmwf = rows.find((r) => r.name === 'ECMWF IFS')!;
    if (layer === 'Precipitation') expect(ecmwf.grid).not.toContain('no terrain detail');
    else expect(ecmwf.grid).toContain('no terrain detail');
    // So does HRDPS West (no height data either), which covers Squamish.
    const west = rows.find((r) => r.name === 'HRDPS West')!;
    expect(west.group).toBe('covers');
    if (layer === 'Precipitation') expect(west.grid).not.toContain('no terrain detail');
    else expect(west.grid).toContain('no terrain detail');
    // The menu grows from its button: the picture once it has finished.
    if (layer === 'Temperature') { await page.waitForTimeout(600); await page.screenshot({ path: `${SHOTS}/model-menu.png` }); }
    await close();
  }
  for (const [layer, sources] of [['Air quality', ['ECCC RAQDPS (FireWork)', 'CAMS global']], ['Radar', ['ECCC radar']], ['Avalanche', ['Avalanche Canada']]] as const) {
    // Routes is the Find and Trips tabs since Dec 23, 2026 (Kaden), which show the map alone: no weather source to pick.
    await page.click('#layer-button');
    await page.getByRole('dialog', { name: 'Layers' }).getByRole('button', { name: layer }).last().click();
    const { rows, titles } = await menu('Source');
    expect(rows.map((r) => r.name)).toEqual(['Auto', ...sources]);
    // Titles are in sentence case since Dec 23 2026 (Kaden: the always-3D mockup's scheme).
    expect(titles[0]).toBe('Covers this view');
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
  // RAQDPS is read over all of Canada and the US since Dec 30 2026 (Kaden, Dec 27: "include USA in the mix"); it was BC's
  // surroundings only. The set was recorded before, so it lacks that wider picture: a recorded one of Manning Park stands in.
  const picture = readFileSync(new URL('../adapters/eccc-geomet/fixtures/wcs-RAQDPS.Sfc_PM2.5-WildfireSmokePlume-manning-2026-11-18T12.tif', import.meta.url));
  await page.context().route(/geo\.weather\.gc\.ca\/geomet.*request=GetCoverage.*RAQDPS/, (r) => r.fulfill({ contentType: 'image/tiff', headers: { 'access-control-allow-origin': '*' }, body: picture }));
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
  // The height is on the card, not on the label (Kaden, Dec 23 2026: the always-3D mockup's scheme).
  await expect(page.locator('#place-text')).toHaveText(/ · 0 m/);
  await expect(readout).toContainText('°');
  await page.screenshot({ path: `${SHOTS}/pin-on-the-sea.png` });
});
