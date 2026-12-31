// The station helper's air part (.github/workflows/stations.yml): writes, on
// the branch "station-data",
//
//   aqi/us.json  the US Air Quality Index of each of AirNow's reporting areas,
//                measured now and forecast: { made, areas: [...] } as
//                tools/air/lib.mjs gives them
//
//   node tools/air/relay.mjs <folder>
//
// AirNow's own file is 1.7 MB and carries the whole forecast discussions: too
// much for a phone to ask for. A failure keeps the last run's file, whose
// readings then show their age.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAreas } from './lib.mjs';

const OUT = process.argv[2];
if (!OUT) { console.error('usage: node tools/air/relay.mjs <folder>'); process.exit(2); }
const res = await fetch('https://s3-us-west-1.amazonaws.com//files.airnowtech.org/airnow/today/reportingarea.dat', { headers: { 'user-agent': 'tempest-station-relay' }, signal: AbortSignal.timeout(60_000) });
if (!res.ok) throw new Error(`AirNow: HTTP ${res.status}`);
const areas = parseAreas(new TextDecoder('latin1').decode(await res.arrayBuffer()));
// A file cut short, or changed, is not published.
if (areas.length < 300) throw new Error(`AirNow: only ${areas.length} areas`);
mkdirSync(join(OUT, 'aqi'), { recursive: true });
writeFileSync(join(OUT, 'aqi', 'us.json'), JSON.stringify({ made: Date.now(), areas }));
console.log(`${areas.length} areas, ${areas.filter((a) => a.now).length} measured now`);
