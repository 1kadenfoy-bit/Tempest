// Tempest service worker: keeps the app's own files on the device so it opens
// fast and without signal. Map files and weather are not handled here; they
// go through the app's store (saved areas, M3 and M8). No background work: the
// worker only answers requests the open app makes.
//
// One whole copy of one version at a time (Nov 28, e2e/update.spec.ts). The
// build stamps VERSION with a fingerprint of its file list
// (tools/stamp-sw.ts), so each new version is a new worker, which the browser
// installs beside the old one: it keeps every file of the new version first,
// and only then, when the page says so (app/offline/app-copy.ts) or the app is
// closed, takes over and drops the old copy. If the signal drops while
// it keeps them, the install fails and the old copy stays whole. Before, this
// file never changed: the phone kept the first version it installed and
// opened it without signal for good.
const VERSION = 'dev';
const CACHE = `tempest-app-${VERSION}`;
// Saved areas' terrain tiles, map fonts and icons (app/offline/saved-areas.ts).
const SAVED = 'tempest-saved-v1';
// Hosts whose files saved areas keep (app/map/terrain-source.ts, app/map/style.ts).
const SAVED_HOSTS = new Set(['tiles.mapterhorn.com', 'protomaps.github.io']);
// The same files for places only looked at, so going back there downloads
// nothing: the newest SEEN_MOST of them (about 70 MB of terrain). They do not
// change once published. Apart from the saved areas' own copies, which stay until deleted.
const SEEN = 'tempest-seen-v1';
const SEEN_MOST = 1500;
let seenAdded = 0;
async function keepSeen(url, res) {
  const cache = await caches.open(SEEN);
  await cache.put(url, res);
  // Counting takes a moment, so only now and then; the oldest come first.
  if (++seenAdded % 50 !== 1) return;
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - SEEN_MOST)).map((k) => cache.delete(k)));
}
// Files that are not built (no content hash) but the app reads at start: kept
// with each version, refreshed when online.
const INDEXES = ['tiles/basemap.json', 'ates/index.json', 'avalanche/treeline.json', 'places/places.json', 'hikes/index.json', 'ski/index.json', 'tides/stations.bin', 'rivers/gauges.json'];
// The same, for a big one read only where it is needed: refreshed when online, not fetched with a new version.
const INDEXES_LATER = ['rivers/gauges-us.json', 'hikes-us/index.json'];

self.addEventListener('install', (event) => {
  // Keep the page and every built file (listed by the build), fresh from the
  // server, not the browser's own cache. Any failure fails the install: the
  // old copy stays, and the browser tries again at the next launch.
  event.waitUntil((async () => {
    const list = await (await fetch('asset-manifest.json', { cache: 'no-store' })).json();
    const files = new Set(['./', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', ...INDEXES]);
    for (const [src, e] of Object.entries(list)) {
      // The pages themselves (index.html, the phone test page…), then their files.
      if (src.endsWith('.html') && src !== 'index.html') files.add(src);
      files.add(e.file);
      for (const f of [...(e.css ?? []), ...(e.assets ?? [])]) files.add(f);
    }
    const cache = await caches.open(CACHE);
    // An index the server lacks (a test copy) is not a reason to keep no copy at all.
    await Promise.all([...files].map(async (f) => {
      const res = await fetch(new Request(f, { cache: 'reload' }));
      if (res.ok) await cache.put(f, res);
      else if (!INDEXES.includes(f)) throw new Error(`${f}: ${res.status}`);
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Only older copies of the app go: saved areas' pieces and the answers the
    // app keeps on the phone (bulletins, forecasts) stay.
    for (const key of await caches.keys()) if (key.startsWith('tempest-app-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

// Files the page loaded before this worker was in charge (a first visit), sent
// by the page (app/offline/app-copy.ts): kept, so the app opens without signal next time.
self.addEventListener('message', (event) => {
  // The page has finished loading: this new version may take over from the old one.
  if (event.data?.takeOver) { event.waitUntil(self.skipWaiting()); return; }
  const urls = event.data?.keep;
  if (!Array.isArray(urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const url of urls) {
      if (typeof url !== 'string' || new URL(url).origin !== self.location.origin) continue;
      if (!(await cache.match(url, { ignoreVary: true }))) await cache.add(url).catch(() => undefined);
    }
  })());
});

// How long the app waits for the network before it opens from its own copy: on
// a weak signal an answer can take many seconds, and the copy is here. With a
// good signal the newest page and indexes still come first.
const PATIENCE_MS = 1000;
/** The network's answer; the kept one (when there is one) if it fails or takes longer than that. */
async function soonest(network, kept) {
  const answer = network.catch(() => null);
  const first = await Promise.race([answer, new Promise((r) => setTimeout(() => r(null), PATIENCE_MS))]);
  return first ?? (await kept()) ?? (await answer) ?? Response.error();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET') return;
  // Section previews (preview/<section>/) are separate test copies: never answered from here.
  if (url.origin === self.location.origin && url.pathname.includes('/preview/')) return;

  // Other sites: only the ones a saved area keeps copies from (terrain tiles,
  // map fonts and icons) go through here, a saved copy first so the map works
  // without signal. Every other site (weather, alerts, avalanche, stations,
  // radar) is left to the browser: passing those requests through the worker
  // adds a step that Safari has failed on.
  if (url.origin !== self.location.origin) {
    if (!SAVED_HOSTS.has(url.host)) return;
    event.respondWith((async () => {
      for (const name of [SAVED, SEEN]) {
        const kept = await (await caches.open(name)).match(req.url, { ignoreVary: true });
        if (kept) return kept;
      }
      const res = await fetch(req);
      // A saved area asks with 'force-cache' and keeps its own copy.
      if (res.ok && req.cache !== 'force-cache') event.waitUntil(keepSeen(req.url, res.clone()).catch(() => undefined));
      return res;
    })());
    return;
  }
  // Map files are read by byte range and saved per area by the app.
  if (req.headers.has('range') || url.pathname.endsWith('.pmtiles')) return;

  // Pages: the network first (an update shows at once), this version's own
  // page without signal or on a weak one. A page fetched here is not kept: it can belong to a
  // newer version whose files this copy does not have (the new worker keeps
  // it, with them).
  if (req.mode === 'navigate') {
    event.respondWith(soonest(fetch(req), async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(req.url, { ignoreSearch: true })) ?? (await cache.match(new URL('./', self.registration.scope).href));
    }));
    return;
  }

  // The manifest, the base map index and the other indexes (not hashed,
  // refreshed by hand): newest first, the kept copy without signal or on a weak one.
  if (url.pathname.endsWith('.webmanifest') || [...INDEXES, ...INDEXES_LATER].some((f) => url.pathname.endsWith(`/${f}`))) {
    const newest = fetch(req).then(async (res) => {
      if (res.ok) await (await caches.open(CACHE)).put(req.url, res.clone());
      return res;
    });
    // Late, it is still kept, for the next time.
    event.waitUntil(newest.catch(() => undefined));
    event.respondWith(soonest(newest, async () => (await caches.open(CACHE)).match(req.url, { ignoreSearch: true, ignoreVary: true })));
    return;
  }

  // Built files carry a content hash in their name, so a kept copy is never stale.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // By address alone: servers mark these 'Vary: Origin', which would
    // otherwise stop a module script request matching the kept copy.
    const hit = await cache.match(req.url, { ignoreVary: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') cache.put(req, res.clone());
    return res;
  })());
});
