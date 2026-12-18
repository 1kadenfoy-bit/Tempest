// Adapter: fatal avalanche incidents of the current season, as Avalanche
// Canada's map shows them (its "Fatal recreational accidents" layer).
//
// Checked Dec 18, 2026:
// - GET https://incidents-api.avalanche.ca/v1/public/en/incidents/current-season
//   answers a list (1 so far this season, Mt. Alberta, Dec 6), no key. The map
//   reads the same list; its panel shows location and province, date and time,
//   activity and number of fatalities, the photos, the description (HTML), then
//   problem type, avalanche size, start zone aspect, people involved and
//   mountain range, and a "View Full Report" link to
//   https://incidents.avalanche.ca/incident/<id>.
// - Text fields come per language ({ en, fr }); codes such as "Wind_Slab" and
//   "Not_Rated" are written with underscores for spaces.
// - Photos (attachments[]) are on res.cloudinary.com (avcan-incidents), with
//   a caption, a source and alt text.
import type { FieldReport } from '../../core/avalanche/danger';
import { arr, obj, str } from '../read-json';
import { CANADA } from '../../core/sources/areas';

export const source = {
  id: 'avalanche-canada-incidents',
  name: 'Fatal avalanche incidents',
  publisher: 'Avalanche Canada',
  provides: 'This season’s fatal avalanche incidents, with Avalanche Canada’s description and photos',
  baseUrl: 'https://incidents-api.avalanche.ca/v1/public',
  licence: 'Public API (no licence stated); © Avalanche Canada and the photos’ sources',
  terms: 'An undocumented endpoint used by Avalanche Canada’s map, subject to change. Shown as written.',
  attribution: 'Fatal avalanche incidents from Avalanche Canada’s incident database',
  link: 'https://incidents.avalanche.ca',
  kind: 'field-reports',
  variables: ['fatal incidents'],
  area: CANADA,
  time: { kind: 'observed', pastHours: 365 * 24 },
  gridKm: null,
  offline: false,
} as const;

export const incidentsUrl = (lang = 'en') => `${source.baseUrl}/${lang}/incidents/current-season`;
export const incidentPage = (id: string) => `https://incidents.avalanche.ca/incident/${encodeURIComponent(id)}`;

/** A text field in English ({ en, fr }), or a plain string. */
const text = (v: unknown) => (typeof v === 'string' ? v : str(obj(v).en)).trim();
/** A code as words: "Wind_Slab" → "Wind Slab". */
const words = (v: unknown) => (typeof v === 'number' ? String(v) : str(v)).replace(/_/g, ' ').trim();
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One incident as published; null without an id, a place or a date. */
export function parseIncident(json: unknown): FieldReport | null {
  const r = obj(json);
  const id = typeof r.id === 'number' ? String(r.id) : str(r.id);
  const lat = Number(r.latitude), lon = Number(r.longitude);
  const day = str(r.date).slice(0, 10);
  if (!id || !Number.isFinite(lat) || !Number.isFinite(lon) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const time = /^\d{2}:\d{2}/.test(str(r.time)) ? str(r.time).slice(0, 5) : '';
  const place = text(r.location);
  const province = str(r.province).trim();
  const fatalities = count(r.numberFatalities);
  const involved = count(r.numberInvolved);
  const facts = [
    { label: 'Problem type', value: words(r.avProbType) },
    { label: 'Avalanche size', value: words(r.avSize) },
    { label: 'Start zone aspect', value: words(r.startZoneAspect) },
    { label: 'People involved', value: involved === null ? '' : String(involved) },
    { label: 'Mountain range', value: words(r.mountainRange) },
  ].filter((f) => f.value);
  const photos = arr(r.attachments).map(obj)
    .filter((a) => str(a.type).startsWith('image/') || /\.(jpe?g|png|gif|webp)$/i.test(str(a.publicUrl)))
    .filter((a) => str(a.publicUrl).startsWith('https://'))
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  return {
    id: `incident-${id}`,
    kind: 'incident',
    title: [place, province].filter(Boolean).join(', ') || 'Fatal avalanche incident',
    date: day,
    // The day and time as written (local to the place); only used to sort.
    submitted: new Date(`${day}T${time || '12:00'}:00Z`),
    time: time || undefined,
    author: null,
    lat,
    lon,
    region: text(r.locationDescription) || null,
    activities: [words(r.groupActivity)].filter(Boolean),
    fatalities: fatalities ?? undefined,
    text: '',
    html: text(r.incidentDescription) || text(r.incidentLede),
    facts,
    sawAvalanche: null,
    instability: [],
    images: photos.map((a) => ({ url: str(a.publicUrl), width: 0, height: 0 })),
    link: incidentPage(id),
  };
}

/** This season's incidents, newest first. */
export function parseIncidents(json: unknown): FieldReport[] {
  return arr(json).map(parseIncident).filter((r): r is FieldReport => r !== null)
    .sort((a, b) => b.submitted.getTime() - a.submitted.getTime());
}
