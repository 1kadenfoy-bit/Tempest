import { describe, expect, it } from 'vitest';
import { CAMERA_SETTINGS } from '../../core/cameras/cameras';
import { areaContains } from '../../core/sources/area';
import { fetchCell, fetchIndex, parseCell, parseIndex, settingOf, sources } from './relay';

// Rows as the helper wrote them on Dec 22, 2026.
const BRUNNEN = ['brunnen', 'foto-webcam', 'Brunnen', 46.99557, 8.59863, 438, '', 'https://www.foto-webcam.eu/webcam/brunnen/', [['https://www.foto-webcam.eu/webcam/brunnen/current/720.jpg', 'Vierwaldstättersee', 'S']]];
const VANTAGE = ['1107', 'wa-highways', 'I-90 at MP 138: Vantage Br. (View West)', 46.94793, -119.96093, null, '', '', [['https://images.wsdot.wa.gov/nc/090vc13766.jpg', '', 'W'], ['https://images.wsdot.wa.gov/nc/090vc13767.jpg', 'View East', 'E']]];

describe('copied cameras', () => {
  it('reads a place: its source’s name, credit and page, its pictures and which way they look', () => {
    const [b, v] = parseCell({ places: [BRUNNEN, VANTAGE] });
    expect(b).toMatchObject({ id: 'foto-webcam:brunnen', name: 'Brunnen', elevation: 438, owner: 'foto-webcam.eu', attribution: 'Picture from www.foto-webcam.eu', pictureOpensSource: true });
    expect(b!.views).toEqual([{ id: 'foto-webcam:brunnen:0', caption: 'Vierwaldstättersee', orientation: 'S', imageUrl: 'https://www.foto-webcam.eu/webcam/brunnen/current/720.jpg', link: 'https://www.foto-webcam.eu/webcam/brunnen/', credit: '' }]);
    expect(v).toMatchObject({ elevation: null, owner: 'WSDOT' });
    expect(v!.pictureOpensSource).toBeUndefined();
    // No page of its own: the source's.
    expect(v!.views.map((x) => x.link)).toEqual(Array(2).fill('https://wsdot.com/travel/real-time/map/'));
  });

  it('leaves out unknown sources, unsafe addresses and broken rows', () => {
    const bad = [...BRUNNEN.slice(0, 7), 'javascript:alert(1)', [['http://plain.example/a.jpg', '', '']]];
    expect(parseCell({ places: [['1', 'who', 'A', 1, 1, null, '', '', [['https://a.example/1.jpg', '', '']]], bad, null, 'x'] })).toEqual([]);
    expect(parseCell(null)).toEqual([]);
    expect([...parseIndex({ cells: ['5_45', 3] })]).toEqual(['5_45']);
  });

  it('has no cameras where the helper copied nothing, and says so when it cannot be reached', async () => {
    const answer = (status: number) => (() => Promise.resolve(new Response('{}', { status }))) as unknown as typeof fetch;
    expect((await fetchIndex(answer(404))).size).toBe(0);
    expect(await fetchCell('5_45', answer(404))).toEqual([]);
    await expect(fetchIndex(answer(500))).rejects.toThrow('500');
  });

  it('declares each source once, with a credit, a licence and a page', () => {
    expect(new Set(sources.map((s) => s.id)).size).toBe(sources.length);
    for (const s of sources) {
      expect(CAMERA_SETTINGS).toContain(settingOf(s.id));
      expect(s.link, s.id).toMatch(/^https:/);
      expect(`${s.attribution}${s.licence}`.length, s.id).toBeGreaterThan(20);
    }
    const inArea = (id: string, lon: number, lat: number) => areaContains(sources.find((s) => s.id === id)!.area, lon, lat);
    expect([inArea('foto-webcam', 11.0, 47.42), inArea('ca-highways', -120.33, 39.32), inArea('toronto', -79.38, 43.64), inArea('calgary', -114.07, 51.0)]).toEqual([true, true, true, true]);
  });
});
