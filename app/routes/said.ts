// A short word over any of the routes' pages that something was done (Kaden,
// Dec 24 2026: "When you click save you should get some sort of indicator that
// the route saved"). It goes by itself.
import { el } from '../shell/dom';
import { icons } from '../shell/icons';

const STAYS_MS = 3000;
/** Bad news is longer, and worth reading to the end. */
const STAYS_BAD_MS = 7000;

let box: HTMLElement | null = null;
let timer = 0;

/** `done`: it worked. */
export function say(text: string, done = true): void {
  if (!box) {
    box = el('div', 'said');
    box.setAttribute('role', 'status');
    document.body.append(box);
  }
  clearTimeout(timer);
  const line = el('div', 'said-line');
  line.dataset.done = String(done);
  if (done) line.innerHTML = icons.check;
  line.append(el('span', '', text));
  box.replaceChildren(line);
  timer = window.setTimeout(() => { line.dataset.going = 'true'; timer = window.setTimeout(() => line.remove(), 250); }, done ? STAYS_MS : STAYS_BAD_MS);
}
