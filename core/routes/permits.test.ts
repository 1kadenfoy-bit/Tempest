// Area: maps
import { describe, expect, it } from 'vitest';
import { permitOn } from './permits';

describe('permits', () => {
  it('knows Half Dome, by the ground a hike crosses and not by its name', () => {
    expect(permitOn([[-119.545, 37.746], [-119.5332, 37.7461]])?.url).toContain('nps.gov/yose');
    // Between two points of a line, not only at them.
    expect(permitOn([[-119.55, 37.746], [-119.52, 37.746]])).not.toBeNull();
  });
  it('says nothing of a hike that stops short, or anywhere else', () => {
    expect(permitOn([[-119.558, 37.7325], [-119.545, 37.746]])).toBeNull();
    expect(permitOn([[-123.1, 49.95], [-123.05, 49.94]])).toBeNull();
    expect(permitOn([])).toBeNull();
  });
});
