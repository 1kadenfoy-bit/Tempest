// Adapter: Mountain Conditions Reports (mountainconditions.ca), written by
// ACMG guides and other professionals, as Avalanche Canada's map shows them.
//
// Checked Dec 18, 2026:
// - GET https://api.avalanche.ca/mcr answers a list of the recent reports (8,
//   from Nov 19 to Dec 15), no key, Access-Control-Allow-Origin: *. Avalanche
//   Canada's map reads the same list and filters it by age on the phone.
// - Fields used: id, location ([lon, lat]), title, body (HTML), permalink (the
//   report on mountainconditions.ca), dates[] (ISO with the author's offset),
//   images[] (URLs on mountainconditions.ca, full size), location_desc,
//   groups[].name ("ACMG"), user.{name, certs}.
// - Not documented on Avalanche Canada's API page; may change without notice.
import type { FieldReport } from '../../core/avalanche/danger';
import { arr, obj, str } from '../read-json';
import { CANADA } from '../../core/sources/areas';
import { bcDate } from './min';

export const source = {
  id: 'avalanche-canada-mcr',
  name: 'Mountain Conditions Reports',
  publisher: 'Avalanche Canada · mountainconditions.ca',
  provides: 'Conditions reports by mountain guides and avalanche professionals, shown as written',
  baseUrl: 'https://api.avalanche.ca/mcr',
  licence: 'Public API (no licence stated); reports and photos belong to their authors',
  terms: 'An undocumented endpoint, subject to change without notice. Shown as written, online only.',
  attribution: 'Mountain Conditions Reports from mountainconditions.ca, by their authors, as shown on Avalanche Canada’s map',
  link: 'https://mountainconditions.ca',
  kind: 'field-reports',
  variables: ['conditions reports'],
  area: CANADA,
  time: { kind: 'observed', pastHours: 31 * 24 },
  gridKm: null,
  offline: false,
} as const;

export const mcrUrl = () => source.baseUrl;

/** HTML entities the service leaves in plain fields ("Ski &amp; Hiking Guide"). */
const plain = (s: string) => s.replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, '’').replace(/&quot;/g, '"').trim();

/** One report as published; null without an id, a place or a date. */
export function parseReport(json: unknown): FieldReport | null {
  const r = obj(json);
  const id = str(r.id) || (typeof r.id === 'number' ? String(r.id) : '');
  const [lon, lat] = arr(r.location).map(Number);
  const when = new Date(str(arr(r.dates)[0]));
  if (!id || !Number.isFinite(lat) || !Number.isFinite(lon) || Number.isNaN(when.getTime())) return null;
  const user = obj(r.user);
  const groups = arr(r.groups).map((g) => str(obj(g).name)).filter(Boolean);
  return {
    id: `mcr-${id}`,
    kind: 'mcr',
    title: plain(str(r.title)),
    date: bcDate(when),
    submitted: when,
    author: plain(str(user.name)) || null,
    credentials: [plain(str(user.certs)), ...groups].filter(Boolean).join(' · ') || undefined,
    lat: lat!,
    lon: lon!,
    region: plain(str(r.location_desc)) || null,
    activities: [],
    text: '',
    html: str(r.body),
    sawAvalanche: null,
    instability: [],
    images: arr(r.images).map(str).filter((u) => u.startsWith('https://')).map((url) => ({ url, width: 0, height: 0 })),
    link: str(r.permalink).startsWith('https://') ? str(r.permalink) : 'https://mountainconditions.ca',
  };
}

/** The reports of the last `days` days (by the day observed, BC time), newest first. */
export function parseReports(json: unknown, days: number, now: Date): FieldReport[] {
  const from = bcDate(new Date(now.getTime() - (Math.max(1, days) - 1) * 86_400_000));
  return arr(json).map(parseReport).filter((r): r is FieldReport => r !== null && r.date >= from)
    .sort((a, b) => b.submitted.getTime() - a.submitted.getTime());
}
