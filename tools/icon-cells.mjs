// Where each block of 400 cells of DWD's three ICON models lies, for
// render/openmeteo-starter/icon-cells.ts. Since late 2026 Open-Meteo keeps
// these models on DWD's own triangles: one long list of cells, with each one's
// place in a file of 3 to 18 MB. With the outlines of the blocks (11 to 59 kB) the
// app reads the places of the blocks under the view alone.
//
//   node tools/icon-cells.mjs
//
// The cells stand still: run it again only when the reader says the number of cells changed.
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileBackend, OmFileReader } from '@openmeteo/file-reader';

const OUT = new URL('../render/openmeteo-starter/icon-cells/', import.meta.url);
const BLOCK = 400;
for (const model of ['dwd_icon_d2_native', 'dwd_icon_eu_native', 'dwd_icon_global_native']) {
  const url = `https://openmeteo.s3.amazonaws.com/data/${model}/static/coordinates.om`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const dir = await mkdtemp(join(tmpdir(), 'icon-'));
  try {
    const file = join(dir, 'coordinates.om');
    await writeFile(file, new Uint8Array(await res.arrayBuffer()));
    const root = await OmFileReader.create(new FileBackend(file));
    const read = async (name) => {
      const v = await root.getChildByName(name);
      return v.read({ type: v.dataType(), ranges: v.getDimensions().map((n) => ({ start: 0, end: Number(n) })) });
    };
    const lat = await read('lat'), lon = await read('lon');
    // West, south, east and north of each block, in hundredths of a degree, rounded outward.
    const out = new Int16Array(Math.ceil(lat.length / BLOCK) * 4);
    for (let b = 0; b * 4 < out.length; b++) {
      const la = lat.subarray(b * BLOCK, (b + 1) * BLOCK), lo = lon.subarray(b * BLOCK, (b + 1) * BLOCK);
      out.set([Math.floor(Math.min(...lo) * 100), Math.floor(Math.min(...la) * 100), Math.ceil(Math.max(...lo) * 100), Math.ceil(Math.max(...la) * 100)], b * 4);
    }
    await writeFile(new URL(`${model}.bin`, OUT), new Uint8Array(out.buffer));
    console.log(`${model}: ${lat.length} cells, ${out.length / 4} blocks`);
  } finally {
    await rm(dir, { recursive: true });
  }
}
