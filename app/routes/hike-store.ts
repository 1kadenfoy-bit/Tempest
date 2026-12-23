// The saved and completed hikes on this phone (Kaden, Dec 22 2026): one file in
// the browser's private file system, never sent anywhere. It has a folder of
// its own: the offline areas clear every file they do not know out of theirs
// (app/offline/saved-areas.ts). A preview keeps its own list, because every
// preview shares the real app's storage.
import { bookText, emptyBook, MAX_FILE_BYTES, readBook, type HikeBook } from '../../core/routes/saved';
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

async function read(changing = false): Promise<HikeBook> {
  const text = await readText();
  if (!text) return emptyBook();
  const got = readBook(text);
  if (got && !got.skipped) return got.book;
  // Something in it could not be read: the file is put aside before anything is written over it.
  if (changing) await write(`hikes-unread-${Date.now()}.json`, text);
  return got?.book ?? emptyBook();
}

let last: Promise<unknown> = Promise.resolve();
/** One at a time, in order. */
function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const run = last.then(fn, fn);
  last = run.catch(() => undefined);
  return run;
}

export const loadHikes = (): Promise<HikeBook> => inTurn(() => read());

/** Changes the list: read again first, so another open window's changes are kept. */
export function changeHikes(change: (b: HikeBook) => HikeBook): Promise<HikeBook> {
  return inTurn(async () => {
    const next = change(await read(true));
    const text = bookText(next);
    if (text.length > MAX_FILE_BYTES) throw new Error('The list is full');
    await write(FILE, text);
    void requestPersistence();
    return next;
  });
}

/** Hands a file to the phone's share sheet, or downloads it where the browser does not share this kind. False when the person closed the sheet. */
export async function handOver(name: string, text: string): Promise<boolean> {
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false;
      // Chrome refuses some kinds of file only when asked to share them: download it instead.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
