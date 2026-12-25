// The weather stations' files as the snow needs them: the ground drawn white
// (app/map/snow.ts) and the Snow layer's starting depth (app/snow). Read once
// per piece of country, and again after half an hour.
import { cellKeys, fetchCell, fetchIndex, type RelayStation } from '../../adapters/station-relay/relay';

/** Station files are read again after this. */
const STATIONS_MS = 30 * 60_000;

let index: { at: number; cells: Promise<ReadonlySet<string>> } | null = null;
const cells = new Map<string, { at: number; rows: Promise<RelayStation[]> }>();

/** The stations in a box with their last days of readings; none when they cannot be read. */
export async function stationRows(box: readonly [number, number, number, number]): Promise<RelayStation[]> {
  const now = Date.now();
  if (!index || now - index.at > STATIONS_MS) index = { at: now, cells: fetchIndex().then((i) => i.cells) };
  const there = await index.cells.catch(() => { index = null; return new Set<string>(); });
  const lists = await Promise.all(cellKeys([...box]).filter((k) => there.has(k)).map((k) => {
    let had = cells.get(k);
    if (!had || now - had.at > STATIONS_MS) cells.set(k, had = { at: now, rows: fetchCell(k) });
    return had.rows.catch(() => { cells.delete(k); return []; });
  }));
  return lists.flat().filter(({ station: s }) => s.lon >= box[0] && s.lon <= box[2] && s.lat >= box[1] && s.lat <= box[3]);
}
