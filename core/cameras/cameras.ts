// Cameras: live pictures of the weather and the road at a place. Pure
// functions, no UI, no provider. An adapter turns its source's list into these
// shapes; the overlay (app/cameras/cameras.ts) asks only for these.

/** One picture a camera site takes, looking one way. */
export interface CameraView {
  id: string;
  /** What it looks at, in the source's own words. */
  caption: string;
  /** Which way it looks, as the source gives it (N, NE, E…); empty when it does not say. */
  orientation: string;
  /**
   * The newest picture's address. Where each picture has an address of its own
   * (the time is in it): the addresses to try at a moment, newest first.
   */
  imageUrl: string | ((now: Date) => string[]);
  /** Where the source shows this picture. */
  link: string;
  /** Whom the source thanks for this camera, word for word; empty when nobody. */
  credit: string;
}

/** A place with one camera or several, each looking its own way. */
export interface CameraSite {
  /** Unique across sources: "<source id>:<the source's own id>". */
  id: string;
  name: string;
  sourceId: string;
  lat: number;
  lon: number;
  /** Metres above sea level, when the source gives it. */
  elevation: number | null;
  /** Whose camera it is, for the panel's caption. */
  owner: string;
  /** What its pictures say about their own time. */
  note: string;
  /** The source's credit line, as its licence asks. */
  attribution: string;
  /** The source allows its picture on another page when a tap on the picture opens the camera's own page. */
  pictureOpensSource?: boolean;
  views: CameraView[];
}

/** What a source's cameras mostly look at. The map gives room in this order: mountains are what the app is for. */
export type CameraSetting = 'mountain' | 'road' | 'town';
export const CAMERA_SETTINGS: readonly CameraSetting[] = ['mountain', 'road', 'town'];

const DIRECTIONS: Record<string, string> = {
  N: 'north', NE: 'northeast', E: 'east', SE: 'southeast', S: 'south', SW: 'southwest', W: 'west', NW: 'northwest',
};

/** The addresses to try for a view's newest picture, in order. */
export function pictureUrls(imageUrl: CameraView['imageUrl'], now: Date): string[] {
  return typeof imageUrl === 'string' ? [freshUrl(imageUrl, now)] : imageUrl(now);
}

/** "Looking north", or nothing when the source's direction is not one of the eight. */
export function looking(orientation: string): string {
  const d = DIRECTIONS[orientation.trim().toUpperCase()];
  return d ? `Looking ${d}` : '';
}

/**
 * A picture's address with the minute on it, so opening a camera again shows
 * its newest picture and not the browser's copy, and opening it twice in one
 * minute downloads it once. An address with a "t" of its own keeps it.
 */
export function freshUrl(imageUrl: string, now: Date): string {
  const u = new URL(imageUrl);
  u.searchParams.set(u.searchParams.has('t') ? 'at' : 't', String(Math.floor(now.getTime() / 60_000)));
  return u.href;
}
