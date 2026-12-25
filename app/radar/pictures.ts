// The radar's pictures on the map (Weather section): one picture a frame for
// the whole screen and a margin round it, fetched ahead and held on the
// graphics chip, so Play goes from one to the next like a movie (Kaden, Dec 24
// 2026: "I should see each frame move to the next").
//
// Each frame was a map layer with tiles of its own until then. ECCC takes about
// a second an answer, and Play moved on every half second, dropping the frame
// that was still coming in: the map stood still under a running clock.
import type { PictureLayer, MercBox } from '../../render/grid-gl/picture-layer';
import { planPicture, type PicturePlan } from './picture-box';

/** The address of a frame's picture, and what is done to its pixels before it is drawn. */
export interface PictureSource { url(time: number, p: PicturePlan): string; paint(pixels: ImageData): void }

/** How see-through a frame is, so the map reads under it. The veil over what no radar sees is drawn as ECCC has it. */
const OPACITY = 0.85;
const VEIL = 'veil';
/** Pictures asked for at once. */
const AT_ONCE = 4;
/** Frames held: Play's hour is eleven, and a few on the way to it. */
const KEEP = 14;
/** A frame that did not come is asked for again after this. */
const AGAIN_MS = 10_000;

const nameOf = (time: number) => `frame-${time}`;

async function pixelsOf(url: string, signal: AbortSignal): Promise<ImageData> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`radar picture: HTTP ${res.status}`);
  const bmp = await createImageBitmap(await res.blob());
  const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
}

export class RadarPictures {
  private key = '';
  private source: PictureSource | null = null;
  private plan: PicturePlan | null = null;
  /** The frame asked to be shown, and the one that is. */
  private wanted: number | null = null;
  private drawn: number | null = null;
  /** The box each held picture was asked for, by name; the oldest used first. */
  private held = new Map<string, PicturePlan>();
  private failed = new Map<string, number>();
  private coming = new Map<string, { plan: PicturePlan; stop: AbortController }>();
  /** The frames to fetch: the one wanted and those after it, then those somebody waits for (`load`). */
  private next: number[] = [];
  private loads = new Set<readonly number[]>();
  private moving = false;
  private veil: { key: string; url(p: PicturePlan): string } | null = null;
  private listeners = new Set<() => void>();

  constructor(private readonly layer: PictureLayer, private readonly onShown: (time: number) => void) {}

  /** What is drawn (the product): another one starts afresh. */
  setSource(key: string, source: PictureSource): void {
    if (key === this.key) return;
    this.clear();
    this.key = key;
    this.source = source;
  }

  /** The still picture over the frames where no radar reaches; null for none. Another `key` is another picture: the old one stays until it is here. */
  setVeil(veil: { key: string; url(p: PicturePlan): string } | null): void {
    if (veil?.key === this.veil?.key) return;
    this.stop(VEIL);
    this.held.delete(VEIL);
    if (!veil) this.layer.drop(VEIL);
    this.veil = veil;
  }

  /**
   * Follow the screen: pictures for another box are asked for once the one in use no longer does. Under a moving map
   * only the frame shown is, and the one on its way is let finish.
   */
  setView(view: MercBox, area: MercBox, moving: boolean): void {
    this.moving = moving;
    if (!moving || !this.coming.size) this.plan = planPicture(view, area, this.plan);
  }

  /** Show this frame as soon as its picture is here (until then the last one stays), then fetch `ahead`. */
  show(time: number, ahead: readonly number[] = []): void {
    this.wanted = time;
    this.next = [time, ...ahead];
    this.draw();
    this.pump();
  }

  /** Whether this frame's picture for the view is here, or did not come. */
  private settled(time: number): boolean {
    const name = nameOf(time);
    return !this.plan || this.has(name) || this.resting(name);
  }

  /** Fetch these frames, and wait until each is here or did not come. `progress`: told as they come. */
  async load(times: readonly number[], progress: (done: number, of: number) => void = () => undefined): Promise<void> {
    this.loads.add(times);
    this.pump();
    await this.until(() => {
      const done = times.filter((t) => this.settled(t)).length;
      progress(done, times.length);
      return done === times.length;
    });
    this.loads.delete(times);
  }

  /** Waits until the frame asked for is drawn (true), or it is known that it will not come (false). */
  async shown(): Promise<boolean> {
    const there = () => this.wanted === null || this.drawn === this.wanted;
    await this.until(() => there() || this.settled(this.wanted!));
    return there();
  }

  /** Nothing on the map, and nothing kept. */
  clear(): void {
    for (const name of [...this.coming.keys()]) this.stop(name);
    for (const name of [...this.held.keys()]) this.layer.drop(name);
    this.held.clear();
    this.failed.clear();
    this.next = [];
    this.key = '';
    this.source = this.plan = this.veil = null;
    this.wanted = this.drawn = null;
    this.layer.show([]);
    this.tell();
  }

  private until(met: () => boolean): Promise<void> {
    return new Promise((resolve) => {
      const check = () => { if (met()) { this.listeners.delete(check); resolve(); } };
      this.listeners.add(check);
      check();
    });
  }
  private tell(): void { for (const f of [...this.listeners]) f(); }

  /** Held for the view as it is now (a picture lost with the drawing surface is not). */
  private has(name: string): boolean { return this.layer.has(name) && this.held.get(name) === this.plan; }
  private resting(name: string): boolean { return Date.now() - (this.failed.get(name) ?? -Infinity) < AGAIN_MS; }
  private get queue(): number[] { return [...new Set([...this.next, ...[...this.loads].flat()])]; }
  private stop(name: string): void { this.coming.get(name)?.stop.abort(); this.coming.delete(name); }

  /** The frame wanted where it is held, for this view or the one before it; else the frame shown last. */
  private draw(): void {
    if (this.wanted === null) return;
    const now = this.layer.has(nameOf(this.wanted)) ? this.wanted : this.drawn;
    this.layer.show([...(now === null ? [] : [{ id: nameOf(now), opacity: OPACITY }]), { id: VEIL, opacity: 1 }]);
    if (now !== this.wanted || now === this.drawn) return;
    this.drawn = now;
    this.onShown(now);
    this.tell();
  }

  private pump(): void {
    const { plan, source } = this;
    if (!plan || !source) return;
    for (const [name, c] of [...this.coming]) if (c.plan !== plan) this.stop(name);
    const jobs = (this.moving ? this.next.slice(0, 1) : this.queue).map((t) => ({ name: nameOf(t), url: () => source.url(t, plan), paint: source.paint }));
    // The veil goes with the first frame.
    if (this.veil) jobs.splice(1, 0, { name: VEIL, url: () => this.veil!.url(plan), paint: () => undefined });
    for (const j of jobs) {
      if (this.coming.size >= AT_ONCE) return;
      if (this.has(j.name) || this.coming.has(j.name) || this.resting(j.name)) continue;
      const stop = new AbortController(), mine = { plan, stop };
      this.coming.set(j.name, mine);
      pixelsOf(j.url(), stop.signal).then((pixels) => {
        if (this.coming.get(j.name) !== mine) return;
        j.paint(pixels);
        if (!this.layer.put(j.name, { box: plan.box, pixels })) throw new Error('radar picture: no map to draw on');
        this.held.delete(j.name);
        this.held.set(j.name, plan);
        this.failed.delete(j.name);
      }).catch((err: unknown) => {
        if (this.coming.get(j.name) !== mine) return;
        console.warn(String(err));
        this.failed.set(j.name, Date.now());
      }).finally(() => {
        if (this.coming.get(j.name) !== mine) return;
        this.coming.delete(j.name);
        this.trim();
        this.draw();
        this.pump();
        this.tell();
      });
    }
  }

  /** Lets go of the frames held longest that nobody asked for. */
  private trim(): void {
    const use = new Set([VEIL, ...this.queue.map(nameOf), ...(this.drawn === null ? [] : [nameOf(this.drawn)])]);
    for (const name of [...this.held.keys()]) {
      if (this.held.size <= KEEP) return;
      if (use.has(name)) continue;
      this.held.delete(name);
      this.layer.drop(name);
    }
  }
}
