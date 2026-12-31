// The station helper's snow part (.github/workflows/stations.yml): writes, on
// the branch "station-data",
//
//   snow/us/index.json        { time, tiles }: the hour the depths stand for
//   snow/us/<west>_<south>.gz how deep the snow lies over 5° of the US (lib.mjs, TILE)
//
//   node tools/snow/relay.mjs <folder>
//
// From SNODAS, the US National Weather Service's analysis: one file a day of
// 10 to 20 MB, out about 14:00 UTC for 06:00, at the National Snow and Ice Data
// Center. Asked for only until the day's file is here; a failure keeps the
// last one, whose hour then shows its age.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { hourOf, tilesOf, untar } from './lib.mjs';

const OUT = process.argv[2];
if (!OUT) { console.error('usage: node tools/snow/relay.mjs <folder>'); process.exit(2); }
const DIR = join(OUT, 'snow', 'us'), DAY = 864e5, MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let had = 0;
try { had = JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8')).time; } catch { /* none yet */ }

/** The archive of a day, a piece at a time: its server drops long answers. Null where there is none yet. */
async function archive(day) {
  const iso = new Date(day).toISOString(), url = `https://noaadata.apps.nsidc.org/NOAA/G02158/masked/${iso.slice(0, 4)}/${iso.slice(5, 7)}_${MONTHS[Number(iso.slice(5, 7)) - 1]}/SNODAS_${iso.slice(0, 10).replaceAll('-', '')}.tar`;
  const parts = [], PIECE = 3e6;
  for (let from = 0, size = Infinity; from < size; from += PIECE) {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url, { headers: { range: `bytes=${from}-${from + PIECE - 1}`, 'user-agent': 'tempest-station-relay' }, signal: AbortSignal.timeout(60_000) });
        if (res.status === 404) return null;
        if (res.status !== 206) throw new Error(`HTTP ${res.status}`);
        size = Number(res.headers.get('content-range')?.split('/')[1]);
        if (!(size > 0 && size < 1e8)) throw new Error('no size');
        parts.push(Buffer.from(await res.arrayBuffer()));
        break;
      } catch (e) {
        if (attempt >= 5) throw new Error(`the snow analysis: ${e.message}`, { cause: e });
        await new Promise((r) => setTimeout(r, attempt * 1500));
      }
    }
  }
  return Buffer.concat(parts);
}

const today = Math.floor(Date.now() / DAY) * DAY;
for (const day of [today, today - DAY]) {
  if (had >= day) { console.log(`the snow of ${new Date(had).toISOString()} is the newest`); break; }
  const tar = await archive(day);
  if (!tar) continue;
  const files = untar(tar), named = (end) => { const f = [...files].find(([name]) => /ssmv11036t/.test(name) && name.endsWith(end)); if (!f) throw new Error('no snow depth in the archive'); return gunzipSync(f[1]); };
  const time = hourOf(named('.txt.gz').toString('latin1')), tiles = tilesOf(named('.dat.gz'));
  if (tiles.size < 40) throw new Error(`only ${tiles.size} tiles of snow`);
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  let bytes = 0;
  for (const [key, data] of tiles) { const z = gzipSync(data, { level: 9 }); bytes += z.length; writeFileSync(join(DIR, `${key}.gz`), z); }
  writeFileSync(join(DIR, 'index.json'), JSON.stringify({ time, tiles: [...tiles.keys()] }));
  console.log(`the snow of ${new Date(time).toISOString()}: ${tiles.size} tiles, ${Math.round(bytes / 1e3)} kB`);
  break;
}
