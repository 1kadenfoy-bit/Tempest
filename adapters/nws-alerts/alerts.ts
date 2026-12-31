// Adapter: US National Weather Service watches, warnings, advisories and
// statements, from its public API.
//
// Checked Dec 30, 2026 (https://api.weather.gov, no key):
// - GET /alerts/active?point=lat,lon: GeoJSON, one feature per alert in force
//   at the point. Answers any page (Access-Control-Allow-Origin: *).
// - A point outside the US answers HTTP 400, "out of bounds". So the service
//   itself says which side of the border a pin is on.
// - Fields used: event ("Winter Storm Warning"), areaDesc, sent, expires (when
//   this message runs out), ends (when the event does; null for statements),
//   messageType (Alert, Update, Cancel), description and instruction (the full
//   message, its lines broken every 69 letters).
// - No colour level. The service has a map colour for each kind of alert, on a
//   page of its site and not in the answer: not shown yet.
// - Public domain (US government work).
import type { IssuedAlert } from '../../core/alerts/alerts';
import { US } from '../../core/sources/areas';
import { date, str } from '../read-json';

export const source = {
  id: 'nws-alerts',
  name: 'US weather alerts (National Weather Service)',
  /** Who issues the alerts, as the panel names them. */
  publisher: 'US National Weather Service',
  provides: 'Watches, warnings and advisories at the pin in the US, shown as issued',
  baseUrl: 'https://api.weather.gov/alerts/active',
  licence: 'US government work, public domain',
  attribution: 'Weather alerts from NOAA / National Weather Service',
  link: 'https://www.weather.gov/documentation/services-web-api',
  kind: 'alerts',
  variables: ['weather alerts'],
  area: US,
  time: { kind: 'issued' },
  gridKm: null,
  offline: false,
} as const;

export const alertsUrl = (lat: number, lon: number): string => `${source.baseUrl}?point=${lat.toFixed(4)},${lon.toFixed(4)}`;

/** The service's page for a point: its forecast, under the alerts in force there. */
export const alertsPage = (lat: number, lon: number): string => `https://forecast.weather.gov/MapClick.php?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;

/** The message with its lines joined back into paragraphs; every word stays. */
export const joinLines = (text: string): string => text.replace(/([^\n])\n(?![\n*])/g, '$1 ').trim();

const STATUS: Record<string, string> = { Alert: 'issued', Update: 'updated', Cancel: 'cancelled' };

/** The alerts in an answer, as issued. Alerts missing their times or name are skipped, tests and drills too. */
export function parseAlerts(json: unknown, lat: number, lon: number): IssuedAlert[] {
  const features = (json as { features?: { properties?: Record<string, unknown> }[] })?.features;
  if (!Array.isArray(features)) return [];
  const out: IssuedAlert[] = [];
  for (const f of features) {
    const p = f?.properties ?? {}, title = str(p.event), issued = date(p.sent), runsOut = date(p.expires), ends = date(p.ends);
    if (!title || !issued || !runsOut || str(p.status) !== 'Actual') continue;
    const id = str(p.id) || `${title}-${issued.getTime()}`, status = str(p.messageType);
    out.push({
      id, alertId: id,
      // "Winter Storm Warning": the last word is what it is.
      type: title.split(' ').at(-1)!.toLowerCase(),
      title, area: str(p.areaDesc), colour: null, status: STATUS[status] ?? status.toLowerCase(),
      // The event's own end where it has one: the message before it only runs out so that a newer one follows.
      issued, expires: ends && ends > runsOut ? ends : runsOut,
      province: '',
      text: [str(p.description), str(p.instruction)].filter(Boolean).map(joinLines).join('\n\n'),
      link: alertsPage(lat, lon),
    });
  }
  return out;
}

/** Alerts at the point, or null where the service says the point is not in the US. Throws when it cannot be reached or answers with an error. */
export async function fetchAlerts(lat: number, lon: number, fetchFn: typeof fetch = fetch): Promise<IssuedAlert[] | null> {
  const res = await fetchFn(alertsUrl(lat, lon));
  if (res.status === 400 && (await res.text()).includes('out of bounds')) return null;
  if (!res.ok) throw new Error(`US alerts: HTTP ${res.status}`);
  return parseAlerts(await res.json(), lat, lon);
}
