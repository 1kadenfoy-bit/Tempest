import { describe, expect, it } from 'vitest';
import { linkEnd, linkHash, linkWorks, readLink, reportFolder, scrub, withoutPlace, type Report } from './report';

const key = `github_pat_${'a1B2'.repeat(10)}`;

describe('a tester link', () => {
  it('reads back what it was made with, from the whole link or the end of it', () => {
    const t = { key, until: '2027-03-01' };
    expect(readLink(`https://example.org/Tempest/${linkHash(t)}`)).toEqual(t);
    expect(readLink(` ${linkHash(t)}\n`)).toEqual(t);
  });
  it('is nothing without a real key or an end date', () => {
    expect(readLink('#tester=hello.2027-03-01')).toBeNull();
    expect(readLink(`#tester=${key}`)).toBeNull();
    expect(readLink(key)).toBeNull();
  });
  it('works through its last day', () => {
    expect(linkWorks({ key, until: '2027-03-01' }, new Date('2027-03-01T23:00:00Z'))).toBe(true);
    expect(linkWorks({ key, until: '2027-03-01' }, new Date('2027-03-02T00:00:00Z'))).toBe(false);
    expect(linkEnd(new Date('2027-01-01T12:00:00Z'))).toBe('2027-03-02');
  });
});

describe('places', () => {
  it('are taken out of an error', () => {
    const said = scrub('Failed https://api.example.org/v1?latitude=49.3895&longitude=-122.948 near 49.3895, -122.9480');
    expect(said).toBe('Failed https://api.example.org/… near #, #');
  });
  it('leave the report with the switch off', () => {
    const r: Report = {
      version: 1, kind: 'bug', sent: '', withPlace: true, notes: [{ x: 0.5, y: 0.25, text: 'This number' }],
      place: { centre: [-122.95, 50.06], turn: 0, pin: { lat: 50.06, lng: -122.95, name: 'Whistler Peak', height: 2182 } },
      view: { layer: 'wind', page: 'map', settings: {}, model: 'chain', time: null, zoom: 11, tilt: 40, said: '' },
      app: { build: 'abc1234', preview: null, units: 'metric', theme: 'dark' },
      device: { userAgent: '', screen: '', installed: false, online: true, language: 'en' }, errors: [], taps: [],
    };
    const text = JSON.stringify(withoutPlace(r));
    expect(text).not.toMatch(/Whistler|122\.95|50\.06|"x"|centre/);
    expect(text).toContain('This number');
  });
});

it('a report has a folder of its own, by day', () => {
  expect(reportFolder('idea', new Date('2027-01-01T01:20:05Z'), 'k3f9')).toBe('reports/2027-01-01/012005-idea-k3f9');
});
