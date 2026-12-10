// Keeps the screen on while the ?perf speed test runs (Kaden, Dec 5: "make sure
// the screen doesn't turn off"), and notes every time the page was hidden
// anyway (the screen went off, another app came up), so the parts of the test
// it touched can be marked as interrupted rather than trusted.
//
// The Screen Wake Lock API: Safari since 16.4, and in apps added to the Home
// Screen since iOS 18.4 (Safari 18.4 release notes, "Fixed Wake Lock API for
// Home Screen Web Apps"; checked Dec 10, 2026). The phone lets go of it when
// the page is hidden; it is asked for again as soon as the page is back.

interface Sentinel extends EventTarget { released: boolean; release(): Promise<void> }
type WakeLock = { request(type: 'screen'): Promise<Sentinel> };

export interface Hidden { from: number; to: number }

export class ScreenOn {
  private lock: Sentinel | null = null;
  private running = false;
  /** When the page was hidden (ms on the page's clock); `to` is Infinity while it still is. */
  readonly hidden: Hidden[] = [];
  /** Times the phone let go of the lock while the test ran. */
  dropped = 0;
  private onVisibility = () => {
    const now = performance.now();
    if (document.visibilityState === 'hidden') this.hidden.push({ from: now, to: Infinity });
    else {
      const last = this.hidden[this.hidden.length - 1];
      if (last && last.to === Infinity) last.to = now;
      if (this.running) void this.request();
    }
  };

  static supported(): boolean {
    return 'wakeLock' in navigator;
  }

  /** Asks for the screen to stay on; false when the phone refused. */
  async start(): Promise<boolean> {
    this.running = true;
    document.addEventListener('visibilitychange', this.onVisibility);
    return this.request();
  }

  private async request(): Promise<boolean> {
    if (!ScreenOn.supported() || document.visibilityState !== 'visible') return false;
    try {
      const lock = await (navigator as unknown as { wakeLock: WakeLock }).wakeLock.request('screen');
      this.lock = lock;
      lock.addEventListener('release', () => {
        if (this.lock !== lock) return;
        this.lock = null;
        if (!this.running) return;
        this.dropped++;
        // Let go while the page is still showing (a notification, a system sheet): ask again at once.
        if (document.visibilityState === 'visible') void this.request();
      });
      return true;
    } catch {
      return false;
    }
  }

  get held(): boolean {
    return !!this.lock && !this.lock.released;
  }

  /** Seconds the page was hidden between two moments. */
  hiddenBetween(t0: number, t1: number): number {
    let ms = 0;
    for (const h of this.hidden) ms += Math.max(0, Math.min(h.to, t1) - Math.max(h.from, t0));
    return ms / 1000;
  }

  stop(): void {
    this.running = false;
    document.removeEventListener('visibilitychange', this.onVisibility);
    const lock = this.lock;
    this.lock = null;
    void lock?.release().catch(() => undefined);
  }
}
