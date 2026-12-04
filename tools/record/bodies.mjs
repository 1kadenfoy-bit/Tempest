// Where a recorded set (recorded/<set>/) keeps its answers' bytes: in parts of
// under 100 MiB, because GitHub refuses a bigger file. bodies.bin, then
// bodies-2.bin, bodies-3.bin..., listed in order with their sizes in
// index.json's `parts`. An answer's offset counts across the parts as if they
// were one file, and no answer is split between two. A set without `parts`
// has bodies.bin alone. Read the same way by the tests (e2e/recorded.ts) and
// the dev server (public/recorded-sw.js).
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The largest part: 1 MB under GitHub's 100 MiB. */
export const PART_MAX = 100 * 1024 * 1024 - 1e6;

/** The set's parts, in order, with their sizes. */
export function partsOf(dir, index) {
  return (index.parts ?? [{ file: 'bodies.bin' }]).map((p) => ({ file: p.file, bytes: existsSync(join(dir, p.file)) ? readFileSync(join(dir, p.file)).length : 0 }));
}

/** Every answer's bytes, the parts joined. */
export function readBodies(dir, index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))) {
  return Buffer.concat(partsOf(dir, index).map((p) => (p.bytes ? readFileSync(join(dir, p.file)) : Buffer.alloc(0))));
}

/** Adds answers' bytes after the last part, starting a new part when it would pass PART_MAX; sets index.parts. */
export function appendBodies(dir, index, bodies) {
  const parts = partsOf(dir, index);
  for (const b of bodies) {
    let last = parts[parts.length - 1];
    if (last.bytes && last.bytes + b.length > PART_MAX) {
      last = { file: `bodies-${parts.length + 1}.bin`, bytes: 0 };
      writeFileSync(join(dir, last.file), '');
      parts.push(last);
    }
    appendFileSync(join(dir, last.file), b);
    last.bytes += b.length;
  }
  index.parts = parts;
}
