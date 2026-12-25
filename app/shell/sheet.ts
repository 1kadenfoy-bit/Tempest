// The card over the map has three positions: tucked away (only the handle shows,
// so the map is clear), collapsed (standing at the bottom of the screen), and pulled up,
// where it is the first card of a page (the always-3D mockup's look, Kaden, Dec 23 2026).
// Drag between them, or tap the handle: tucked → collapsed → up → collapsed.
//
// A finger may start anywhere on the card, buttons and charts too: the way it
// first moves decides (Kaden, Dec 24 2026: "scrolling up and down on the card
// can be impossible"). Up and down moves the card, or scrolls the page once it
// is up; sideways belongs to what is under the finger, and a chart that has
// begun to move time keeps the finger however it drifts (Kaden, Nov 16). At the
// top of the page, pulling down lowers the card.
//
// Positions are measured against the visible screen (innerHeight), not the
// sheet's own box: on an installed iPhone app the box can reach below the
// screen, which once tucked the sheet out of sight. The collapsed height is
// measured from the content, so it grows when a layer's summary needs more
// lines.
export type SheetState = 'tucked' | 'collapsed' | 'up';

/** The map's view ends this far above the screen's bottom inset (px): the v8 card's height. */
const MAP_BOTTOM = 286;
/** The tucked card's handle, a strip along the bottom of the screen (px). */
const TUCKED_HANDLE = 24;
/** The compass reaches this far below the band at the top of the screen (px, app/shell/shell.css). */
const COMPASS = 50;
/** The page's name reaches this far below its first line's top (px). */
const NAME = 36;
/** A phone sends a tap this soon after the finger lifts, if it sends one (ms). */
const AFTER_DRAG_MS = 100;

export function setupSheet(sheet: HTMLElement, handle: HTMLElement, onChange: (s: SheetState) => void) {
  const scroll = sheet.querySelector<HTMLElement>('.sheet-scroll')!;
  const scrubber = sheet.querySelector<HTMLElement>('.sheet-scrubber')!;
  /** The positions the page shown has: a tab's own page may have only one. */
  let allowed: readonly SheetState[] = ['tucked', 'collapsed', 'up'];
  /** An element that measures a length from the style sheet. */
  const probeOf = (length: string) => {
    const p = document.createElement('div');
    p.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;height:${length}`;
    document.body.append(p);
    return p;
  };
  const probe = probeOf('var(--bottom-inset)');
  /** What the card adds under its last line to clear the phone's home bar. */
  const foot = probeOf('var(--card-foot)');
  /** The band a page gets at the top of the screen, and the page's own rounded top edge above its first line. */
  const band = probeOf('var(--page-band)');
  const corner = probeOf('var(--radius-sheet-top)');
  const edge = probeOf('var(--handle-h)');
  const root = document.documentElement;

  /** The visible part of the sheet in each lower position, in px. */
  const visibleHeights = () => {
    // Measured from the sheet's top: card down is the scrubber, the top of card up
    // (Kaden's Round 5 board, Dec 15 2026).
    // A tall picture (the Summary's) waits for card up: card down ends above it.
    const box = scrubber.getBoundingClientRect(), tall = scrubber.querySelector<HTMLElement>('[data-tall="true"]:not([hidden])');
    const height = tall ? tall.getBoundingClientRect().top - box.top : scrubber.offsetHeight;
    const top = box.top + scroll.scrollTop - sheet.getBoundingClientRect().top + height;
    return { collapsed: Math.round(top + foot.offsetHeight), tucked: Math.round(TUCKED_HANDLE + foot.offsetHeight) };
  };
  // While a text field is being typed in, the phone's keyboard shrinks the visible area. The sheet
  // must leave that alone (Kaden, Nov 21): it keeps the height it had before the keyboard came up.
  let stableHeight = window.visualViewport?.height ?? innerHeight;
  const typing = () => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
  const screenHeight = () => {
    if (!typing()) stableHeight = window.visualViewport?.height ?? innerHeight;
    return stableHeight;
  };
  /** How far down to move the sheet for a position, from the screen's real height. */
  const offsetFor = (s: SheetState) => {
    if (s === 'up') return 0;
    if (!allowed.includes(s)) return offsetFor(allowed.includes('collapsed') ? 'collapsed' : 'up');
    const v = visibleHeights();
    const sheetTop = parseFloat(getComputedStyle(sheet).top) || 0;
    const screenH = screenHeight();
    return Math.max(0, screenH - v[s] - sheetTop);
  };

  const labels: Record<SheetState, string> = {
    tucked: 'Show the time and pin details',
    collapsed: 'Pull up for details',
    up: 'Lower the details',
  };
  let state: SheetState = 'collapsed';
  const place = () => {
    if (sheet.dataset.dragging) return;
    sheet.style.transform = `translateY(${offsetFor(state)}px)`;
    const v = visibleHeights();
    root.style.setProperty('--sheet-collapsed-px', `${v.collapsed}px`);
    root.style.setProperty('--sheet-visible', `${state === 'tucked' ? v.tucked : v.collapsed}px`);
  };
  const set = (to: SheetState) => {
    const s = allowed.includes(to) ? to : allowed.at(-1)!;
    state = s;
    sheet.dataset.state = s;
    document.body.dataset.sheet = s;
    handle.setAttribute('aria-label', labels[s]);
    if (s !== 'up') scroll.scrollTop = 0;
    scrolled();
    place();
    onChange(s);
  };
  addEventListener('resize', place);
  window.visualViewport?.addEventListener('resize', place);
  new ResizeObserver(place).observe(scrubber);

  let startY = 0;
  let startX = 0;
  let startOffset = 0;
  let lastY = 0;
  let lastT = 0;
  let velocity = 0;
  let dragging = false;
  let moved = false;
  /** The mouse or finger to hold on to; null for a finger the page's own scrolling has. */
  let pointerId: number | null = null;
  /** The finger is on the page, at its top: only a pull down moves the card, the rest scrolls. */
  let pull = false;

  // The thumb buttons ride on the sheet's top edge while it is dragged, and fade out as it nears full height.
  const follow = (offset: number) => {
    const visible = screenHeight() - (parseFloat(getComputedStyle(sheet).top) || 0) - offset;
    const v = visibleHeights();
    const progress = Math.min(1, Math.max(0, (visible - v.collapsed) / Math.max(1, offsetFor('collapsed') - offsetFor('up'))));
    document.body.dataset.sheetDragging = 'true';
    sheet.style.setProperty('--drag-rise', String(progress));
    root.style.setProperty('--sheet-visible', `${visible}px`);
    root.style.setProperty('--thumbs-fade', String(1 - Math.min(1, progress * 2.5)));
  };
  const unfollow = () => {
    delete document.body.dataset.sheetDragging;
    root.style.removeProperty('--thumbs-fade');
  };
  type Place = Pick<Touch, 'clientX' | 'clientY'>;
  /** Whether a finger put down here may move the card. */
  const takes = (target: HTMLElement) => {
    // Typing and the week strip keep the finger.
    if (target.closest('input, textarea, .week')) return false;
    pull = state === 'up' && !handle.contains(target);
    // Pulled up, the page scrolls; at its top a pull down can lower the card.
    return !pull || (scroll.scrollTop <= 0 && allowed.length > 1);
  };
  const begin = (at: Place, time: number, id: number | null) => {
    dragging = true;
    moved = false;
    startY = lastY = at.clientY;
    startX = at.clientX;
    lastT = time;
    velocity = 0;
    startOffset = offsetFor(state);
    pointerId = id;
  };
  const onDown = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    // Each finger starts afresh: one whose lift never came (the page was drawn again under it) must not hold the next.
    dragging = false;
    if (sheet.dataset.dragging) { delete sheet.dataset.dragging; unfollow(); place(); }
    // A finger on a pulled up page is followed by its touches (below).
    if (takes(e.target as HTMLElement) && !(pull && e.pointerType === 'touch')) begin(e, e.timeStamp, e.pointerId);
  };
  const move = (e: Place, time: number) => {
    if (!dragging) return;
    const dy = e.clientY - startY;
    // Sideways first: it stays with what is under the finger, however it drifts after.
    if (!moved && Math.abs(dy) < 6) { if (Math.abs(e.clientX - startX) >= 6) dragging = false; return; }
    // Elsewhere on the sheet, only a clearly vertical drag moves it.
    if (!moved && (Math.abs(e.clientX - startX) > Math.abs(dy) || (pull && dy < 0))) { dragging = false; return; }
    if (!moved) {
      if (pointerId !== null) sheet.setPointerCapture(pointerId);
      // What the card shows below the fold is drawn now, so it is there as it slides into view.
      sheet.dispatchEvent(new CustomEvent('sheet-drag-start'));
    }
    moved = true;
    sheet.dataset.dragging = 'true';
    const offset = Math.min(offsetFor('tucked'), Math.max(0, startOffset + dy));
    sheet.style.transform = `translateY(${offset}px)`;
    follow(offset);
    velocity = (e.clientY - lastY) / Math.max(1, time - lastT);
    lastY = e.clientY;
    lastT = time;
  };
  const lift = (e: Place) => {
    if (!dragging) return;
    dragging = false;
    delete sheet.dataset.dragging;
    unfollow();
    if (!moved) { place(); return; }
    // The tap that ends a drag is not a tap on what the finger started on.
    window.setTimeout(() => { moved = false; }, AFTER_DRAG_MS);
    const o: Record<SheetState, number> = { up: 0, collapsed: offsetFor('collapsed'), tucked: offsetFor('tucked') };
    const offset = Math.min(o.tucked, Math.max(0, startOffset + (e.clientY - startY)));
    const order = (['up', 'collapsed', 'tucked'] as const).filter((s) => allowed.includes(s));
    let next: SheetState;
    if (Math.abs(velocity) > 0.5) {
      // A flick moves one position in its direction.
      const from = order.indexOf(state as (typeof order)[number]);
      next = order[Math.min(order.length - 1, Math.max(0, from + (velocity > 0 ? 1 : -1)))]!;
    } else {
      next = order.reduce<SheetState>((best, s) => (Math.abs(o[s] - offset) < Math.abs(o[best] - offset) ? s : best), order[0]!);
    }
    set(next);
  };
  sheet.addEventListener('pointerdown', onDown);
  // Another finger beside the first moves nothing. A finger followed by its touches has no pointer here.
  const own = (e: PointerEvent) => e.pointerId === pointerId;
  sheet.addEventListener('pointermove', (e) => { if (own(e)) move(e, e.timeStamp); });
  for (const end of ['pointerup', 'pointercancel'] as const) sheet.addEventListener(end, (e) => { if (own(e)) lift(e); });
  sheet.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);
  // A pull down at the top of a page lowers the card. The phone scrolls the page by itself, without asking the app
  // first: asked, a busy app (a trip just opened: the map flying there, its heights and weather coming in) answers
  // late, and the page would not move (Kaden, Dec 24 2026: "I can't seem to scroll down. I tried again and now it's
  // working"). So these touches are only watched. They are followed on the element the finger went down on, which
  // goes on hearing them when the page is drawn again without it.
  sheet.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0]!, on = e.target as HTMLElement;
    if (e.touches.length > 1 || state !== 'up' || !takes(on) || !pull) return;
    begin(t, e.timeStamp, null);
    const mine = (x: TouchEvent) => [...x.changedTouches].find((q) => q.identifier === t.identifier);
    const onMove = (x: TouchEvent) => { const q = mine(x); if (q) move(q, x.timeStamp); };
    const onEnd = (x: TouchEvent) => {
      const q = mine(x);
      if (!q) return;
      on.removeEventListener('touchmove', onMove);
      for (const end of ['touchend', 'touchcancel'] as const) on.removeEventListener(end, onEnd);
      lift(q);
    };
    on.addEventListener('touchmove', onMove, { passive: true });
    for (const end of ['touchend', 'touchcancel'] as const) on.addEventListener(end, onEnd, { passive: true });
  }, { passive: true });
  handle.addEventListener('click', () => {
    set(state === 'collapsed' ? 'up' : 'collapsed');
  });
  // Scrolled, a page runs under its own handle, which is out of the way until the top comes back.
  function scrolled() {
    sheet.dataset.scrolled = String(scroll.scrollTop > 6);
    // At the top the page has no spring of its own: a pull down there moves the card.
    sheet.dataset.atTop = String(scroll.scrollTop <= 0 && allowed.length > 1);
    // How far the page has come up under the top of the screen: beside the compass; under the back button, where it
    // gets a band, once its rounded corners are behind the band, so no map shows between the two; its name gone too.
    const first = scrubber.getBoundingClientRect().top, under = band.offsetHeight, top = first - edge.offsetHeight;
    document.body.dataset.pageTop = state !== 'up' || top >= under + COMPASS ? 'clear'
      : top + corner.offsetHeight > under ? 'compass'
        : first + NAME > under ? 'band' : 'name';
  }
  scroll.addEventListener('scroll', scrolled, { passive: true });
  set('collapsed');
  return {
    set,
    get: () => state,
    /** The positions the page now shown has, and the one it starts in. */
    allow(states: readonly SheetState[], start: SheetState) { allowed = states; set(start); scroll.scrollTop = 0; scrolled(); },
    /** How much of the screen's bottom the sheet covers: as it stands, or as the card for a page that hides the map when up. */
    covered: (hides: boolean) => (hides && state === 'up' ? visibleHeights().collapsed : Math.max(0, screenHeight() - (parseFloat(getComputedStyle(sheet).top) || 0) - offsetFor(state))),
    /** Visible height of the collapsed sheet. */
    collapsedHeight: () => visibleHeights().collapsed,
    /**
     * The bottom of the map's view, for its centre: the weather card's first
     * height (the v8 card, 320 px with the artboard's insets), so the centre
     * stays put while cards of different heights come and go.
     */
    mapBottom: () => MAP_BOTTOM + probe.offsetHeight,
    place,
  };
}
