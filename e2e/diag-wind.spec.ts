import { readFileSync } from 'node:fs';
import { test } from '@playwright/test';

// TEMPORARY (Dec 5): times the point service's answers to the wind requests the
// borders zoom test makes, from GitHub's machines. Removed before merging.
const TEMPLATE = readFileSync('e2e/diag-wind-url.txt', 'utf8').trim();

const ring = { lat: [48.64, 48.64, 49.28, 49.28, 49.92, 49.92, 50.56, 50.56], lon: [-124.16, -122.24, -124.16, -122.24, -124.16, -122.24, -124.16, -122.24] };
function variant(lat: number[], lon: number[], vars?: (v: string) => boolean) {
  const u = new URL(TEMPLATE);
  u.searchParams.set('latitude', lat.map((x) => x.toFixed(4)).join(','));
  u.searchParams.set('longitude', lon.map((x) => x.toFixed(4)).join(','));
  if (vars) u.searchParams.set('hourly', u.searchParams.get('hourly')!.split(',').filter(vars).join(','));
  return u.toString();
}

test('diag: point service timings for the wind requests', async () => {
  test.setTimeout(600_000);
  const tries: [string, string][] = [
    ['template 20 places', TEMPLATE],
    ['ring 8 places, wind', variant(ring.lat, ring.lon)],
    ['ring 8 places, wind, again', variant(ring.lat, ring.lon)],
    ['ring 4 places, wind', variant(ring.lat.slice(0, 4), ring.lon.slice(0, 4))],
    ['ring 1 place, wind', variant(ring.lat.slice(0, 1), ring.lon.slice(0, 1))],
    ['ring 8, heights + speed only', variant(ring.lat, ring.lon, (v) => !v.startsWith('wind_direction'))],
    ['ring 8, heights + direction only', variant(ring.lat, ring.lon, (v) => !v.startsWith('wind_speed'))],
    ['ring 8, heights only', variant(ring.lat, ring.lon, (v) => v.startsWith('geopotential'))],
  ];
  for (const [name, url] of tries) {
    const t0 = Date.now();
    let status: string, size = 0;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      const body = await res.text();
      status = String(res.status); size = body.length;
      if (!res.ok) status += ' ' + body.slice(0, 120);
    } catch (e) { status = String(e).slice(0, 120); }
    console.log(`DIAG ${name}: ${status}, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${size} bytes`);
  }
});
