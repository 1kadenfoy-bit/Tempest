// Screen-edge fixes for the installed iPhone app.
//
// 1. On the dark theme the status bar is translucent (index.html,
//    app/theme/theme.ts). From iOS 26 the page can then end a status bar's
//    height short of the screen's bottom; the cards carry their colour past
//    their bottom edge (shell.css) rather than the layout being stretched by
//    a measured gap. measureViewportGap() is kept for the phone test page.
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

  // Safari's page pinch gesture. Other browsers are told by touch-action on the page (shell.css): a listener for
  // moving fingers here would make every scroll wait for the app.
  const block = (e: Event) => e.preventDefault();
  doc.addEventListener('gesturestart', block);
  doc.addEventListener('gesturechange', block);
  // Safari shows a button pressed (shell.css, button:active) only where the page listens for touches. Passive, so no scroll waits for it.
  doc.addEventListener('touchstart', () => undefined, { passive: true });
}
