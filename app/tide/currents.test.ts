// Area: weather
import { describe, expect, it } from 'vitest';
import { filesFor } from '../../adapters/openmeteo-maps/ocean';
import { forecastsFor } from './currents';

const ids = (box: [number, number, number, number]) => { const f = forecastsFor(box); return [...f.models.map((m) => m.id), ...(f.world ? ['world'] : [])]; };

describe('which forecasts of the currents a piece of the map takes', () => {
  it('the finest alone inside the Salish Sea, with CIOPS West beside it', () => {
    expect(ids([-124, 49, -123, 50])).toEqual(['salish']);
    expect(ids([-126, 48, -123, 50])).toEqual(['salish', 'west']);
  });
  it('every sea round Canada has one', () => {
    expect(ids([-134, 52, -131, 55])).toEqual(['west']);
    expect(ids([-64, 43, -60, 46])).toEqual(['east']);
    expect(ids([-90, 55, -80, 62])).toEqual(['arctic', 'world']);
    expect(ids([-140, 68, -120, 75])).toEqual(['arctic', 'world']);
  });
  it('the world’s speaks where ECCC has none', () => expect(ids([-30, 20, -20, 30])).toEqual(['world']));
});

it('two weeks at a place are one file, named by its run', () => {
  const run = new Date('2026-12-26T00:00:00Z'), f = filesFor('ocean_u_current', run, Date.parse('2026-12-25T10:00:00Z'), Date.parse('2027-01-04T23:00:00Z'));
  expect(f.urls.map((u) => u.split('/').at(-1))).toEqual(['chunk_1387.om?run=2026-12-26T00', 'chunk_1388.om?run=2026-12-26T00']);
  expect(new Date(f.from).toISOString()).toBe('2026-12-18T00:00:00.000Z');
});
