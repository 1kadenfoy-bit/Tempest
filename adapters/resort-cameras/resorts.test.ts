import { describe, expect, it } from 'vitest';
import { freshUrl } from '../../core/cameras/cameras';
import { areaContains } from '../../core/sources/area';
import { BC } from '../../core/sources/areas';
import { distanceKm } from '../../core/stations/stations';
import { RESORT_CAMERAS } from './resorts';

const views = RESORT_CAMERAS.flatMap((s) => s.views);

describe('resort cameras', () => {
  it('lists each place and each picture once, in BC, over a secure address', () => {
    expect(new Set(RESORT_CAMERAS.map((s) => s.id)).size).toBe(RESORT_CAMERAS.length);
    expect(new Set(views.map((v) => v.imageUrl)).size).toBe(views.length);
    for (const s of RESORT_CAMERAS) expect(areaContains(BC, s.lon, s.lat), s.id).toBe(true);
    for (const v of views) { expect(v.imageUrl).toMatch(/^https:/); expect(v.link).toMatch(/^https:/); }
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
    const v = views.find((x) => x.imageUrl.includes('ozolio'))!;
    const u = new URL(freshUrl(v.imageUrl, new Date(0)));
    expect(u.searchParams.get('cmd')).toBe('poster');
    expect(u.searchParams.get('oid')).toMatch(/^EMB_/);
  });
});
