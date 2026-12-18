// The US avalanche centres' forecasts (avalanche.org), for the avalanche
// layer: zone outlines, each centre's bulletins and past days, and a zone's
// full forecast once its card is looked at. Asked only where the US reaches
// the screen or holds the pin, and politely (Data rule 1):
// - the zones (one answer for the whole US) and each centre's bulletins at
//   most every 30 minutes, and a centre only while one of its zones is on
//   screen or holds the pin, at most 8 centres per pass (nearest first);
// - each centre's band names and heights at most once a day;
// - a zone's full forecast (problems, discussions) only for the pin's zone,
//   at most every 30 minutes.
// Every answer is kept on the phone (app/data/kept-fetch.ts), so without
// signal the last copy shows, with its age.
import type { Bulletin, ForecastRegion } from '../../core/avalanche/danger';
import { regionContains } from '../../core/avalanche/danger';
import {
  centerUrl, listWindow, mapLayerUrl, parseCenter, parseMapLayer, parseProduct, parseProducts, productUrl, productsUrl, source, US_PREFIX,
  type UsZone, type ZoneBands,
} from '../../adapters/avalanche-org/forecasts';
import { areaContains, touches, type Box } from '../../core/sources/area';
import { failureReason, fetchKept, fetchKeptBytes, keptAnswer } from '../data/kept-fetch';

const TTL = 30 * 60_000;
const BANDS_TTL = 24 * 3_600_000;
const CENTRES_PER_PASS = 8;

export const isUsRegion = (id: string) => id.startsWith(US_PREFIX);

export interface UsForecasts {
  regions: ForecastRegion[];
  /** The newest bulletin of each zone (in full where it has been asked). */
  bulletins: Map<string, Bulletin>;
  /** Older bulletins by the date of their own first day ("2026-12-16"), by zone. */
  past: Map<string, Map<string, Bulletin>>;
  /** The oldest fetch time of what is shown. */
  fetchedAt: Date | null;
  /** True when something shown is the copy kept on the phone. */
  kept: boolean;
  /** Why the last ask failed (null when it worked). */
  failure: string | null;
}

/** Thrown while waiting out the minute after a failed ask: nothing new to tell. */
const WAITING = new Error('waiting after a failure');

const overlaps = (a: Box, b: readonly number[]) => a[0] <= b[2]! && a[2] >= b[0]! && a[1] <= b[3]! && a[3] >= b[1]!;

export function setupUs(onData: () => void) {
  let regions: ForecastRegion[] = [];
  let zones = new Map<string, UsZone>();
  let zonesAt = 0;
  let zonesFetched: Date | null = null;
  const bands = new Map<string, ZoneBands>();
  const bandsAt = new Map<string, number>();
  /** Per centre: when asked, its bulletins and past bulletins. */
  const centres = new Map<string, { at: number; fetchedAt: Date; kept: boolean; bulletins: Map<string, Bulletin>; past: Map<string, Map<string, Bulletin>> }>();
  /** Zones whose full forecast has been read, and when. */
  const full = new Map<string, { at: number; bulletin: Bulletin }>();
  let kept = false;
  let failure: string | null = null;
  let loading: Promise<void> | null = null;
  /** Set when an answer (fresh or kept) arrived since the last notice: only then does the layer redraw. */
  let changed = false;
  /** What data() last put together; cleared when anything changes. */
  let cached: UsForecasts | null = null;

  /** True where the US is on screen or holds the pin. */
  const here = (view: Box, pin: { lon: number; lat: number } | null) => touches(source.area, view) || (!!pin && areaContains(source.area, pin.lon, pin.lat));

  /** After a failed ask, the zones are not asked again for a minute (a tap on the top bar asks at once). */
  let zonesFailedAt = 0;
  async function loadZones(online: boolean): Promise<void> {
    if (zones.size && Date.now() - zonesAt < TTL && !kept) return;
    if (Date.now() - zonesFailedAt < 60_000) { if (!zones.size) throw WAITING; return; }
    zonesFailedAt = Date.now();
    const got = online ? await fetchKept(mapLayerUrl(), 'avalanche-us-zones') : await keptAnswer('avalanche-us-zones');
    if (!got) throw new Error('no kept copy');
    const z = parseMapLayer(got.json);
    regions = z.regions;
    zones = z.zones;
    zonesAt = got.kept ? 0 : Date.now();
    zonesFetched = got.fetchedAt;
    kept = got.kept;
    zonesFailedAt = 0;
    changed = true; cached = null;
  }

  async function loadBands(centre: string, online: boolean): Promise<void> {
    if (Date.now() - (bandsAt.get(centre) ?? 0) < BANDS_TTL) return;
    try {
      const got = await fetchKeptBytes(centerUrl(centre), `avalanche-us-centre-${centre}`, BANDS_TTL, online);
      if (!got) return;
      for (const [id, b] of parseCenter(JSON.parse(new TextDecoder().decode(got.bytes)))) bands.set(id, b);
      bandsAt.set(centre, Date.now());
      changed = true; cached = null;
    } catch (err) {
      // Without the centre's band names the plain words show, and heights are not used.
      console.warn('no band names for', centre, err);
    }
  }

  /** When each centre's last ask failed: not asked again for a minute. */
  const centreFailedAt = new Map<string, number>();
  async function loadCentre(centre: string, online: boolean): Promise<void> {
    const had = centres.get(centre);
    if (had && Date.now() - had.at < TTL && !had.kept) return;
    if (Date.now() - (centreFailedAt.get(centre) ?? 0) < 60_000) return;
    centreFailedAt.set(centre, Date.now());
    await loadBands(centre, online);
    const w = listWindow(new Date());
    const name = `avalanche-us-products-${centre}`;
    const got = online ? await fetchKept(productsUrl(centre, w.from, w.to), name) : await keptAnswer(name);
    if (!got) return;
    const { bulletins, past } = parseProducts(got.json, zones, bands);
    const byDate = new Map<string, Map<string, Bulletin>>();
    for (const [id, list] of past) for (const b of list) {
      const d = b.days[0]!.date;
      if (!byDate.has(d)) byDate.set(d, new Map());
      byDate.get(d)!.set(id, b);
    }
    centres.set(centre, { at: got.kept ? 0 : Date.now(), fetchedAt: got.fetchedAt, kept: got.kept, bulletins, past: byDate });
    centreFailedAt.delete(centre);
    changed = true; cached = null;
  }

  const fullFailedAt = new Map<string, number>();
  /** The zone's full forecast (problems, discussions), for the pin's zone. */
  async function loadFull(id: string, online: boolean): Promise<void> {
    const zone = zones.get(id);
    const had = full.get(id);
    if (!zone || (had && Date.now() - had.at < TTL)) return;
    if (Date.now() - (fullFailedAt.get(id) ?? 0) < 60_000) return;
    fullFailedAt.set(id, Date.now());
    const name = `avalanche-us-product-${zone.zoneId}`;
    const got = online ? await fetchKept(productUrl(zone.centerId, zone.zoneId), name) : await keptAnswer(name);
    if (!got) return;
    const b = parseProduct(got.json, zone, bands.get(id));
    // Only the bulletin the list holds as newest (or newer): an older full answer never replaces it.
    const listed = centres.get(zone.centerId)?.bulletins.get(id);
    if (b && (!listed || b.issued >= listed.issued)) full.set(id, { at: got.kept ? 0 : Date.now(), bulletin: b });
    fullFailedAt.delete(id);
    changed = true; cached = null;
  }

  /** Ask what the view and the pin need. */
  function load(view: Box, pin: { lon: number; lat: number } | null, online: boolean): Promise<void> {
    if (!here(view, pin)) return Promise.resolve();
    if (loading) return loading;
    loading = (async () => {
      try {
        await loadZones(online);
        const mid: [number, number] = [(view[0] + view[2]) / 2, (view[1] + view[3]) / 2];
        const near = new Map<string, number>();
        let pinZone: string | null = null;
        for (const r of regions) {
          const z = zones.get(r.id);
          if (!z) continue;
          const holdsPin = !!pin && regionContains(r, pin.lon, pin.lat);
          if (holdsPin) pinZone = r.id;
          if (!holdsPin && !overlaps(view, r.bbox)) continue;
          const d = holdsPin ? -1 : Math.hypot((r.bbox[0] + r.bbox[2]) / 2 - mid[0], (r.bbox[1] + r.bbox[3]) / 2 - mid[1]);
          near.set(z.centerId, Math.min(near.get(z.centerId) ?? Infinity, d));
        }
        const asked = [...near].sort((a, b) => a[1] - b[1]).slice(0, CENTRES_PER_PASS).map(([c]) => c);
        if (failure) { failure = null; cached = null; }
        await Promise.all(asked.map((c) => loadCentre(c, online).catch((err) => { failure = failureReason(err); cached = null; console.warn('no US avalanche bulletins for', c, err); })));
        if (pinZone && centres.get(zones.get(pinZone)!.centerId)?.bulletins.has(pinZone)) {
          await loadFull(pinZone, online).catch((err) => console.warn('no full US forecast for', pinZone, err));
        }
      } catch (err) {
        // Told once: the minute after a failure, and the same failure again, change nothing.
        const why = err === WAITING ? failure : failureReason(err);
        if (why !== failure) { failure = why; changed = true; cached = null; console.warn('no US avalanche zones', err); }
      } finally {
        loading = null;
        if (changed) { changed = false; onData(); }
      }
    })();
    return loading;
  }

  function data(): UsForecasts {
    if (cached) return cached;
    const bulletins = new Map<string, Bulletin>();
    const past = new Map<string, Map<string, Bulletin>>();
    let oldest = zonesFetched;
    let anyKept = kept;
    for (const c of centres.values()) {
      for (const [id, b] of c.bulletins) {
        const f = full.get(id)?.bulletin;
        bulletins.set(id, f && f.issued >= b.issued ? { ...f, travelAdvice: f.travelAdvice.length ? f.travelAdvice : b.travelAdvice } : b);
      }
      for (const [date, m] of c.past) {
        if (!past.has(date)) past.set(date, new Map());
        for (const [id, b] of m) past.get(date)!.set(id, b);
      }
      if (!oldest || c.fetchedAt < oldest) oldest = c.fetchedAt;
      anyKept ||= c.kept;
    }
    cached = { regions, bulletins, past, fetchedAt: oldest, kept: anyKept, failure };
    return cached;
  }

  const retry = () => { zonesAt = 0; zonesFailedAt = 0; centreFailedAt.clear(); fullFailedAt.clear(); for (const c of centres.values()) c.at = 0; full.clear(); cached = null; };
  return { load, data, here, retry, loading: () => !!loading };
}
