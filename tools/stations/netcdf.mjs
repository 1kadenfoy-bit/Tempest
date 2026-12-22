// Reads a classic netCDF file (versions 1 and 2), the format of NOAA's hourly
// MADIS files: one long table, a row per report. Only what the station helper
// needs: a named column's text or numbers, row by row. The format is described
// at https://docs.unidata.ucar.edu/netcdf-c/current/file_format_specifications.html

/** Bytes per value of each type: 1 byte, 2 char, 3 short, 4 int, 5 float, 6 double. */
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 4, 6: 8 };

/** The table in `buf`: its number of rows, and its columns by name. */
export function openNetcdf(buf) {
  if (buf.toString('latin1', 0, 3) !== 'CDF' || (buf[3] !== 1 && buf[3] !== 2)) throw new Error('not a classic netCDF file');
  const wide = buf[3] === 2;
  let p = 4;
  const int = () => { const v = buf.readInt32BE(p); p += 4; return v; };
  const skip = (n) => { p += Math.ceil(n / 4) * 4; };
  const text = () => { const n = int(), s = buf.toString('utf8', p, p + n); skip(n); return s; };
  /** A list is a tag and a count; an absent one is two zeros. */
  const list = (read) => { int(); return Array.from({ length: int() }, read); };
  const attributes = () => list(() => { text(); const type = int(); skip(int() * SIZE[type]); });

  const rows = int();
  const dims = list(() => { text(); return int(); });
  attributes();
  const columns = new Map();
  let rowBytes = 0;
  list(() => {
    const name = text();
    const shape = Array.from({ length: int() }, () => dims[int()]);
    attributes();
    const type = int(), bytes = int();
    const begin = wide ? Number(buf.readBigInt64BE(p)) : buf.readUInt32BE(p);
    p += wide ? 8 : 4;
    // The table's own dimension has no length (0) and comes first.
    if (shape[0] === 0) { rowBytes += bytes; columns.set(name, { type, begin, width: shape.slice(1).reduce((a, b) => a * b, 1) }); }
  });

  const column = (name, types) => {
    const c = columns.get(name);
    if (!c || !types.includes(c.type)) throw new Error(`netCDF: no column ${name}`);
    return c;
  };
  return {
    rows: rows >= 0 ? rows : Math.floor((buf.length - Math.min(...[...columns.values()].map((c) => c.begin))) / rowBytes),
    /** row → the column's text, without its padding. */
    text(name) {
      const c = column(name, [2]);
      return (i) => { const at = c.begin + i * rowBytes; return buf.toString('latin1', at, at + c.width).split('\0')[0].trim(); };
    },
    /** row → the column's number. */
    number(name) {
      const c = column(name, [5, 6]);
      return (i) => { const at = c.begin + i * rowBytes; return c.type === 5 ? buf.readFloatBE(at) : buf.readDoubleBE(at); };
    },
  };
}
