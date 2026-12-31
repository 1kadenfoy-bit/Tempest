// Area: weather
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { HOUR, joinLine, type FlowForecast, type RiverGauge } from '../../core/rivers/gauges';
import { companions } from '../../core/rivers/network';
import { setRiversState, type RiverPin } from '../../core/rivers/state';
import type { Card, DetailContext, PinData } from '../contract';
import { rivers } from './index';

const { gauges } = JSON.parse(readFileSync('public/rivers/gauges.json', 'utf8')) as { gauges: RiverGauge[] };
const now = new Date('2026-12-26T18:00:00Z'), hour = now.getTime() / HOUR, FROM = hour - 72, hours = (n: number) => new Date(now.getTime() + n * HOUR);
const pin: PinData = { series: null, elevation: 0 }, index = (id: string) => gauges.findIndex((g) => g.id === id), squamish = index('08GA022');
// Every river at its middle day until now, then twice that.
const forecast = (g: RiverGauge): FlowForecast | null => { const q = g.pct?.[4]; return g.fc && q ? { issued: now.getTime(), from: hour - (hour % 3), step: 3, q: Array.from({ length: 80 }, (_, i) => q * Math.min(2, 1 + i / 8)), lo: new Array<number>(80).fill(q * 0.9), hi: new Array<number>(80).fill(q * 3) } : null; };
const lines = gauges.map((g) => joinLine(g, FROM, { from: FROM, level: new Array<number>(73).fill(2), flow: new Array<number | null>(73).fill(g.pct?.[4] ?? null) }, forecast(g)));
const ctx = (over: Partial<DetailContext> = {}): DetailContext => ({ pin, index: -1, cursor: now, start: hours(-6), end: hours(24), now, bands: { treeline: null, alpine: null } as never, settings: { shown: 'level' }, binHours: 3, ...over });
const card = <K extends Card['kind']>(kind: K) => rivers.details(ctx()).find((c) => c.kind === kind) as Extract<Card, { kind: K }> | undefined;
type State = Parameters<typeof setRiversState>[0];
const at = (p: RiverPin | null, more: State = {}) => setRiversState({ gauges, lines, near: companions(gauges), pin: p, feeds: new Map(), years: new Map(), read: now.getTime(), waiting: false, problem: null, cursor: now.getTime(), shown: 'level', ...more });
const onGauge = () => at({ lat: gauges[squamish]!.lat, lon: gauges[squamish]!.lon, gauge: squamish, reach: null, rapids: [] });
const between = (rapids: { km: number; name?: string }[] = []) => at({ lat: 52, lon: -125, gauge: null, reach: { area: 500, gauges: [{ index: squamish, share: 600 }, { index: index('08GA071'), share: 400 }] }, rapids });

const hero = () => rivers.hero!(pin, -1, {}), facts = () => rivers.facts!(pin, -1, now, now, {});

beforeEach(onGauge);

describe('the Rivers card at a gauge', () => {
  it('leads with the level, how that is for this river, and what comes', () => {
    const h = hero()!;
    expect([h.value, h.unit]).toEqual(['2.00', 'm']);
    expect(h.chip!.text).toBe('Usual for this river');
    const labels = facts().map((f) => f.label);
    expect(labels[0]).toBe('Flow');
    expect(labels).toContain('In 24 h');
  });
  it('draws the level as bars that rise with the forecast, and how high it could reach', () => {
    const b = rivers.bars!(pin, hours(-6), hours(24), 3, {})!;
    expect(b.bins.at(-1)!.hi).toBeGreaterThan(b.bins[0]!.hi);
    expect(b.bins.at(-1)!.ghost).toBeGreaterThan(b.bins.at(-1)!.hi);
    expect(b.caption).toContain('dashed: could reach');
  });
  it('names the rapids with their class at this flow (Kaden, Dec 26 2026: "It should say the what the rapids are!")', () => {
    const c = card('rapids')!;
    expect(c.list.map((r) => r.name)).toContain('Devil’s Elbow');
    expect(c.now!.text).toMatch(/^(Too low|Class (III|III–IV|IV))$/);
    expect(JSON.stringify(rivers.details(ctx())).toLowerCase()).not.toContain('rafting');
  });
});

describe('the past year at a gauge (Kaden, Dec 27 2026: "the trend of the river over the year but also what it’s been like on average")', () => {
  const today = Math.floor(now.getTime() / (24 * HOUR)), december = gauges[squamish]!.avg![11]!;
  const withYear = (flow: (number | null)[]) => at({ lat: 49.8, lon: -123.2, gauge: squamish, reach: null, rapids: [] }, { years: new Map([['08GA022', { from: today - flow.length + 1, flow }]]) });
  it('draws twelve months that end with this one, each with its average', () => {
    withYear(new Array<number>(367).fill(100));
    const c = card('year')!;
    expect([c.months[0]!.name, c.months[11]!.name]).toEqual(['January', 'December']);
    expect(c.months[11]!.average).toBe(december[0]);
    expect(c.line.length).toBeGreaterThan(355);
    expect(c.line.every((p, i) => p.x >= 0 && p.x <= 12 && (!i || p.x > c.line[i - 1]!.x))).toBe(true);
    expect(c.at!.x).toBeGreaterThan(11.7);
  });
  it('says how now compares with this month’s average, and over how many years', () => {
    const c = card('year')!, off = Math.round((gauges[squamish]!.pct![4]! / december[0]! - 1) * 100);
    expect(c.now!.text).toBe(`${off}% above average`);
    expect(c.now!.note).toMatch(new RegExp(`December average .+, ${december[1]} years$`));
  });
  it('without the past year’s file, keeps the averages and says so', () => {
    const c = card('year')!;
    expect(c.line).toEqual([]);
    expect(c.note).toContain('did not load');
  });
  it('days without a reading are left out', () => {
    withYear([100, null, 100, null]);
    expect(card('year')!.line.length).toBe(2);
  });
});

describe('the flow worked out from gauges on the same water (Kaden, Dec 27 2026)', () => {
  const elaho = index('08GA071'), on = (mean: number, joined: object = {}) => at({ lat: 50, lon: -123.4, gauge: null, rapids: [], reach: { area: 1000, gauges: [{ index: elaho, share: 1000 }], joined: { mean, below: { index: squamish, km: 14 }, above: [{ index: elaho, km: 9 }], beside: [], ...joined } } });
  it('looks different from a measurement: "~", "Estimate", and how far off it may be', () => {
    on((gauges[squamish]!.mean! + gauges[elaho]!.mean!) / 2);
    expect(hero()!.value).toMatch(/^~\d+$/);
    expect(hero()!.chip!.text).toMatch(/^Estimate · /);
    expect(rivers.readout(pin, -1, {})).toMatchObject({ note: 'estimate' });
    expect(facts()[0]).toMatchObject({ label: 'Likely' });
    expect(facts()[1]!.value).toMatch(/9.* up$/);
    const c = rivers.details(ctx()).find((x) => x.kind === 'shares' && x.title === 'Flow worked out from') as Extract<Card, { kind: 'shares' }>;
    expect(c.rows.map((r) => r.share)).toEqual(['Below', 'Above']);
    expect(c.note).toContain('typically');
  });
  it('too rough for one number, says high or low and gives a range', () => {
    on(0.5, { below: null, above: [] });
    expect(hero()!.value).toBe('Usual');
    expect(facts()[0]).toMatchObject({ label: 'Flow' });
  });
});

describe('the Rivers card without a gauge', () => {
  it('says high or low and that it is an estimate, never a level', () => {
    between();
    const h = hero()!;
    expect(h).toMatchObject({ value: 'Usual', unit: '' });
    expect(h.chip!.text).toBe('No gauge, estimate');
    expect(facts().map((f) => f.label)).toEqual(['Drains', 'Next 24 h']);
    expect(card('shares')!.rows.map((r) => r.share)).toEqual(['60%', '40%']);
  });
  it('lists the rapids nearby, and does not call an unknown class easy', () => {
    between([{ km: 1.2, name: 'Hell Hole' }, { km: 2 }]);
    const c = card('rapids')!;
    expect(c.list[0]!.name).toBe('Hell Hole');
    expect(c.list.every((r) => r.badge === null)).toBe(true);
    expect(c.note).toContain('does not mean easy');
  });
  it('away from any river, says so', () => {
    at({ lat: 52, lon: -125, gauge: null, reach: null, rapids: [] });
    expect(hero()!.value).toBe('No river');
    expect(rivers.readout(pin, -1, {}).value).toBe('No river here');
  });
  it('without readings, nothing is made up', () => {
    at({ lat: 52, lon: -125, gauge: squamish, reach: null, rapids: [] }, { lines: [], waiting: true });
    expect(rivers.bars!(pin, hours(-6), hours(24), 3, {})).toBeNull();
    expect(hero()?.value ?? '').not.toMatch(/\d/);
  });
  // North Vancouver, Dec 31 2026: the river at the pin was found before any gauge had answered, and the card broke.
  it.each(['level', 'change'] as const)('a river found before the readings waits for them, and says so if they never come (%s)', (shown) => {
    const river = { lat: 49.3445, lon: -123.0189, gauge: null, rapids: [], reach: { area: 40, gauges: [{ index: squamish, share: 1 }], joined: { mean: 3, below: { index: squamish, km: 4 }, above: [], beside: [] } } };
    at(river, { lines: [], waiting: true, shown });
    expect(hero()).toBeNull();
    expect(rivers.readout(pin, -1, {}).value).toBe('…');
    expect(facts().map((f) => f.label)).toEqual(['Drains']);
    expect(rivers.bars!(pin, hours(-6), hours(24), 3, {})).toBeNull();
    expect(rivers.details(ctx()).filter((c) => c.kind === 'status')).toMatchObject([{ text: 'Still loading.' }]);
    at(river, { lines: [], waiting: false, problem: 'The rivers’ readings did not come', shown });
    expect(hero()).toMatchObject({ value: '–', chip: { text: 'The rivers’ readings did not come' } });
    expect(rivers.details(ctx()).filter((c) => c.kind === 'status')).toMatchObject([{ text: 'The rivers’ readings did not come' }]);
  });
});
