// Area: weather
import { afterEach, expect, it } from 'vitest';
import { rating, setAvalancheData, setAvalanchePin, type Bulletin, type ForecastRegion } from '../../core/avalanche/danger';
import type { DetailContext } from '../contract';
import { peek, setAvalancheCursor, summary } from './index';

// Jan 1, 2027, a BC evening: today's ratings are from the bulletin issued the day before, yet the
// card gave them the newest bulletin's issue time and validity, which start tomorrow.
const region: ForecastRegion = { id: 'a', bbox: [-124, 49, -122, 50], geometry: { type: 'Polygon', coordinates: [[[-124, 49], [-122, 49], [-122, 50], [-124, 50], [-124, 49]]] } };
const bulletin = (date: string, level: string, issued: string, validUntil: string): Bulletin => ({
  id: date, areaId: 'a', title: 'x', owner: 'Avalanche Canada', forecaster: '', issued: new Date(issued), validUntil: new Date(validUntil), timeZone: 'America/Vancouver', url: '',
  highlights: '', confidence: null, summaries: [], problems: [], travelAdvice: [], notifications: [],
  days: [{ date, label: date, ratings: { alp: rating('high'), tln: rating(level), btl: rating('low') } }],
});
const newest = bulletin('2027-01-02', 'moderate', '2027-01-01T23:00:00Z', '2027-01-02T23:00:00Z'), before = bulletin('2027-01-01', 'considerable', '2026-12-31T23:00:00Z', '2027-01-01T23:00:00Z');
const pin = { series: null, elevation: null };
const at = (t: string) => ({ pin, cursor: new Date(t), now: new Date('2027-01-02T02:00:00Z'), settings: {} }) as unknown as DetailContext;
const note = (t: string) => { const c = peek(at(t)); return c?.kind === 'danger-table' ? c.note : ''; };

afterEach(() => { setAvalancheData(null); setAvalancheCursor(null); });

it('gives each day the times of the bulletin its ratings came from', () => {
  setAvalanchePin(-123, 49.5);
  setAvalancheData({ regions: [region], bulletins: new Map([['a', newest]]), fetchedAt: new Date(), source: 'x', archive: new Map([['2027-01-01', { regions: [region], bulletins: new Map([['a', before]]) }]]) });
  expect(note('2027-01-02T02:00:00Z')).toBe('Avalanche Canada · issued Thu Dec 31, 4 PM · valid to Fri Jan 1, 4 PM');
  expect(note('2027-01-02T19:00:00Z')).toBe('Avalanche Canada · issued Fri Jan 1, 4 PM · valid to Sat Jan 2, 4 PM');
  expect(summary(new Date('2027-01-02T02:00:00Z'), {})).toMatchObject({ lines: [expect.any(String), 'Issued Thu Dec 31, 4 PM'] });
});
