import { describe, expect, it } from 'vitest';
import { webLink } from './read-json';
import { parsePoints } from './bc-wildfire/fires';
import { parseMapLayer } from './avalanche-org/forecasts';

const BAD = ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x', 'blob:https://x/1', '/relative', '', null, 7];

describe('a link from a source', () => {
  it('is kept unchanged when it is a web address', () => {
    for (const s of ['https://nwac.us/a?b=1&c=2#d', 'http://example.com/x']) expect(webLink(s)).toBe(s);
  });
  it('is dropped when it could run something, or is no address', () => {
    for (const s of BAD) expect(webLink(s), String(s)).toBe('');
  });
  it('is checked for wildfires and US avalanche zones', () => {
    const [fire] = parsePoints({ features: [{ properties: { FIRE_NUMBER: 'K1', LATITUDE: 49, LONGITUDE: -121, FIRE_URL: 'javascript:alert(1)' } }] });
    expect(fire!.url).toBe('');
    const { zones } = parseMapLayer({ features: [{ id: 1, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, properties: { center_id: 'X', link: 'javascript:alert(1)', center_link: 'javascript:alert(2)' } }] });
    expect([...zones.values()][0]).toMatchObject({ link: 'https://avalanche.org', centerLink: '' });
  });
});
