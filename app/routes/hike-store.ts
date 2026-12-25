// The saved and completed hikes on this phone (Kaden, Dec 22 2026): one file in
// the browser's private file system, never sent anywhere. It has a folder of
// its own: the offline areas clear every file they do not know out of theirs
// (app/offline/saved-areas.ts). A preview keeps its own list, because every
// preview shares the real app's storage.
import { checkedText, emptyBook, readBook, type HikeBook } from '../../core/routes/saved';
import { requestPersistence } from '../offline/storage';

const preview = import.meta.env.VITE_PREVIEW as string | undefined;
export const HIKES_DIR = preview ? `tempest-hikes-preview-${preview}` : 'tempest-hikes';
const FILE = 'hikes.json';

async function folder(): Promise<FileSystemDirectoryHandle> {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(HIKES_DIR, { create: true });
}

async function write(name: string, text: string): Promise<void> {
  const w = await (await (await folder()).getFileHandle(name, { create: true })).createWritable();
  // The old file stays until close(), so a write cut short loses nothing.
  await w.write(text);
  await w.close();
}

async function readText(): Promise<string | null> {
  let file: File;
  try {
    file = await (await (await folder()).getFileHandle(FILE)).getFile();
  } catch (e) {
    // Only "no such file" means there are no hikes yet; any other trouble must not look like an empty list.
    if (e instanceof DOMException && e.name === 'NotFoundError') return null;
    throw e;
  }
  return file.text();
}

/** The file is there but cannot be read: damaged, or from a newer version of the app. */
export class Unreadable extends Error {}

/**
 * The list, and how many hikes in it could not be read; the others are still
 * shown. The file is put aside before anything is written over what could not
 * be read, and a file with nothing readable is replaced only by a restore.
 */
async function read(use: 'look' | 'change' | 'restore'): Promise<{ book: HikeBook; skipped: number }> {
  const text = await readText();
  if (text === null) return { book: emptyBook(), skipped: 0 };
  const got = readBook(text);
  if (got && (!got.skipped || use === 'look')) return got;
  if (!got && use !== 'restore') throw new Unreadable('The hikes on this phone could not be read');
  await write(`hikes-unread-${Date.now()}.json`, text);
  return got ?? { book: emptyBook(), skipped: 0 };
}

let last: Promise<unknown> = Promise.resolve();
/** One at a time, in order. */
function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const run = last.then(fn, fn);
  last = run.catch(() => undefined);
  return run;
}

export const loadHikes = (): Promise<{ book: HikeBook; skipped: number }> => inTurn(() => read('look'));

/** One window at a time, where the browser can hold a lock. */
const alone = <T>(fn: () => Promise<T>): Promise<T> => ('locks' in navigator ? navigator.locks.request(HIKES_DIR, fn) as Promise<T> : fn());

/**
 * Changes the list: read again first, so another open window's changes are
 * kept. A list that cannot be read is not changed, except by a restore.
 */
export function changeHikes(change: (b: HikeBook) => HikeBook, restoring = false): Promise<HikeBook> {
  return inTurn(() => alone(async () => {
    const next = change((await read(restoring ? 'restore' : 'change')).book);
    await write(FILE, checkedText(next));
    void requestPersistence();
    return next;
  }));
}

/** Hands a file to the phone's share sheet, or downloads it where the browser does not share this kind. Null when the person closed the sheet. */
export async function handOver(name: string, body: BlobPart, type: string): Promise<'shared' | 'downloaded' | null> {
  const file = new File([body], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return null;
      // Chrome refuses some kinds of file only when asked to share them: download it instead.
    }
  }
  download(file);
  return 'downloaded';
}

/** Hands a file to the browser as a download. An iPhone then shows it with the apps that open it. */
export function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
