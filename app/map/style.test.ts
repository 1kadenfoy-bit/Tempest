// Area: maps
import { describe, expect, it } from 'vitest';
import { topoStyle } from './style';

describe('the base map', () => {
  it('changes colour at once, light to dark: the 3D ground is drawn once per change and would keep the first step of a fade', () => {
    expect(topoStyle({ type: 'vector' }, 'light').transition).toEqual({ duration: 0, delay: 0 });
  });
});
