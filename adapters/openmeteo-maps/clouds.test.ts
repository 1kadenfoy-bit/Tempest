import { describe, expect, it } from 'vitest';
import { VOCABULARY } from '../../core/vocabulary';
import { CLOUD_SUPPORT, CLOUD_VARIABLES, cloudGridVariables, hasCloudLayersOnGrid } from './clouds';

describe('cloud fields', () => {
  it('every cloud variable has a name, a unit in percent and a meaning', () => {
    for (const v of CLOUD_VARIABLES) {
      const entry = (VOCABULARY as Record<string, { unit: string; meaning: string }>)[v];
      expect(entry?.unit).toBe('%');
      expect(entry?.meaning.length).toBeGreaterThan(10);
    }
  });
  // Kaden, Dec 18 2026: HRDPS West added at his request. Its point API answers the total only (low,
  // mid and high come back empty), so it is the one model checked for the total alone at the pin.
  it('every model gives all four at the pin (HRDPS West the total only), and the total on the map', () => {
    for (const [id, support] of Object.entries(CLOUD_SUPPORT)) {
      expect(support.pin).toEqual(id === 'hrdps-west' ? ['cloud_cover'] : CLOUD_VARIABLES);
      expect(support.grid).toContain('cloud_cover');
    }
  });
  it('only ECMWF has low, mid and high cloud in its map files', () => {
    expect(hasCloudLayersOnGrid('ecmwf')).toBe(true);
    expect(hasCloudLayersOnGrid('hrdps')).toBe(false);
    expect(cloudGridVariables('rdps')).toEqual(['cloud_cover']);
  });
});
