// Screen-edge fixes for the installed iPhone app.
//
// 1. The status bar is opaque (index.html, app/theme/theme.ts), so iOS lays
//    the page out below it, from the bar to the bottom of the screen. The
//    translucent bar was dropped on Dec 20, 2026: from iOS 26 it blurred the
//    top of the app and ended the page short of the screen's bottom.
//    measureViewportGap() is kept for the phone test page's readout.
// 2. Pinch-zooming the page (not the map) serves no purpose here and leaves
//    the interface stuck enlarged, so it is blocked; the map keeps its own
//    pinch zoom.

/** The screen's height minus the page's, in an installed app (0 in a browser tab). */
export function measureViewportGap(): number {
  const nav = navigator as Navigator & { standalone?: boolean };
  const standalone = matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
  if (!standalone) return 0;
  const portrait = innerHeight >= innerWidth;
  const screenH = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  return Math.round(screenH - innerHeight);
}

export function setupViewport(doc: Document): void {
  // If anything scrolls the page anyway, put it back.
  addEventListener('scroll', () => { if (scrollX || scrollY) scrollTo(0, 0); }, { passive: true });
  doc.addEventListener('focusin', () => requestAnimationFrame(() => { if (scrollX || scrollY) scrollTo(0, 0); }));

  // Safari's page pinch gesture.
  const block = (e: Event) => e.preventDefault();
  doc.addEventListener('gesturestart', block);
  doc.addEventListener('gesturechange', block);
  // Two-finger moves anywhere but the map.
  doc.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1 && !(e.target as HTMLElement).closest('.maplibregl-canvas-container')) e.preventDefault();
  }, { passive: false });
}
