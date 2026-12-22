// foto-webcam.eu's own cameras, on peaks, huts and in valleys of the Alps,
// from the camera helper's lists (./relay.ts).
//
// Its terms, read Dec 22, 2026 (www.foto-webcam.eu, "Einbinden"): a page may
// show its live pictures when a tap on one opens that camera's own page, the
// source is named with a link, and the picture is not cut or stretched. Hence
// `pictureOpensSource`.
import type { Area } from '../../core/sources/area';

export const source = {
  id: 'foto-webcam',
  name: 'foto-webcam.eu',
  kind: 'cameras',
  variables: ['mountain and weather pictures'],
  area: { name: 'The Alps and around', rings: [[[5, 43], [18, 43], [18, 55], [5, 55], [5, 43]]] } as Area,
  time: { kind: 'live' },
  gridKm: null,
  offline: false,
  publisher: 'the camera helper',
  owner: 'foto-webcam.eu',
  setting: 'mountain',
  pictureOpensSource: true,
  provides: 'Pictures from peaks, huts and valleys in Austria, Switzerland, Bavaria and South Tyrol',
  licence: '© foto-webcam.eu; pictures may be shown on another page when a tap opens the camera’s own page and the source is named',
  attribution: 'Picture from www.foto-webcam.eu',
  link: 'https://www.foto-webcam.eu/',
} as const;
