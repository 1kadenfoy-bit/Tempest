/* global window, document, performance, navigator, setInterval, clearInterval, setTimeout, fetch, addEventListener, devicePixelRatio */
// Put into the app's page by tools/mac-speed/run.mjs only: starts the app's own
// speed test (?perf), then times single 3D pictures without the screen's limit
// of 60 a second, and sends both back.
(() => {
  const send = (name, data) => fetch('/__result', { method: 'POST', body: JSON.stringify({ name, data }) });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const errors = [];
  addEventListener('error', (e) => errors.push(e.message));
  const quiet = async (map, max) => { const t = performance.now(); await sleep(1500); while ((!map.loaded() || document.body.dataset.idle !== 'true') && performance.now() - t < max) await sleep(250); await sleep(1500); };
  // The time from asking for a picture until the graphics chip has finished it: reading one dot back waits for it.
  function pictures(map, n = 40) {
    const g = map.painter.context.gl, dot = new Uint8Array(4), all = [], code = [];
    for (let i = 0; i < n; i++) {
      const a = performance.now(); map.redraw(); const b = performance.now();
      g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, dot); all.push(performance.now() - a); code.push(b - a);
    }
    const mid = (x) => Math.round(x.slice(5).sort((p, q) => p - q)[Math.floor((n - 5) / 2)] * 10) / 10;
    return { ms: mid(all), codeMs: mid(code) };
  }
  const VIEWS = [
    ['Whistler, opening zoom', { center: [-122.93, 50.07], zoom: 11.5, bearing: 0 }],
    ['Whistler, close', { center: [-122.93, 50.07], zoom: 13.5, bearing: 30 }],
    ['Whistler, whole range', { center: [-122.85, 50.0], zoom: 9, bearing: 0 }],
    ['Vancouver, buildings', { center: [-123.115, 49.285], zoom: 14, bearing: 20 }],
  ];
  (async () => {
    const start = setInterval(() => document.querySelector('.perf-start')?.click(), 1000);
    const t0 = performance.now();
    let steps = 0;
    while (!window.tempestPerf?.tour?.done && performance.now() - t0 < 12 * 60_000) {
      await sleep(1000);
      const n = window.tempestPerf?.tour?.steps?.length ?? 0;
      if (n !== steps) { steps = n; void send('progress', { steps, last: window.tempestPerf.tour.steps.at(-1).name }); }
    }
    clearInterval(start);
    const tour = window.tempestPerf?.tour ?? null, map = window.tempestMap, views = [];
    for (const [name, camera] of VIEWS) {
      map.jumpTo(camera); await quiet(map, 25_000);
      const c = map.getCanvas(), s = map.getStyle();
      views.push({ name, pitch: Math.round(map.getPitch()), terrain: Boolean(map.getTerrain?.()), size: `${c.width}x${c.height}`, layers: s.layers.length, ...pictures(map) });
    }
    await send('done', { ua: navigator.userAgent, dpr: devicePixelRatio, marks: window.tempestPerf?.marks, tour, views, errors: errors.slice(0, 10) });
  })().catch((e) => send('done', { fail: String(e), errors }));
})();
