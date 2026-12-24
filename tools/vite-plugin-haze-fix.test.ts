// The map library's haze fix (tools/vite-plugin-haze-fix.ts) applies to the installed version, once.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fixHaze } from './vite-plugin-haze-fix.ts';

describe('MapLibre haze fix', () => {
  it('applies to the installed library: the haze starts before it ends, the depth is divided at each pixel, and never past full haze', () => {
    const file = fileURLToPath(new URL('../node_modules/maplibre-gl/dist/maplibre-gl.mjs', import.meta.url));
    const fixed = fixHaze(readFileSync(file, 'utf8'));
    expect(fixed).toContain('Math.min(o,this._farZ*.6),this._farZ)');
    expect(fixed).toContain('v_fog_pos=pos.zw;}');
    expect(fixed).toContain('min(v_fog_pos.x/v_fog_pos.y*0.5+0.5,1.0)');
    expect(fixed).not.toContain('v_fog_depth=pos.z/pos.w');
  });

  it('stops the build when the library text changes', () => {
    expect(() => fixHaze('something else')).toThrow(/maplibre-gl changed/);
  });
});
