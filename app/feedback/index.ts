// The temporary tester feedback (Kaden, Dec 31 2026: "a temp button not in the
// way that they can use to make comments on the screen"). Loaded only on a
// phone that opened the tester's private link (tester.ts). To take it out:
// delete app/feedback and core/feedback, and the lines that name them.
import './feedback.css';
import { el } from '../shell/dom';
import { sendWaiting } from './send';
import { watchPage } from './watch';
import { S } from '../state';

const WHERE = 'tempest.tester.tab.v1';
const BUBBLE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H11l-4.500 4V16H4z"/></svg>';

export function startFeedback(): void {
  watchPage();
  const again = () => { if (document.visibilityState === 'visible') void sendWaiting().catch(() => undefined); };
  again();
  addEventListener('online', again);
  document.addEventListener('visibilitychange', again);
  addTab();
}

/** The tab half tucked into the left edge. A finger can move it up and down; it remembers where. */
function addTab(): void {
  if (document.querySelector('.fb-tab')) return;
  const tab = el('button', 'fb-tab');
  tab.dataset.feedback = '';
  tab.setAttribute('aria-label', 'Send feedback');
  tab.innerHTML = BUBBLE;
  const put = (share: number) => { const y = Math.min(0.8, Math.max(0.15, share)); tab.style.top = `${y * 100}%`; return y; };
  let y = put(Number(localStorage.getItem(WHERE)) || 0.38);
  let from: { finger: number; at: number; was: number } | null = null, moved = false;
  tab.addEventListener('pointerdown', (e) => { from = { finger: e.pointerId, at: e.clientY, was: y }; moved = false; tab.setPointerCapture(e.pointerId); });
  tab.addEventListener('pointermove', (e) => {
    if (from?.finger !== e.pointerId) return;
    if (Math.abs(e.clientY - from.at) > 8) moved = true;
    if (moved) y = put(from.was + (e.clientY - from.at) / innerHeight);
  });
  const end = () => { if (from && moved) try { localStorage.setItem(WHERE, String(y)); } catch { /* not remembered */ } from = null; };
  tab.addEventListener('pointerup', end);
  tab.addEventListener('pointercancel', end);
  tab.addEventListener('click', () => { if (!moved) void import('./form').then((m) => m.openForm(tab)); moved = false; });
  document.body.append(tab);
  // Out of the way while the map moves.
  const wait = () => {
    if (!S.map) { setTimeout(wait, 100); return; }
    S.map.on('movestart', () => { tab.dataset.faded = 'true'; });
    S.map.on('moveend', () => { delete tab.dataset.faded; });
  };
  wait();
}

export function stopFeedback(): void {
  document.querySelector('.fb-tab')?.remove();
}
