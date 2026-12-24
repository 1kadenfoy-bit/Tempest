// One MapLibre source for the base map, read in this order (one read path for
// live and saved, CLAUDE.md):
// 1. a saved area's own file, inside its box;
// 2. Protomaps' hosted map, for the whole globe, BC included (task 5,
//    docs/tasks/globe.md), when the build carries a key (VITE_PROTOMAPS_KEY,
//    from the repository variable ProtomapsAPIKey) and the phone is online;
// 3. our own BC files listed in tiles/basemap.json: each tile request goes to
//    the file that holds it; above the zoom stored everywhere (13), tiles come
//    from a detail file where one exists, or are enlarged from their zoom-13
//    ancestor. They also stand in when the hosted map cannot be reached.
// The browser tests never read the hosted map (their builds carry no key, and
// an automated browser is refused it), so they draw from our own files only.
import type { VectorSourceSpecification } from 'maplibre-gl';
import { PMTiles, findTile, zxyToTileId, type RangeResponse, type Source } from 'pmtiles';
import { ancestorOf, baseMaxZoom, filesForTile, type BasemapFile, type BasemapManifest } from '../../core/basemap/manifest';
import { maplibregl } from './maplibre';
import { overzoomTile } from './overzoom';
import { clearPiece } from './clearing';
import { RangeOrWholeSource } from './range-source';
import { ensureTerrainProtocol } from './terrain-tiles';
import { ensureOsmGlaciersProtocol } from './osm-glaciers';
import { ensureTownProtocols } from './town-tiles';
import { HOSTED_TILES, hostedKey } from './hosted-map';

const PROTOCOL = 'basemap';
/** Labels and lines keep sharpening by enlarging up to this zoom. Also the hosted map's closest zoom. */
const SOURCE_MAXZOOM = 15;

export interface Basemap {
  manifest: BasemapManifest;
  /** Whether the map is read from Protomaps' hosted map (else from our own BC files). */
  hosted: boolean;
  /** A tile as the map draws it (saved, hosted or our own files), for other sources over the same pieces (app/map/osm-glaciers.ts). */
  tile(z: number, x: number, y: number, signal?: AbortSignal): Promise<ArrayBuffer>;
  source: VectorSourceSpecification;
  /** A stored tile (decompressed), from a saved area first, else the hosted files; no enlarging. */
  storedTile(z: number, x: number, y: number): Promise<ArrayBuffer | undefined>;
  /** Read a saved area's base map file before anything else, inside its box. */
  addSaved(id: string, file: File, bbox: [number, number, number, number], minzoom: number, maxzoom: number): void;
  removeSaved(id: string): void;
  /**
   * Bytes the stored tiles for these tile addresses would take, read from the
   * files' indexes (no tiles downloaded). Shared contents counted once.
   */
  storedBytes(tiles: [number, number, number][]): Promise<number>;
}

/** Reads byte ranges from a file on the device without loading it whole. */
class FileSliceSource implements Source {
  constructor(private file: File, private key: string) {}
  getKey() { return this.key; }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: await this.file.slice(offset, offset + length).arrayBuffer() };
  }
}

export async function loadBasemap(baseUrl: string): Promise<Basemap> {
  // The BC terrain zones and glaciers read from their own tile file.
  ensureTerrainProtocol();
  // A section preview (docs/sections/README.md) reads the published app's base
  // map instead of carrying its own copy: VITE_TILES_BASE at build time.
  const tiles = new URL((import.meta.env.VITE_TILES_BASE as string | undefined) ?? 'tiles/', baseUrl).href;
  const manifestUrl = new URL('basemap.json', tiles).href;
  const manifest = (await (await fetch(manifestUrl)).json()) as BasemapManifest;
  const archives = new Map<string, PMTiles>();
  const archive = (file: string) => {
    let a = archives.get(file);
    if (!a) {
      a = new PMTiles(new RangeOrWholeSource(new URL(file, tiles).href));
      archives.set(file, a);
    }
    return a;
  };
  const stored = baseMaxZoom(manifest);
  // Saved areas' files, read first (the one read path for live and saved).
  const saved: BasemapFile[] = [];

  async function stored_tile(z: number, x: number, y: number, signal?: AbortSignal): Promise<ArrayBuffer | undefined> {
    const savedHere = filesForTile({ ...manifest, files: saved }, z, x, y);
    for (const f of [...savedHere, ...filesForTile(manifest, z, x, y)]) {
      try {
        const t = await archive(f.file).getZxy(z, x, y, signal);
        if (t?.data) return t.data;
      } catch {
        // A missing file (a partial local build) reads as no data.
      }
    }
    return undefined;
  }

  const key = hostedKey();
  /** Set when the hosted map refused the key: our own files for the rest of the visit. */
  let hostedRefused = false;

  /** A tile from the hosted map; undefined when it cannot be reached (offline, refused), so our own files stand in. */
  async function hosted_tile(z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer | undefined> {
    if (!key || hostedRefused || (typeof navigator !== 'undefined' && navigator.onLine === false)) return undefined;
    try {
      const res = await fetch(`${HOSTED_TILES}${z}/${x}/${y}.mvt?key=${encodeURIComponent(key)}`, { signal });
      if (res.ok) return await res.arrayBuffer();
      // No tile there: nothing to draw.
      if (res.status === 404 || res.status === 204) return new ArrayBuffer(0);
      if (res.status === 401 || res.status === 403) {
        hostedRefused = true;
        console.warn(`Protomaps' hosted map refused the key (${res.status}): drawing from Tempest's own BC map files`);
      }
    } catch (err) {
      if (signal.aborted) throw err;
    }
    return undefined;
  }

  /** Saved area, then the hosted map, then our own files (enlarged above the zoom they store). */
  async function read_tile(z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer> {
    const savedHere = filesForTile({ ...manifest, files: saved }, z, x, y);
    for (const f of savedHere) {
      const t = await archive(f.file).getZxy(z, x, y, signal).catch(() => undefined);
      if (t?.data) return t.data;
    }
    const online = await hosted_tile(z, x, y, signal);
    if (online) return online;
    const direct = await stored_tile(z, x, y, signal);
    if (direct) return direct;
    if (z <= stored) return new ArrayBuffer(0);
    // Enlarge from the deepest stored ancestor: a detail file's zoom-14 tile, or zoom 13.
    for (let az = z - 1; az >= stored; az--) {
      const a = ancestorOf(z, x, y, az);
      const parent = await stored_tile(a.z, a.x, a.y, signal);
      if (parent) {
        const out = overzoomTile(new Uint8Array(parent), a.scale, a.dx, a.dy);
        return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
      }
    }
    return new ArrayBuffer(0);
  }

  // Two sources can ask for the same piece at once (the map and the glaciers
  // outside BC): one read serves both, and is cancelled only when both cancel.
  // Each gets its own copy, as MapLibre hands the bytes on to its worker.
  const reading = new Map<string, { promise: Promise<ArrayBuffer>; abort: AbortController; users: number }>();
  function shared_tile(z: number, x: number, y: number, signal?: AbortSignal): Promise<ArrayBuffer> {
    const id = `${z}/${x}/${y}`;
    let r = reading.get(id);
    if (!r) {
      const abort = new AbortController();
      const promise = read_tile(z, x, y, abort.signal);
      const entry = { promise, abort, users: 0 };
      reading.set(id, entry);
      // Kept a moment after it arrives, for the other source's request.
      const drop = () => setTimeout(() => { if (reading.get(id) === entry) reading.delete(id); }, 2000);
      promise.then(drop, () => { if (reading.get(id) === entry) reading.delete(id); });
      r = entry;
    }
    const entry = r;
    entry.users++;
    signal?.addEventListener('abort', () => {
      if (--entry.users <= 0) { entry.abort.abort(); if (reading.get(id) === entry) reading.delete(id); }
    }, { once: true });
    return entry.promise.then((b) => b.slice(0));
  }

  maplibregl.addProtocol(PROTOCOL, async (params, abort) => {
    const m = /(\d+)\/(\d+)\/(\d+)$/.exec(params.url);
    if (!m) throw new Error(`bad tile url ${params.url}`);
    const [z, x, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    // Inside ski resorts, while they are shown, trails and small roads are cut out (app/map/clearing.ts).
    return { data: clearPiece(await shared_tile(z, x, y, abort.signal), z, x, y) };
  });

  /** A tile's place in a file, from its index alone. */
  async function locate(file: string, z: number, x: number, y: number): Promise<{ offset: number; length: number } | null> {
    const a = archive(file);
    const header = await a.getHeader();
    const tileId = zxyToTileId(z, x, y);
    let offset = header.rootDirectoryOffset;
    let length = header.rootDirectoryLength;
    for (let depth = 0; depth < 4; depth++) {
      const entries = await a.cache.getDirectory(a.source, offset, length, header);
      const e = findTile(entries, tileId);
      if (!e) return null;
      if (e.runLength > 0) return { offset: header.tileDataOffset + e.offset, length: e.length };
      offset = header.leafDirectoryOffset + e.offset;
      length = e.length;
    }
    return null;
  }

  const basemap: Basemap = {
    hosted: !!key,
    tile: shared_tile,
    storedTile: (z, x, y) => stored_tile(z, x, y),
    async storedBytes(tiles) {
      const seen = new Set<string>();
      let total = 0;
      let i = 0;
      await Promise.all(Array.from({ length: 12 }, async () => {
        while (i < tiles.length) {
          const [z, x, y] = tiles[i++]!;
          for (const f of filesForTile(manifest, z, x, y)) {
            const hit = await locate(f.file, z, x, y).catch(() => null);
            if (!hit) continue;
            const key = `${f.file}@${hit.offset}`;
            if (!seen.has(key)) { seen.add(key); total += hit.length; }
            break;
          }
        }
      }));
      return total;
    },
    addSaved(id, file, bbox, minzoom, maxzoom) {
      const name = `saved:${id}`;
      archives.set(name, new PMTiles(new FileSliceSource(file, name)));
      saved.splice(0, saved.length, ...saved.filter((f) => f.file !== name), { file: name, minzoom, maxzoom, tile: null, bbox, bytes: file.size });
    },
    removeSaved(id) {
      const name = `saved:${id}`;
      archives.delete(name);
      const keep = saved.filter((f) => f.file !== name);
      saved.splice(0, saved.length, ...keep);
    },
    manifest,
    source: {
      type: 'vector',
      tiles: [`${PROTOCOL}://{z}/{x}/{y}`],
      minzoom: 0,
      maxzoom: SOURCE_MAXZOOM,
      // The hosted map covers the whole globe; our own files only BC's box.
      ...(key ? {} : { bounds: manifest.bbox }),
      attribution: manifest.attribution,
    },
  };
  // Glaciers outside BC read the same pieces.
  ensureOsmGlaciersProtocol(basemap);
  ensureTownProtocols(basemap);
  return basemap;
}
