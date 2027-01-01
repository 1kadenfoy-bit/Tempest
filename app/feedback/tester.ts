// The tester's private link (Kaden, Dec 31 2026). The link carries a key that
// only opens the private feedback repository; the app's public code holds none.
// Small on purpose: every start of the app reads it, and nothing else of
// app/feedback loads on a phone without one.
import { isKey, linkEnd, linkHash, linkWorks, readLink, type TesterLink } from '../../core/feedback/report';

const KEPT = 'tempest.tester.v1';

/** `maker`: the link was made on this phone, so it can be shared from here again. */
export interface Tester extends TesterLink { maker?: boolean }

export function tester(): Tester | null {
  try {
    const t = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Tester | null;
    return t && isKey(t.key) && linkWorks(t, new Date()) ? t : null;
  } catch { return null; }
}

export function keepTester(t: Tester): void {
  try { localStorage.setItem(KEPT, JSON.stringify(t)); } catch { /* storage unavailable */ }
}

export function dropTester(): void {
  try { localStorage.removeItem(KEPT); } catch { /* storage unavailable */ }
}

/** The app opened from a tester link: the key is kept, and taken out of the address bar. */
export function takeLink(): void {
  if (!location.hash.startsWith('#tester=')) return;
  const t = readLink(location.hash);
  history.replaceState(history.state, '', location.pathname + location.search);
  if (t && linkWorks(t, new Date())) keepTester({ ...t, maker: tester()?.key === t.key && tester()?.maker === true });
}

/** A link or a bare key typed or pasted in Settings; null when it is neither. A bare key makes a new link. */
export function readTyped(text: string): Tester | null {
  const t = text.trim();
  if (isKey(t)) return { key: t, until: linkEnd(new Date()), maker: true };
  const link = readLink(t);
  return link && linkWorks(link, new Date()) ? link : null;
}

/** The link to send a tester: always the published app, also when made on a preview of it. */
export const linkFor = (t: Tester): string =>
  new URL((import.meta.env.VITE_MAIN_BASE as string | undefined) ?? import.meta.env.BASE_URL, location.origin).href + linkHash(t);
