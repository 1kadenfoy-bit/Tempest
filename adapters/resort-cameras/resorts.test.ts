import { describe, expect, it } from 'vitest';
import { pictureUrls } from '../../core/cameras/cameras';
import { areaContains } from '../../core/sources/area';
import { ALBERTA, BC } from '../../core/sources/areas';
import { distanceKm } from '../../core/stations/stations';
import { RESORT_CAMERAS, skaping } from './resorts';

const views = RESORT_CAMERAS.flatMap((s) => s.views);
const NOW = new Date('2026-12-22T16:24:00Z');
const urls = views.map((v) => pictureUrls(v.imageUrl, NOW)[0]!);

describe('resort cameras', () => {
  // Alberta's resorts joined on Dec 22, 2026 (Kaden: "Find all the cameras you can"); until then, BC only.
  it('lists each place and each picture once, in BC or Alberta, over a secure address', () => {
    expect(new Set(RESORT_CAMERAS.map((s) => s.id)).size).toBe(RESORT_CAMERAS.length);
    expect(new Set(urls).size).toBe(views.length);
    for (const s of RESORT_CAMERAS) expect(areaContains(BC, s.lon, s.lat) || areaContains(ALBERTA, s.lon, s.lat), s.id).toBe(true);
    for (const u of urls) expect(u).toMatch(/^https:/);
    for (const v of views) { expect(v.link).toMatch(/^https:/); }
  });

  it('keeps the cameras of one resort together, each far enough apart to have a marker', () => {
    for (const a of RESORT_CAMERAS) {
      for (const b of RESORT_CAMERAS) {
        if (a.id >= b.id || a.owner !== b.owner) continue;
        const km = distanceKm(a, b);
        expect(km, `${a.id} and ${b.id}`).toBeGreaterThan(0.1);
        expect(km, `${a.id} and ${b.id}`).toBeLessThan(10);
      }
    }
  });

  it('names the resort with every camera, and says what each picture shows where a place has several', () => {
    for (const s of RESORT_CAMERAS) {
      expect(s.attribution).toContain(s.owner);
      if (s.views.length > 1) for (const v of s.views) expect(v.caption, v.id).not.toBe('');
    }
  });

  it('gives Whistler Blackcomb a camera at its Peak, Roundhouse, Rendezvous and 7th Heaven', () => {
    const names = RESORT_CAMERAS.filter((s) => s.owner === 'Whistler Blackcomb').map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['Whistler Peak', 'Roundhouse Lodge', 'Rendezvous Lodge', '7th Heaven']));
  });

  it('keeps an address’s own query when asking afresh', () => {
    const u = new URL(urls.find((x) => x.includes('ozolio'))!);
    expect(u.searchParams.get('cmd')).toBe('poster');
    expect(u.searchParams.get('oid')).toMatch(/^EMB_/);
  });

  it('asks for a panorama by its time in France, the last hour newest first', () => {
    const at = (iso: string) => skaping('grouse-mountain/peak-cam')(new Date(iso));
    expect(at('2026-12-22T16:24:00Z').map((u) => u.slice(-9, -4))).toEqual(['17-20', '17-10', '17-00', '16-50', '16-40', '16-30']);
    expect(at('2026-12-22T16:24:00Z')[0]).toBe('https://skaping.s3.gra.io.cloud.ovh.net/grouse-mountain/peak-cam/2026/12/22/large/17-20.jpg');
    // Summer time, and past midnight there.
    expect(at('2026-07-01T22:05:00Z').slice(0, 2).map((u) => u.split('peak-cam/')[1])).toEqual(['2026/07/02/large/00-00.jpg', '2026/07/01/large/23-50.jpg']);
  });
});
