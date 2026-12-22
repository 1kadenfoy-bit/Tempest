import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { csvRows, fetchCameras, parseCameras } from './drivebc';

// Rows of the province's own list, as it stood on Dec 22, 2026.
const csv = readFileSync(new URL('./fixtures/webcams-2026-12-22.csv', import.meta.url), 'utf8');

describe('BC highway cameras', () => {
  it('puts the views of one place together, under the place’s name', () => {
    const sites = parseCameras(csv);
    const whistler = sites.find((s) => s.id === 'drivebc-cameras:519')!;
    expect(whistler).toMatchObject({ name: 'Whistler Village Gate', lat: 50.116028, lon: -122.959218, elevation: 674 });
    expect(whistler.views.map((v) => v.orientation).sort()).toEqual(expect.arrayContaining(['E', 'N', 'S']));
    expect(whistler.views[0]!.imageUrl).toMatch(/^https:\/\/www\.drivebc\.ca\/images\/\d+\.jpg$/);
    expect(new Set(sites.map((s) => s.id)).size).toBe(sites.length);
  });

  it('keeps names that hold no direction, and shows notes without their HTML', () => {
    const sites = parseCameras(csv);
    expect(sites.find((s) => s.id === 'drivebc-cameras:182')).toMatchObject({ name: 'Duffey Lake Road', elevation: 1279 });
    const credits = sites.flatMap((s) => s.views.map((v) => v.credit)).filter(Boolean);
    expect(credits.some((c) => c.startsWith('Counterflow operations in effect for Lions Gate Bridge'))).toBe(true);
    for (const c of credits) expect(c).not.toMatch(/[<>]/);
  });

  it('leaves out rows without a place or a picture: an empty latitude is not 0', () => {
    const head = 'id,cam_group,camName,links_imageURL,latitude,longitude,elevation';
    expect(parseCameras(`${head}\n1,1,A,https://x.ca/1.jpg,,-123,5\n2,2,B,,49,-123,5\n3,3,C,https://x.ca/3.jpg,49,-123,\n`))
      .toMatchObject([{ name: 'C', elevation: null }]);
    expect(parseCameras('')).toEqual([]);
  });

  it('reads quoted commas, quotes and line breaks', () => {
    expect(csvRows('\uFEFFa,b\r\n"x, ""y""","1\n2"')).toEqual([['a', 'b'], ['x, "y"', '1\n2']]);
  });

  it('throws when the list cannot be reached', async () => {
    await expect(fetchCameras(() => Promise.resolve(new Response('', { status: 503 })))).rejects.toThrow('HTTP 503');
  });
});
