// The app's own files, kept on the phone by its service worker (public/sw.js).
//
// A new version's worker is installed beside the old one and then waits: it
// takes over when this page says so, never by itself. What the page asks for
// at the moment one worker replaces the other can be lost, with no answer and
// no error, and the map then never finished loading (Dec 22, 2026). So the page
// hands over once the map has been still and complete for a few seconds, or
// when the app is left.
import type { Map as MapLibreMap } from 'maplibre-gl';

/** How long the map has to be complete and still before a new version takes over, in checks a second apart. */
const QUIET_CHECKS = 3;

export function keepAppCopy(map: MapLibreMap): void {
  navigator.serviceWorker.register('sw.js').then((reg) => handOver(reg, map)).catch(() => { /* runs without it */ });
  // Files loaded before the worker took charge (a first visit) may not be in
  // its copy yet: the worker keeps them now, in its own version's copy, so the
  // app opens without signal next time.
  void navigator.serviceWorker.ready.then((reg) => {
    const urls = new Set<string>();
    for (const e of performance.getEntriesByType('resource')) {
      const u = new URL(e.name);
      if (u.origin === location.origin && !u.pathname.endsWith('.pmtiles') && !u.pathname.includes('/tiles/')) urls.add(u.href);
    }
    reg.active?.postMessage({ keep: [...urls] });
  });
}

/** Lets a waiting new version take over at a quiet moment. */
function handOver(reg: ServiceWorkerRegistration, map: MapLibreMap): void {
  const go = () => reg.waiting?.postMessage({ takeOver: true });
  let quiet = 0;
  setInterval(() => {
    if (!reg.waiting) { quiet = 0; return; }
    quiet = map.loaded() && map.areTilesLoaded() && !map.isMoving() ? quiet + 1 : 0;
    if (quiet >= QUIET_CHECKS) go();
  }, 1000);
  // A page that is being reloaded is hidden too, for a moment: its successor is
  // already asking for files then, so only a page still hidden a second later counts.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setTimeout(() => { if (document.hidden) go(); }, 1000);
  });
}
