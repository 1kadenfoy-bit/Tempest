// What led up to a report: the page's last errors and the last controls
// tapped, by what they are and never by their words (a row can carry a place's
// name). Kept in memory only, on a tester's phone and during the automatic check.
import { scrub } from '../../core/feedback/report';

export const errors: { at: number; text: string }[] = [];
export const taps: string[] = [];
let on = false;

const push = <T>(list: T[], x: T, most: number) => { list.push(x); if (list.length > most) list.shift(); };
const clock = () => new Date().toISOString().slice(11, 19);

export function watchPage(): void {
  if (on) return;
  on = true;
  const note = (text: string) => push(errors, { at: performance.now(), text: `${clock()} ${scrub(text)}` }, 40);
  addEventListener('error', (e) => { if (e instanceof ErrorEvent) note(`${e.message} (${(e.filename || '').split('/').pop()?.split(/[?#]/)[0] ?? ''}:${e.lineno}:${e.colno})`); });
  addEventListener('unhandledrejection', (e) => {
    const r = e.reason as unknown;
    note(`Unhandled: ${r instanceof Error ? `${r.name}: ${r.message} ${(r.stack ?? '').split('\n')[1]?.trim().split('/').pop() ?? ''}` : String(r)}`);
  });
  addEventListener('pointerdown', (e) => {
    const t = e.target as Element | null;
    if (!t || t.closest?.('[data-feedback]')) return;
    const c = t.closest('button, a, input, [role="button"], [role="slider"]') ?? t;
    const cls = typeof c.className === 'string' ? c.className.split(/\s+/)[0] : '';
    push(taps, `${clock()} ${document.body.dataset.layer ?? ''}: ${/^[a-z][a-z-]{1,28}$/.test(c.id) ? c.id : cls || c.tagName.toLowerCase()}`, 20);
  }, { capture: true, passive: true });
}
