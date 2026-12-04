// Where a place's clock is: the IANA time zone for a position, from a small
// table that ships inside the app (@photostructure/tz-lookup, about 70 KB), so
// it answers with no network, for saved areas too. The zone borders are the
// timezone-boundary-builder ones the package was built from, simplified: near a
// border, or where two zones keep the same clock, it can name the neighbour.
// docs/03-architecture.md, "The clock follows the place".
import tzLookup from '@photostructure/tz-lookup';

/** The IANA zone ("America/Vancouver", "Europe/Zurich") at a position, or null when the position is not on Earth. */
export function zoneAt(lat: number, lon: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90) return null;
  // The table wants −180 to 180; a map that wrapped past the 180° line can hand over more.
  const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
  try {
    return tzLookup(lat, wrapped);
  } catch {
    return null;
  }
}
