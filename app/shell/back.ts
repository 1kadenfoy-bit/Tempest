// Android's back gesture steps back inside the app: it closes what is open,
// the topmost thing first, by pressing that thing's own button. With nothing
// open it leaves the app, as in any other. The browser tells the app of the
// gesture through a CloseWatcher (Chrome); an iPhone has no such gesture and
// no CloseWatcher, and nothing here runs. On a computer the Escape key does the same.

interface Watcher extends EventTarget { destroy(): void }
type WatcherClass = new () => Watcher;

/** The buttons that step back, topmost first. A window that is already closing has data-open="false". */
const WAYS = [
  '.fb-form .fb-close',
  '.avy-photo-close',
  '.perf-card .perf-close, .perf-card .rec-close',
  ".panel:not([data-open='false']) .panel-back",
  ".panel:not([data-open='false']) .panel-close",
  '.save-mode .save-cancel',
  '.ofl-close',
  // A drawing goes back a point at a time, so a stray swipe does not lose it.
  "body[data-page='draw'] .draw-undo:not(:disabled)",
  "body[data-page='draw'] .route-close",
  "body:is([data-page='find'], [data-page='trips'], [data-page='trip']) #trip-back",
  "body[data-sheet='up'] #sheet-handle",
];

/** The button the back gesture presses now; null when nothing is open. */
export function wayBackNow(doc: Pick<Document, 'querySelector'>): HTMLElement | null {
  for (const w of WAYS) {
    const b = doc.querySelector<HTMLElement>(w);
    if (b) return b;
  }
  return null;
}

export function setupBack(doc: Document): void {
  const Close = (window as unknown as { CloseWatcher?: WatcherClass }).CloseWatcher;
  if (!Close) return;
  let watcher: Watcher | null = null;
  // Listening only while something is open: otherwise the gesture is the phone's, and leaves the app.
  const sync = () => {
    const open = wayBackNow(doc) !== null;
    if (!open) { watcher?.destroy(); watcher = null; return; }
    if (watcher) return;
    const w = new Close();
    watcher = w;
    w.addEventListener('close', () => {
      if (watcher !== w) return;
      watcher = null;
      wayBackNow(doc)?.click();
      sync();
    });
  };
  // Windows are added to and removed from the page itself; the card and the pages say where they are on it.
  new MutationObserver(sync).observe(doc.body, { childList: true, attributes: true, attributeFilter: ['data-sheet', 'data-page'] });
  sync();
}
