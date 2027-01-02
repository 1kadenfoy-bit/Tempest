// The pieces of Open-Meteo's map files the app has read, kept on the phone
// (Dec 22, 2026). The library's block cache lives in memory and goes when the
// app closes, so each opening downloaded the same hours of the same run again:
// on a weak signal most of the wait. A run's files do not change once written,
// so a kept piece is as good as a fresh one; the file's own tag (ETag) is
// checked with every new piece, and a file that did change is read afresh.
//
// Kept in IndexedDB: one record per file (its size and tag, which saves asking
// for them again) and one per piece. Storage never holds up or fails a read:
// without it, or when it is slow, the piece comes from the network as before.
import { OmHttpBackend, OmHttpBackendPool, type BlockCache, type OmFileReader } from '@openmeteo/file-reader';

/** What is kept at most, and for how long after it was last used (a run is replaced within 12 hours). */
export const MAX_BYTES = 200 * 1024 * 1024;
export const MAX_AGE = 36 * 3_600_000;
const DB = 'tempest-weather-pieces';
const FILES = 'files';
const PIECES = 'pieces';
/** Longer than this and storage counts as not there (Safari can leave a first open unanswered). */
const OPEN_WAIT = 2000;
const READ_WAIT = 2000;
/** This many reads in a row without an answer, and storage is left alone until the app is opened again. */
const GIVE_UP = 3;
const STEP = 50;

export interface KeptFile { url: string; tag: string; size: number; eTag: string | null; lastModified: string | null; bytes: number; used: number }
interface Piece { file: string; offset: number; size: number; data: Uint8Array }

/** The files to drop: those not used lately, then the least recently used until the rest fits. */
export function filesToDrop(files: readonly KeptFile[], now: number, maxBytes = MAX_BYTES, maxAge = MAX_AGE): KeptFile[] {
  const drop: KeptFile[] = [];
  let total = 0;
  for (const f of [...files].sort((a, b) => b.used - a.used)) {
    if (now - f.used > maxAge || total + f.bytes > maxBytes) drop.push(f);
    else total += f.bytes;
  }
  return drop;
}

/**
 * The answer, or undefined when it fails or takes longer than `ms`. Counted in
 * short steps: while the page is busy drawing (over a second at start on a slow
 * phone) both the answer and the timer stand still, and one long timer would
 * then run out before an answer that was already there.
 */
const within = <T>(p: Promise<T>, ms: number): Promise<T | undefined> => new Promise((res) => {
  let left = ms / STEP;
  const timer = setInterval(() => { if (--left <= 0) end(undefined); }, STEP);
  const end = (v: T | undefined) => { clearInterval(timer); res(v); };
  p.then(end, () => end(undefined));
});
const answer = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const pieceKey = (f: { url: string; tag: string }) => `${f.url}|${f.tag}`;
const piecesOf = (file: string) => IDBKeyRange.bound([file], [file, []]);

function openDb(): Promise<IDBDatabase | undefined> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(undefined);
  return within(new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore(FILES, { keyPath: 'url' });
      r.result.createObjectStore(PIECES, { keyPath: ['file', 'offset', 'size'] });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }), OPEN_WAIT);
}

class KeptBlocks {
  private db: Promise<IDBDatabase | undefined> | null = null;
  /** Read or used since the last write, written together a moment later. */
  private files = new Map<string, Omit<KeptFile, 'bytes'>>();
  private pieces: Piece[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private tidied = false;
  private unanswered = 0;

  private open() { return (this.db ??= openDb().catch(() => undefined)); }

  private async get<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
    const db = await this.open();
    if (!db || this.unanswered >= GIVE_UP) return undefined;
    let answered = false;
    const got = await within(answer<T | undefined>(db.transaction(store).objectStore(store).get(key)).finally(() => { answered = true; }), READ_WAIT);
    this.unanswered = answered ? 0 : this.unanswered + 1;
    return got;
  }

  file(url: string): Promise<KeptFile | undefined> { return this.get<KeptFile>(FILES, url); }

  async piece(f: { url: string; tag: string }, offset: number, size: number): Promise<Uint8Array | undefined> {
    const got = await this.get<Piece>(PIECES, [pieceKey(f), offset, size]);
    return got?.data.length === size ? got.data : undefined;
  }

  /** Note that a file was used, and keep a piece of it. */
  keep(f: Omit<KeptFile, 'bytes' | 'used'>, piece?: { offset: number; data: Uint8Array }): void {
    if (typeof indexedDB === 'undefined') return;
    this.files.set(f.url, { ...f, used: Date.now() });
    if (piece) this.pieces.push({ file: pieceKey(f), offset: piece.offset, size: piece.data.length, data: piece.data });
    this.timer ??= setTimeout(() => { this.timer = undefined; void this.write().catch((err) => console.warn('weather pieces not kept', err)); }, 500);
  }

  private async write(): Promise<void> {
    const files = [...this.files.values()], pieces = this.pieces;
    this.files = new Map();
    this.pieces = [];
    const db = await this.open();
    if (!db) return;
    const tx = db.transaction([FILES, PIECES], 'readwrite');
    const done = new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onabort = () => rej(tx.error); });
    for (const p of pieces) tx.objectStore(PIECES).put(p);
    for (const f of files) {
      const added = pieces.reduce((n, p) => (p.file === pieceKey(f) ? n + p.size : n), 0);
      const r = tx.objectStore(FILES).get(f.url) as IDBRequest<KeptFile | undefined>;
      r.onsuccess = () => {
        const old = r.result?.tag === f.tag ? r.result.bytes : 0;
        tx.objectStore(FILES).put({ ...f, bytes: old + added });
      };
    }
    await done;
    if (!this.tidied) { this.tidied = true; await this.tidy(db); }
  }

  /** Once per opening, after the first pieces are kept. */
  private async tidy(db: IDBDatabase): Promise<void> {
    const all = await answer<KeptFile[]>(db.transaction(FILES).objectStore(FILES).getAll());
    this.drop(db, filesToDrop(all, Date.now()));
  }

  private drop(db: IDBDatabase, files: readonly KeptFile[]): void {
    if (!files.length) return;
    const tx = db.transaction([FILES, PIECES], 'readwrite');
    for (const f of files) {
      tx.objectStore(FILES).delete(f.url);
      tx.objectStore(PIECES).delete(piecesOf(pieceKey(f)));
    }
  }

  async forget(f: KeptFile): Promise<void> {
    const db = await this.open();
    if (db) this.drop(db, [f]);
  }
}

const kept = new KeptBlocks();

/** The library's own record of a file, which it keeps in private fields. */
interface Fields { fileSize: number | null; lastModified: string | null; eTag: string | null; metadataPromise: Promise<void> | null }

/** Downloads under way at once, over every file: browsers open about six connections to a server, and more only queue. */
const AT_ONCE = 6;
/** How long a piece waits for its neighbours, and the most one download holds. */
const GATHER = 15;
export const MOST_JOINED = 256 * 1024;
let under = 0;
const queue: (() => void)[] = [];
const slot = (): Promise<void> | void => { if (under < AT_ONCE) { under += 1; return; } return new Promise((res) => { queue.push(res); }); };
const freed = () => { const next = queue.shift(); if (next) next(); else under -= 1; };

interface Ask { offset: number; size: number; done: (data: Uint8Array) => void; failed: (err: unknown) => void }

/** Takes the first pieces that touch each other out of `asks`, for one download. */
export function takeJoined<T extends { offset: number; size: number }>(asks: T[], most = MOST_JOINED): T[] {
  asks.sort((a, b) => a.offset - b.offset);
  let n = 1, total = asks[0]!.size;
  while (n < asks.length && asks[n]!.offset === asks[n - 1]!.offset + asks[n - 1]!.size && total + asks[n]!.size <= most) { total += asks[n]!.size; n += 1; }
  return asks.splice(0, n);
}

/** One file: its size, tag and pieces from the phone when they are there, else from the network and then kept. */
class KeptBackend extends OmHttpBackend {
  private asking: Promise<void> | null = null;
  /** The kept record this file was opened from, if it was. */
  private from: KeptFile | null = null;
  private refused = false;
  private asks: Ask[] = [];
  private gathering = false;

  constructor(private address: string, options: { retries: number; timeoutMs: number }) { super({ ...options, url: address }); }

  private get fields() { return this as unknown as Fields; }

  /** When the file was written (ms), once it is open; not a number when the server does not say. */
  get writtenAt(): number { return Date.parse(this.fields.lastModified ?? ''); }

  private get id() {
    const { fileSize, eTag, lastModified } = this.fields;
    return { url: this.address, tag: eTag ?? lastModified ?? '', size: fileSize ?? 0, eTag, lastModified };
  }

  /** The file's size and tag, once: from the phone, else asked. */
  private known(): Promise<void> {
    return this.fields.fileSize !== null ? Promise.resolve() : (this.asking ??= this.find().finally(() => { this.asking = null; }));
  }

  private async find(): Promise<void> {
    const f = await kept.file(this.address);
    if (f) {
      Object.assign(this.fields, { fileSize: f.size, eTag: f.eTag, lastModified: f.lastModified, metadataPromise: Promise.resolve() } satisfies Fields);
      this.from = f;
    } else await this.count();
    // Without a tag or a date a changed file could not be told from the kept one.
    if (this.id.tag) kept.keep(this.id);
  }

  /**
   * A piece from the network, in one download with the pieces beside it that
   * are wanted at the same time. One hour of a temperature profile was about
   * 120 downloads of 8 kB, half of them neighbours; a pin read from the files
   * took some 6,000, minutes with the phone's radio on (Dec 31, 2026: Kaden's
   * phone lost 7% in 15 minutes).
   */
  private joined(offset: number, size: number): Promise<Uint8Array> {
    return new Promise((done, failed) => {
      this.asks.push({ offset, size, done, failed });
      if (!this.gathering) { this.gathering = true; setTimeout(() => void this.send(), GATHER); }
    });
  }

  private async send(): Promise<void> {
    await slot();
    // Whatever came while it waited goes along.
    const run = takeJoined(this.asks);
    if (this.asks.length) void this.send(); else this.gathering = false;
    const from = run[0]!.offset, last = run[run.length - 1]!;
    try {
      const data = await super.getBytes(from, last.offset + last.size - from);
      for (const a of run) a.done(run.length === 1 ? data : data.slice(a.offset - from, a.offset - from + a.size));
    } catch (err) {
      for (const a of run) a.failed(err);
    } finally { freed(); }
  }

  override async asCachedReader(cache: BlockCache<bigint> | BlockCache<string>): Promise<OmFileReader> {
    await this.known();
    return super.asCachedReader(cache);
  }

  override async getBytes(offset: number, size: number): Promise<Uint8Array> {
    await this.known();
    const id = this.id;
    const hit = id.tag ? await kept.piece(id, offset, size) : undefined;
    if (hit) return hit;
    try {
      const data = await this.joined(offset, size);
      if (id.tag) kept.keep(id, { offset, data });
      return data;
    } catch (err) {
      // Answered, but not with the piece: the file is gone or no longer the one kept.
      if (err instanceof Error && err.name === 'OmHttpBackendError') this.refused = true;
      throw err;
    }
  }

  override async withReader<T>(cache: BlockCache<bigint> | BlockCache<string>, fn: (reader: OmFileReader) => Promise<T>): Promise<T> {
    try {
      return await super.withReader(cache, fn);
    } catch (err) {
      const old = this.from;
      if (!this.refused || !old) throw err;
      // Opened from a kept record the server no longer agrees with: drop it and read the file as it is now.
      this.from = null;
      this.refused = false;
      await kept.forget(old);
      await this.close();
      return super.withReader(cache, fn);
    }
  }
}

/** The library's pool, giving files that keep what they read (its own pool makes its own readers). */
export class KeptPool extends OmHttpBackendPool {
  private readers = new Map<string, KeptBackend>();
  constructor(private options: { backendOptions: { retries: number; timeoutMs: number }; maxBackends: number }) { super(options); }

  override backend(url: string): OmHttpBackend {
    const b = this.readers.get(url) ?? new KeptBackend(url, this.options.backendOptions);
    // The most recently used last; the oldest go first.
    this.readers.delete(url);
    this.readers.set(url, b);
    if (this.readers.size > this.options.maxBackends) this.readers.delete(this.readers.keys().next().value!);
    return b;
  }

  /** When an opened file was written (ms); not a number when that is not known. */
  writtenAt(url: string): number { return this.readers.get(url)?.writtenAt ?? NaN; }

  override clear(): void { this.readers.clear(); }
}
