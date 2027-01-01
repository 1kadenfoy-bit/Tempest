// Where a map file's variables are. The library finds a variable by opening
// the file's entries one after another from the first (169 in an HRDPS file),
// and with several variables asked for at once each went through all of them.
// A model's files list their variables in the same order, so after a model's
// first file the entries up to the last one wanted are asked for together and
// that one is opened first, which notes the place of every other. The
// variables' own reads then all start at the same moment, so that pieces
// beside each other come in one download (kept-blocks.ts).
import type { OmFileReader } from '@openmeteo/file-reader';

/** What the library keeps to itself: the entries it has opened, by name (null: not in the file), in the file's order. */
export interface Inside {
  metadataCache: Map<string, { offset: number; size: number } | null>;
  backend: { getBytes(offset: number, size: number): Promise<Uint8Array> };
  _getChildMetadata(index: number): { offset: number; size: number } | null;
}

/** Each model's variables in the order of its files, as far as they have been opened. */
const order = new Map<string, string[]>();

/** The place of the last of these variables, or -1 while one of them is not known. */
export function lastOf(names: readonly string[], wanted: readonly string[]): number {
  let last = -1;
  for (const v of wanted) {
    const at = names.indexOf(v);
    if (at < 0) return -1;
    last = Math.max(last, at);
  }
  return last;
}

/** Call before reading `variables` from a model's file: only ever a head start, so what fails here is left to the read itself. */
export async function readIndex(model: string, root: OmFileReader, variables: readonly string[]): Promise<void> {
  if (!variables.length) return;
  const inside = root as unknown as Inside, known = order.get(model) ?? [];
  if (variables.every((v) => inside.metadataCache.has(v))) return;
  const last = lastOf(known, variables);
  try {
    if (last >= 0) {
      const entries = Array.from({ length: Math.min(last + 1, root.numberOfChildren()) }, (_, i) => inside._getChildMetadata(i));
      await Promise.all(entries.map((e) => e && inside.backend.getBytes(e.offset, e.size)));
      (await root.getChildByName(known[last]!))?.dispose();
      return;
    }
    // The model's first file, or a variable not met yet: one after another, this once.
    for (const v of variables) if (!inside.metadataCache.has(v)) (await root.getChildByName(v))?.dispose();
    const names = [...inside.metadataCache].filter(([, e]) => e).map(([name]) => name);
    if (names.length > known.length) order.set(model, names);
  } catch { /* the read says what is wrong */ }
}
