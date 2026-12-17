import { afterEach, describe, expect, it } from 'vitest';
import { setUnitSystem } from '../../core/units/format';
import { pointText, radarBars, radarDetails, radarFacts, radarLayer, radarReadout, radarSummary, typeOf } from './index';
import type { DetailContext } from '../contract';

afterEach(() => setUnitSystem('metric'));

const frames = [new Date('2026-11-17T13:00:00Z'), new Date('2026-11-17T13:06:00Z'), new Date('2026-11-17T13:12:00Z')];
const base = { covered: true, detected: true, rate: null, unit: null, kind: null } as const;

describe('radar layer', () => {
  it('says what the frame shows at the pin, as the source gives it', () => {
    expect(pointText({ ...base, kind: 'Light rain' })).toBe('Light rain');
    expect(pointText({ ...base, rate: 0.93, unit: 'mm/h' })).toBe('0.9 mm/h rain');
    expect(pointText({ ...base, rate: 0.69, unit: 'cm/h' })).toBe('0.7 cm/h snow');
    expect(pointText({ ...base, detected: false })).toBe('Nothing seen');
    expect(pointText({ ...base, covered: false, detected: false })).toBe('Outside radar range');
    expect(pointText('offline')).toBe('Radar needs a connection');
    expect(pointText('error')).toBe('Radar not reachable');
    expect(pointText(null)).toBe('…');
    setUnitSystem('imperial');
    expect(pointText({ ...base, rate: 2.54, unit: 'cm/h' })).toBe('1.00 in/h snow');
  });

  it('names the frame and its age', () => {
    const r = radarReadout({ series: null, elevation: 0, radar: { frames, time: frames[1]!, point: { ...base, kind: 'Light snow' } } }, new Date('2026-11-17T13:24:00Z'));
    expect(r).toEqual({ value: 'Light snow', note: 'radar · 18 min ago' });
  });

  it('sums up the frames, and warns that radar misses mountain weather', () => {
    const pin = { series: null, elevation: 0, radar: { frames, time: frames[2]!, point: { ...base, covered: false, detected: false } } };
    expect(radarSummary(pin)).toMatchObject({ kind: 'whole', lines: ['3 frames · every 6 min'] });
    const ctx = { pin, cursor: frames[2]!, now: new Date('2026-11-17T13:20:00Z') } as unknown as DetailContext;
    const cards = radarDetails(ctx);
    // Round 5 card (Kaden, Dec 15 2026): what the frame shows is the big word in card down and the
    // frames' age sits beside it, so card up keeps only the notes. Kaden, Dec 15 2026 (Round 6 comment):
    // no "No elevation chart" note.
    expect(radarFacts(pin, ctx.now)).toEqual([{ label: 'This frame', value: expect.stringContaining('ago') }, { label: 'Frames', value: expect.stringMatching(/^3 since /) }]);
    expect(cards[0]).toMatchObject({ kind: 'status', text: 'The pin is outside radar range' });
    expect(cards.map((c) => c.kind)).toEqual(['status', 'status']);
  });

  it('draws one bar per frame at the pin, in Precipitation\'s colours (Kaden, Dec 15 2026)', () => {
    const pin = { series: null, elevation: 0, radar: { frames, time: frames[2]!, point: null, series: [
      { time: frames[0]!, point: { ...base, detected: false, amount: 0, amountUnit: 'mm/h' as const } },
      { time: frames[1]!, point: { ...base, kind: 'Light snow', amount: 1.2, amountUnit: 'mm/h' as const } },
      { time: frames[2]!, point: null },
    ] } };
    const b = radarBars(pin, new Date('2026-11-17T12:00:00Z'), new Date('2026-11-17T14:00:00Z'), 'type')!;
    expect(b.bins.map((x) => x.hi)).toEqual([0, 1.2, NaN]);
    expect(b.bins[1]!.label).toBe('1.2');
    expect(typeOf({ ...base, kind: 'Light snow' }, 'type')).toBe('snow');
    expect(typeOf({ ...base, kind: 'Freezing rain' }, 'type')).toBe('mixed');
    expect(b.caption).toContain('one radar frame (6 min)');
  });

  it('is online only and steps through its own frames', () => {
    const l = radarLayer(() => 'type');
    expect(l.saveNeeds).toEqual([]);
    expect(l.frames).toEqual({ windowHours: 3, loopHours: 1, stepMinutes: 6 });
    expect(l.settings.map((s) => s.key)).toEqual(['shown', 'coverage']);
  });
});
