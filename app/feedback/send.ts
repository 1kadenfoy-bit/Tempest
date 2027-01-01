// Sends a report to the private feedback repository, as files in a folder of
// its own. A report waits on the phone (IndexedDB) until GitHub has all of it,
// so one made without signal goes out the next time the app is open online.
import { MOST_A_DAY, MOST_SIZE, type ReportFile } from '../../core/feedback/report';
import { tester } from './tester';

const REPO = 'https://api.github.com/repos/1kadenfoy-bit/tempest-feedback';
const DB = 'tempest-feedback';
const COUNT = 'tempest.tester.sent.v1';

interface Waiting { folder: string; files: ReportFile[]; /** Names GitHub has. */ done: string[] }

export type Sent = 'sent' | 'waiting' | 'refused';

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('outbox', { keyPath: 'folder' });
    open.onerror = () => reject(open.error ?? new Error('No storage'));
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('outbox', mode), req = run(tx.objectStore('outbox'));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error ?? new Error('Not stored')); };
    };
  });
}

const headers = (key: string) => ({ Authorization: `Bearer ${key}`, Accept: 'application/vnd.github+json' });

/** Whether the key opens the feedback repository: true, false, or null when GitHub could not be asked. */
export async function keyOpens(key: string): Promise<boolean | null> {
  try {
    const res = await fetch(REPO, { headers: headers(key), cache: 'no-store' });
    return res.ok ? true : res.status >= 500 ? null : false;
  } catch { return null; }
}

/** Saves one file. GitHub answers 409 when two saves meet: asked again. 422 for a file it already has: an answer was lost on the way, and it is there. */
async function save(key: string, path: string, content: string): Promise<'ok' | 'refused' | 'later'> {
  for (let k = 0; k < 4; k++) {
    let res: Response;
    try {
      res = await fetch(`${REPO}/contents/${path}`, { method: 'PUT', headers: { ...headers(key), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Tester report', content }) });
    } catch { return 'later'; }
    if (res.ok || res.status === 422) return 'ok';
    if (res.status === 409) { await new Promise((r) => setTimeout(r, 400 * (k + 1))); continue; }
    // 403 is also how GitHub says "too many at once": that one passes.
    if (res.status === 401 || res.status === 404 || (res.status === 403 && !res.headers.get('retry-after') && res.headers.get('x-ratelimit-remaining') !== '0')) return 'refused';
    return 'later';
  }
  return 'later';
}

let sending: Promise<Sent> | null = null;

/** Sends what waits, oldest first. */
export function sendWaiting(): Promise<Sent> {
  return (sending ??= sendAll().finally(() => { sending = null; }));
}

async function sendAll(): Promise<Sent> {
  const list = await store<Waiting[]>('readonly', (s) => s.getAll() as IDBRequest<Waiting[]>);
  for (const w of list) {
    const t = tester();
    if (!t) return 'refused';
    if (!navigator.onLine) return 'waiting';
    for (const f of w.files) {
      if (w.done.includes(f.name)) continue;
      const said = await save(t.key, `${w.folder}/${f.name}`, f.content);
      if (said !== 'ok') return said === 'refused' ? 'refused' : 'waiting';
      w.done.push(f.name);
      await store('readwrite', (s) => s.put(w));
    }
    await store('readwrite', (s) => s.delete(w.folder));
  }
  return 'sent';
}

/** How many reports this phone made today; one more is counted when `add`. */
function today(add: boolean): number {
  const day = new Date().toISOString().slice(0, 10);
  let n = 0;
  try {
    const was = JSON.parse(localStorage.getItem(COUNT) ?? 'null') as { day: string; n: number } | null;
    n = was?.day === day ? was.n : 0;
    if (add) localStorage.setItem(COUNT, JSON.stringify({ day, n: ++n }));
  } catch { /* storage unavailable */ }
  return n;
}

/** Puts a report in line and sends it. Throws, with words for the tester, when it cannot be taken. */
export async function sendReport(folder: string, files: ReportFile[]): Promise<Sent> {
  if (today(false) >= MOST_A_DAY) throw new Error('That is the most reports for one day. Try again tomorrow.');
  if (files.reduce((s, f) => s + f.content.length, 0) > MOST_SIZE) throw new Error('This report is too big to send.');
  await store('readwrite', (s) => s.put({ folder, files, done: [] } satisfies Waiting));
  today(true);
  // One already on its way read the line before this was in it.
  if (sending) await sending.catch(() => undefined);
  return sendWaiting();
}

export const SAID: Record<Sent, string> = {
  sent: 'Sent. Thank you!',
  waiting: 'Saved on this phone. It goes out when the app is open and online.',
  refused: 'This tester link no longer works. Ask for a new one; your report waits on this phone.',
};

export function textFile(name: string, text: string): ReportFile {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { name, content: btoa(bin) };
}

/** A picture's data address as a file. */
export const pictureFile = (name: string, dataUrl: string): ReportFile => ({ name, content: dataUrl.slice(dataUrl.indexOf(',') + 1) });
