// Area: weather
import { afterEach, expect, it } from 'vitest';
import { airState, setAirState } from '../../core/air/state';
import { facts } from './index';

const NOW = new Date('2027-01-02T02:50:00Z');
afterEach(() => { setAirState({ aqhi: null, cursor: null }); });

// Whistler, Jan 1, 2027: the card's top said "AQHI 2" and the line under it "AQHI 1", measured.
it('says one air quality index for the hour that is now, the measured one, and the forecast for later hours', () => {
  const later = new Date('2027-01-02T08:00:00Z');
  setAirState({
    cursor: NOW,
    aqhi: {
      observed: { value: 1.2, time: new Date('2027-01-02T02:00:00Z'), timeText: '', km: 6 },
      forecast: { published: new Date('2027-01-02T00:00:00Z'), hours: [NOW, later].map((time) => ({ time, value: 2 })) },
    } as unknown as ReturnType<typeof airState>['aqhi'],
  });
  expect(facts(NOW)[0]).toEqual({ label: 'AQHI', value: '1 · Low risk' });
  setAirState({ cursor: later });
  expect(facts(NOW)[0]).toEqual({ label: 'AQHI', value: '2 · Low risk' });
});
