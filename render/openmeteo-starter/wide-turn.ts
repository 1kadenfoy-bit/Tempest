// Wide reads take turns (Dec 23, 2026). Zoomed out on the globe a view is read
// from several models' files, each millions of cells: unpacked all at once, with
// the same again for the lines and for the next hour, they took the page past
// 1 GB for some seconds, and Safari restarts a page that runs out of memory.
// Downloads still run side by side; only the unpacking and the fitting to the
// map's grid, where the numbers are at full size, take turns: small files (a
// regional model's one or two variables) together, a worldwide one by itself.

/** At most this many values unpacked at once (4 bytes each), unless one file alone has more. */
const MOST_VALUES = 8_000_000;
let held = 0;
const waiting: { values: number; go: () => void }[] = [];

function letIn(): void {
  while (waiting.length && (held === 0 || held + waiting[0]!.values <= MOST_VALUES)) {
    const next = waiting.shift()!;
    held += next.values;
    next.go();
  }
}

/** Run `work`, which unpacks this many `values`, when its turn comes, in the order asked. */
export async function wideTurn<T>(values: number, work: () => Promise<T>): Promise<T> {
  await new Promise<void>((go) => { waiting.push({ values, go }); letIn(); });
  try {
    return await work();
  } finally {
    held -= values;
    letIn();
  }
}

/** The values a read holds: every cell of the ranges, for each variable. */
export const valuesIn = (ranges: readonly { start: number; end: number }[], variables: number): number => ranges.reduce((n, r) => n * (r.end - r.start), variables);
