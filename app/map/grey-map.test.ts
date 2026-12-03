import { describe, expect, it } from 'vitest';
import { greyFor, greyOf, greyPaint, greyPixels, greyWater, parseColour, setMapLayer, greyMapOn, weatherCover } from './grey-map';

describe('the grey map', () => {
  it('is grey under every condition layer but Map (Maps rule 24)', () => {
    expect(greyFor('map')).toBe(false);
    for (const id of ['precipitation', 'temperature', 'wind', 'radar', 'avalanche', 'air-quality']) expect(greyFor(id)).toBe(true);
  });

  it('says when it turned grey or back, so the map is recoloured only then', () => {
    expect(setMapLayer('map')).toBe(false);
    expect(greyMapOn()).toBe(false);
    expect(setMapLayer('precipitation')).toBe(true);
    expect(greyMapOn()).toBe(true);
    expect(setMapLayer('temperature')).toBe(false);
    expect(setMapLayer('map')).toBe(true);
    expect(greyMapOn()).toBe(false);
  });

  it('reads the colours the map style uses', () => {
    expect(parseColour('#2B6CA3')).toEqual([43, 108, 163, 1]);
    expect(parseColour('#fff')).toEqual([255, 255, 255, 1]);
    expect(parseColour('rgba(58, 74, 130, 0.3)')).toEqual([58, 74, 130, 0.3]);
    expect(parseColour('rgb(10,20,30)')).toEqual([10, 20, 30, 1]);
    expect(parseColour('interpolate')).toBeNull();
    expect(parseColour('forest')).toBeNull();
  });

  it('takes the colour out and keeps the lightness and opacity', () => {
    expect(greyOf('#2E7D4A')).toBe('#696969');
    expect(greyOf('#FFFFFF')).toBe('#ffffff');
    expect(greyOf('rgba(58, 74, 130, 0.3)')).toBe('rgba(75, 75, 75, 0.3)');
    expect(greyOf('rgba(0, 0, 0, 0)')).toBe('rgba(0, 0, 0, 0)');
  });

  it('greys every colour in a paint, inside zoom curves and matches, and leaves the rest alone', () => {
    const paint = {
      'fill-color': ['match', ['get', 'kind'], ['wood', 'forest'], '#2E7D4A', 'rgba(0, 0, 0, 0)'],
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 9, 1],
      'line-color': '#B38E95',
    };
    expect(greyPaint(paint)).toEqual({
      'fill-color': ['match', ['get', 'kind'], ['wood', 'forest'], '#696969', 'rgba(0, 0, 0, 0)'],
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 9, 1],
      'line-color': greyOf('#B38E95'),
    });
  });

  it('keeps a little blue in the water (Maps rule 14), less than the clear blue of the Map layer', () => {
    const [r, , b] = parseColour(greyWater('#2B6CA3'))!;
    expect(b).toBeGreaterThan(r);
    expect(b - r).toBeLessThan(163 - 43);
  });

  it('greys an icon’s pixels and keeps their opacity', () => {
    expect([...greyPixels(new Uint8Array([46, 125, 74, 200]))]).toEqual([105, 105, 105, 200]);
  });

  it('keeps the glow softened under the layers that colour the whole map', () => {
    expect(weatherCover('temperature')).toBe(1);
    expect(weatherCover('precipitation')).toBeLessThan(1);
    expect(weatherCover('map')).toBe(0);
  });
});
