// Adds each month's average flow, over every year on record, to the gauges
// that come with the app (public/rivers/gauges.json): `avg` and `since`.
//
//   node tools/rivers/averages.mjs [--refresh]
//
// tools/rivers/build.mjs runs it after writing that file. Only gauges without
// averages are asked for, or all of them with --refresh (about five minutes). Source: Water Survey of Canada, monthly means of whole months
// (api.weather.gc.ca, hydrometric-monthly-mean), Open Government Licence –
// Canada, read December 31, 2026.
import { readFileSync, writeFileSync } from 'node:fs';
import { averages } from './lib.mjs';

const FILE = 'public/rivers/gauges.json';
const file = JSON.parse(readFileSync(FILE, 'utf8'));
async function monthly(id) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`https://api.weather.gc.ca/collections/hydrometric-monthly-mean/items?f=json&STATION_NUMBER=${id}&limit=3000&properties=DATE,MONTHLY_MEAN_DISCHARGE&skipGeometry=true`, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()).features.map(({ properties: p }) => [p.DATE, p.MONTHLY_MEAN_DISCHARGE]);
    } catch (e) {
      if (attempt >= 4) throw new Error(`${id}: ${e.message}`, { cause: e });
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}
// Only gauges with a record of flow: the others have no year to show.
const queue = file.gauges.filter((g) => g.mon && (!g.avg || process.argv.includes('--refresh')));
let n = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let g; (g = queue.shift()); ) {
    const got = averages(await monthly(g.id));
    delete g.avg; delete g.since;
    if (got) { Object.assign(g, got); n++; }
  }
}));
writeFileSync(FILE, JSON.stringify(file).replaceAll('},{"id"', '},\n{"id"'));
console.error(`${n} gauges with monthly averages`);
