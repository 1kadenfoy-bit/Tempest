// A tester's report (Kaden, Dec 31 2026: a temporary button for a friend "to
// report bugs and give feedback"): what it holds, and how places are kept out
// of it when the tester says so. No UI: app/feedback/ fills and sends it.

export type ReportKind = 'bug' | 'idea' | 'check' | 'recording';

export interface ReportNote { /** The dot's place on the picture, 0 to 1; missing: about the whole screen. */ x?: number; y?: number; text: string }

export interface Place {
  centre: [number, number];
  turn: number;
  pin: { lat: number; lng: number; name: string | null; height: number | null } | null;
}

export interface Report {
  version: 1;
  kind: ReportKind;
  sent: string;
  notes: ReportNote[];
  /** False: the tester left the place out; the picture, the map's position and the pin are not here. */
  withPlace: boolean;
  place?: Place;
  view: { layer: string; page: string; settings: Record<string, unknown>; model: string; time: string | null; zoom: number; tilt: number; said: string };
  app: { build: string; preview: string | null; units: string; theme: string };
  device: { userAgent: string; screen: string; installed: boolean; online: boolean; language: string };
  errors: string[];
  taps: string[];
}

export interface ReportFile { name: string; /** Base64. */ content: string }

/** What an error says, without addresses or coordinates: a place is sent only where the tester can see it. */
export function scrub(text: string): string {
  return text
    .replace(/\b(https?:\/\/[^/\s?#"')]+)[^\s"')]*/g, '$1/…')
    .replace(/-?\d{1,3}\.\d{2,}/g, '#')
    .slice(0, 400);
}

export function withoutPlace(r: Report): Report {
  const rest = { ...r, withPlace: false, notes: r.notes.map(({ text }) => ({ text })) };
  delete rest.place;
  return rest;
}

/** The report's folder in the private repository: by day, then time, with a few random letters so two never meet. */
export function reportFolder(kind: ReportKind, at: Date, random: string): string {
  const s = at.toISOString();
  return `reports/${s.slice(0, 10)}/${s.slice(11, 19).replace(/:/g, '')}-${kind}-${random}`;
}

export interface TesterLink { key: string; until: string }

const KEY = /^(?:github_pat_|ghp_)[A-Za-z0-9_]{20,}$/;
export const isKey = (x: string) => KEY.test(x);

/** What the private link carries after its #: the key and the day it ends. Kept there because a browser never sends that part to a server. */
export const linkHash = (t: TesterLink): string => `#tester=${t.key}.${t.until}`;

/** Reads a tester link, or only the part after its #; null when it is neither. */
export function readLink(text: string): TesterLink | null {
  const m = /#tester=([A-Za-z0-9_]+)\.(\d{4}-\d{2}-\d{2})\s*$/.exec(text.trim());
  return m && isKey(m[1]!) ? { key: m[1]!, until: m[2]! } : null;
}

/** The link works through the end of its last day (UTC). */
export const linkWorks = (t: TesterLink, now: Date): boolean => now.toISOString().slice(0, 10) <= t.until;

/** Days a new link lasts. */
export const LINK_DAYS = 60;
export const linkEnd = (now: Date): string => new Date(now.getTime() + LINK_DAYS * 86_400_000).toISOString().slice(0, 10);

/** The most reports a phone sends in a day, and the most one may weigh (base64 characters). */
export const MOST_A_DAY = 40;
export const MOST_SIZE = 8_000_000;
