// The station networks beside ECCC's and Avalanche Canada's (Kaden, Dec 21,
// 2026: "make the weather station data source bigger", "implement them all"),
// each behind the same few questions the overlay asks. Order is priority: when
// two networks' markers would touch, the earlier one's shows.
//
// Kept politely: the station helper's index and cells ten minutes (it runs
// twice an hour), the US lists for the session, each network's newest readings
// ten minutes, and US stations at most MAX_NWS a view, one request each.
// Canada's tide gauges answer all at once; the US ones one at a time.
import { inBox, isStale, newest, readingFor, type Box, type Station, type StationLatest, type StationObservation, type StationReading } from '../../core/stations/stations';
import { WORLD, type Area } from '../../core/sources/area';
import * as relay from '../../adapters/station-relay/relay';
import * as nws from '../../adapters/nws-stations/nws';
import * as snotel from '../../adapters/usda-snotel/snotel';
import * as chs from '../../adapters/chs-gauges/gauges';
import * as noaa from '../../adapters/noaa-gauges/gauges';
import * as madis from '../../adapters/noaa-madis/madis';
import * as tawes from '../../adapters/geosphere-tawes/tawes';

/** How the helper names US airports in its newest readings. */
const AIRPORT = 'Airport';
const TTL = 10 * 60_000;
const DAY = 86_400_000;
const LATEST_H = 24;
/** The National Weather Service answers one station at a time: at most this many asked per view. */
const MAX_NWS = 20;
/** So do the US tide gauges. */
const MAX_ONE_BY_ONE = 20;
/** SNOTEL and Austria's stations answer together, but no more than can stand on the screen. */
const MAX_TOGETHER = 40;

/** What the land's networks never send. */
const AT_SEA: readonly StationReading[] = ['waves', 'waterLevel'];

/** Picks the stations that would have room on screen, beside those `taken` already, highest first. */
export type Choose = (list: readonly Station[], max: number, taken?: readonly Station[]) => Station[];

export interface StationNetwork {
  area: Area;
  /** Who to name when it cannot be reached. */
  publisher: string;
  /** Readings none of its stations send: it is not asked for them. */
  without?: readonly StationReading[];
  /** Airports: their published places are rounded. */
  airports?: boolean;
  holds(s: Station): boolean;
  /** `reading` is what the layer shows: stations known to be without it take no room. */
  latest(box: Box, now: Date, choose: Choose, reading: StationReading): Promise<StationLatest[]>;
  series(s: Station, from: Date, now: Date): Promise<StationObservation[]>;
}

/** Answers kept for a while by key; a failed one is asked again next time. */
function kept<T>(ttl: number) {
  const held = new Map<string, { at: number; value: Promise<T> }>();
  return (key: string, now: number, ask: () => Promise<T>): Promise<T> => {
    const had = held.get(key);
    if (had && now - had.at < ttl) return had.value;
    const value = ask();
    held.set(key, { at: now, value });
    value.catch(() => { if (held.get(key)?.value === value) held.delete(key); });
    return value;
  };
}

/** The newest reading, when it is from the past day: a station silent for longer is left off the map. */
const recent = (o: StationObservation | null, now: Date) => (o && now.getTime() - o.time.getTime() < LATEST_H * 3_600_000 ? o : null);

export function stationNetworks(fetchFn: typeof fetch): StationNetwork[] {
  const index = kept<relay.RelayIndex>(TTL);
  const cells = kept<relay.RelayStation[]>(TTL);
  const newestCells = kept<relay.LatestRow[]>(TTL);
  const usLists = kept<relay.UsLists>(DAY);
  const getIndex = (now: Date) => index('', now.getTime(), () => relay.fetchIndex(fetchFn));

  /** Several cells at once: the ones that answered, or a failure when none did. */
  async function together<T>(asks: Promise<T>[]): Promise<T[]> {
    const all = await Promise.allSettled(asks);
    const ok = all.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    if (asks.length && !ok.length) throw new Error('Station helper: no answer');
    return ok;
  }
  async function relayed(box: Box, now: Date): Promise<relay.RelayStation[]> {
    const { cells: there } = await getIndex(now);
    return (await together(relay.cellKeys(box).filter((k) => there.has(k)).map((k) => cells(k, now.getTime(), () => relay.fetchCell(k, fetchFn))))).flat();
  }
  /** North America's stations with only their newest reading: US airports, industry networks, home stations. */
  async function newestIn(box: Box, now: Date): Promise<relay.LatestRow[]> {
    const { latest } = await getIndex(now);
    return (await together(relay.cellKeys(box).filter((k) => latest.has(k)).map((k) => newestCells(k, now.getTime(), () => relay.fetchLatest(k, fetchFn))))).flat()
      .filter((r) => inBox(r, box));
  }
  async function usIn(box: Box, now: Date): Promise<relay.UsLists> {
    const { us } = await getIndex(now);
    const lists = await together(relay.cellKeys(box).filter((k) => us.has(k)).map((k) => usLists(k, now.getTime(), () => relay.fetchUs(k, fetchFn))));
    return { nws: lists.flatMap((l) => l.nws), snotel: lists.flatMap((l) => l.snotel) };
  }

  const copied = (sources: typeof relay.sources, airports: boolean, without: readonly StationReading[]): StationNetwork => {
    const ids = new Set(sources.map((s) => s.id));
    return {
      // The index says which cells hold stations, so a network's own outline is not needed to ask politely.
      area: WORLD, publisher: 'the station helper', airports, without,
      holds: (s) => ids.has(s.sourceId),
      // Some sites are listed by two networks at once (BC's snow stations and BC Hydro): the one with more readings comes first.
      latest: async (box, now) => (await relayed(box, now)).filter((s) => ids.has(s.station.sourceId) && inBox(s.station, box))
        .sort((a, b) => b.observations.length - a.observations.length)
        .map((s) => ({ station: s.station, latest: recent(s.latest, now), observations: s.observations })),
      series: async (s, from, now) => (await relayed([s.lon, s.lat, s.lon + 1e-6, s.lat + 1e-6], now))
        .find((r) => r.station.id === s.id)?.observations.filter((o) => o.time >= from) ?? [],
    };
  };

  const nwsLatest = kept<StationObservation | null>(TTL);
  const usWeather: StationNetwork = {
    area: nws.source.area, publisher: nws.source.publisher, without: ['snow', ...AT_SEA],
    holds: (s) => s.sourceId === nws.source.id,
    // What the helper copied within two hours needs no asking; the rest of the list, and what it has only old readings of, is asked one by one where there is room.
    async latest(box, now, choose, reading) {
      const copies = await newestIn(box, now).catch(() => []);
      const airports = copies.filter((r) => r.network === AIRPORT)
        .map((r) => ({ station: nws.station([r.id, r.name, r.lat, r.lon, r.elevation, AIRPORT]), latest: recent(r.reading, now) }));
      const official = copies.filter((r) => r.network !== madis.HOME_NETWORK && !isStale(r.reading, now));
      const ids = new Set(official.map((r) => r.id));
      const list = choose((await usIn(box, now)).nws.filter((r) => !ids.has(r[0])).map(nws.station), MAX_NWS, official.map((r) => madis.station(r, r.name)).filter((s) => readingFor(s, reading)).map((s) => s.station));
      const asked = await Promise.all(list.map(async (station) => ({
        station, latest: recent(await nwsLatest(station.id, now.getTime(), () => nws.fetchLatest(station.id, fetchFn)).catch(() => null), now),
      })));
      const answered = new Set(asked.filter((s) => s.latest).map((s) => s.station.id));
      return [...asked, ...airports.filter((a) => !answered.has(a.station.id))];
    },
    series: (s, from) => nws.fetchSeries(s.id, from, fetchFn),
  };

  /** NOAA's MADIS: industry stations, or people's home stations, whose values must pass every check. */
  const gathered = (source: (typeof madis.sources)[number]): StationNetwork => ({
    area: source.area, publisher: source.publisher, without: ['snow', ...AT_SEA],
    holds: (s) => s.sourceId === source.id,
    latest: async (box, now) => (await newestIn(box, now)).filter((r) => r.network !== AIRPORT).map((r) => madis.station(r, r.name))
      .filter((s) => s.station.sourceId === source.id).map((s) => ({ ...s, latest: recent(s.latest, now) })),
    series: (s, from) => nws.fetchSeries(s.id, from, fetchFn, source === madis.home),
  });

  const snotelAsked = kept<Map<string, StationObservation[]>>(TTL);
  const snotelStations = new Map<string, snotel.SnotelStation>();
  const usSnow: StationNetwork = {
    area: snotel.source.area, publisher: snotel.source.publisher, without: ['precip', ...AT_SEA],
    holds: (s) => s.sourceId === snotel.source.id,
    async latest(box, now, choose) {
      const all = (await usIn(box, now)).snotel.map(snotel.station);
      for (const s of all) snotelStations.set(s.station.id, s);
      const list = choose(all.map((s) => s.station), MAX_TOGETHER);
      if (!list.length) return [];
      const from = new Date(now.getTime() - LATEST_H * 3_600_000);
      const got = await snotelAsked(list.map((s) => s.id).sort().join(), now.getTime(), () => snotel.fetchData(list.map((s) => snotelStations.get(s.id)!), from, now, fetchFn));
      return list.map((station) => ({ station, latest: recent(newest(got.get(station.id) ?? []), now), observations: got.get(station.id) }));
    },
    series: async (s, from, now) => (await snotel.fetchData([snotelStations.get(s.id)!], from, now, fetchFn)).get(s.id)?.filter((o) => o.time >= from) ?? [],
  };

  const tawesList = kept<Station[]>(DAY);
  const tawesAsked = kept<Map<string, StationObservation[]>>(TTL);
  const austria: StationNetwork = {
    area: tawes.source.area, publisher: tawes.source.publisher, without: AT_SEA,
    holds: (s) => s.sourceId === tawes.source.id,
    async latest(box, now, choose) {
      const list = choose(await tawesList('', now.getTime(), () => tawes.fetchStations(fetchFn)), MAX_TOGETHER);
      if (!list.length) return [];
      const got = await tawesAsked(list.map((s) => s.id).sort().join(), now.getTime(), () => tawes.fetchLatest(list.map((s) => s.id), fetchFn));
      return list.map((station) => ({ station, latest: recent(newest(got.get(station.id) ?? []), now), observations: got.get(station.id) }));
    },
    series: (s, from, now) => tawes.fetchSeries(s.id, from, now, fetchFn),
  };

  /** Tide gauges measure the water's height and nothing else. */
  const LEVEL_ONLY: readonly StationReading[] = ['air', 'wind', 'precip', 'snow', 'waves'];
  const canadianList = kept<Station[]>(DAY), canadianLatest = kept<StationLatest[]>(TTL);
  const canadianGauges: StationNetwork = {
    area: chs.source.area, publisher: chs.source.publisher, without: LEVEL_ONLY,
    holds: (s) => s.sourceId === chs.source.id,
    async latest(box, now) {
      const list = await canadianList('', now.getTime(), () => chs.fetchStations(fetchFn));
      return (await canadianLatest('', now.getTime(), () => chs.fetchLatest(list, fetchFn))).filter((s) => inBox(s.station, box));
    },
    series: (s, from, now) => chs.fetchSeries(s.id, from, now, fetchFn),
  };
  const usGaugeList = kept<Station[]>(DAY), usGaugeLatest = kept<StationObservation | null>(TTL);
  const usGauges: StationNetwork = {
    area: noaa.source.area, publisher: noaa.source.publisher, without: LEVEL_ONLY,
    holds: (s) => s.sourceId === noaa.source.id,
    async latest(box, now, choose) {
      const list = choose((await usGaugeList('', now.getTime(), () => noaa.fetchStations(fetchFn))).filter((s) => inBox(s, box)), MAX_ONE_BY_ONE);
      return Promise.all(list.map(async (station) => ({ station, latest: recent(await usGaugeLatest(station.id, now.getTime(), () => noaa.fetchLatest(station.id, fetchFn)).catch(() => null), now) })));
    },
    series: (s, from, now) => noaa.fetchSeries(s.id, from, now, fetchFn),
  };

  return [
    copied(relay.sources.filter((s) => relay.SEA_IDS.has(s.id)), false, ['precip', 'snow', 'waterLevel']), canadianGauges, usGauges,
    // Piers and harbours among them measure waves.
    copied(relay.sources.filter((s) => s.id !== 'airports' && !relay.SEA_IDS.has(s.id) && !relay.HOME_IDS.has(s.id)), false, ['waterLevel']), usSnow, usWeather, gathered(madis.source), austria,
    copied(relay.sources.filter((s) => s.id === 'airports'), true, AT_SEA),
    gathered(madis.home), copied(relay.sources.filter((s) => relay.HOME_IDS.has(s.id)), false, AT_SEA),
  ];
}
