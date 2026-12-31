// The fire services the Air quality layer reads, each for its own part of the
// world: what it is called, where it is asked, and how its answers are read.
import * as bc from '../../adapters/bc-wildfire/fires';
import * as us from '../../adapters/nifc-wildfire/fires';
import { placeDate, type Fire, type FirePerimeter } from '../../core/air/fires';
import type { Area } from '../../core/sources/area';

export interface FireService {
  id: string;
  /** As cards and panels say it in the middle of a sentence. */
  name: string;
  area: Area;
  attribution: string;
  terms: string;
  /** Its public map, for a fire that has no page of its own. */
  link: string;
  pointsUrl(now: Date): string;
  parsePoints(json: unknown): Fire[];
  perimetersUrl(ids: string[]): string;
  parsePerimeters(json: unknown): FirePerimeter[];
}

/** Fires declared out this many days back are still asked for (the cursor reaches 2 days back). */
const SINCE_DAYS = 3;

export const FIRE_SERVICES: readonly FireService[] = [
  { ...bc.source, id: 'bc', name: 'BC Wildfire Service', parsePoints: bc.parsePoints, perimetersUrl: bc.perimetersUrl, parsePerimeters: bc.parsePerimeters, pointsUrl: (now) => bc.pointsUrl(placeDate(new Date(now.getTime() - SINCE_DAYS * 86_400_000))) },
  { ...us.source, id: 'us', name: 'the National Interagency Fire Center', parsePoints: us.parsePoints, perimetersUrl: us.perimetersUrl, parsePerimeters: us.parsePerimeters, pointsUrl: us.pointsUrl },
];
