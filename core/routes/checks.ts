// "Check first" on a trip's page (Routes): the few things about the day worth
// a look before leaving, each from data the app holds. Avalanche danger is
// passed on as issued, with no mark of the app's own. No UI.
import { formatClock, formatDuration, formatMm, formatSpeed } from '../units/format';
import { GUST_WATCH, RAIN_ON_SNOW_MM } from './weather';

/** 'fine' and 'look' are the app's; 'issued' is someone else's rating, shown as it is. */
export interface Check { id: string; mark: 'fine' | 'look' | 'issued'; title: string; note: string; colour?: string }

export interface CheckInput {
  /** Hours of light left when the walk ends, negative after dark; null where the light does not go that day. */
  light: number | null;
  lastLight: Date | null;
  gust: { kmh: number; t: Date } | null;
  rainMm: number;
  /** The model has snow lying at the high point. */
  snowLying: boolean;
  /** The rating at the high point as issued ("Considerable"), who issued it, and its colour; null where nobody rates this place. */
  avalanche: { rating: string; note: string; colour: string } | null;
  /** The walk needs a permit, a ticket or a booking, as far as the app knows. */
  permit: boolean;
  /** Weather alerts in force there now, in words; null when there are none or it is not known. */
  alerts: string | null;
}

/** Less light than this left at the end is worth a look (hours). */
const LIGHT_MARGIN = 1;

export function checksFor(x: CheckInput): Check[] {
  const out: Check[] = [];
  if (x.permit) out.push({ id: 'permit', mark: 'look', title: 'Permit or booking', note: 'See “About this hike”' });
  if (x.light !== null && x.lastLight) {
    const span = formatDuration(Math.abs(x.light));
    const even = Math.abs(x.light) < 1 / 24;
    out.push({ id: 'light', mark: x.light >= LIGHT_MARGIN ? 'fine' : 'look', title: even ? 'Back as it gets dark' : x.light > 0 ? `Back ${span} before dark` : `Back ${span} after dark`, note: `Last light ${formatClock(x.lastLight)}` });
  }
  if (x.avalanche) out.push({ id: 'avalanche', mark: 'issued', title: x.avalanche.rating, note: x.avalanche.note, colour: x.avalanche.colour });
  if (x.gust) out.push({ id: 'gust', mark: x.gust.kmh >= GUST_WATCH ? 'look' : 'fine', title: `Gusts to ${formatSpeed(x.gust.kmh)}`, note: `Strongest around ${formatClock(x.gust.t)}` });
  if (x.alerts) out.push({ id: 'alerts', mark: 'look', title: x.alerts, note: 'From the weather service, now' });
  if (Number.isFinite(x.rainMm) && x.rainMm >= 0.5) {
    const onSnow = x.snowLying && x.rainMm >= RAIN_ON_SNOW_MM;
    out.push({ id: 'rain', mark: onSnow ? 'look' : 'fine', title: `${formatMm(x.rainMm)} of rain`, note: onSnow ? 'On snow, while you walk' : 'While you walk' });
  }
  return out;
}
