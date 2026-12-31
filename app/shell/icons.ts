// Icons from the v8 boards (24 px grid, stroked with currentColor).
const svg = (size: number, body: string, stroke = 1.8, fill = 'none') =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="${fill}" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const icons = {
  locate: svg(24, '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5"/>'),
  layers: svg(24, '<path d="m12 3.5 8 4.5-8 4.5-8-4.5 8-4.5z"/><path d="m4 12 8 4.5 8-4.5"/><path d="m4 16 8 4.5 8-4.5"/>'),
  layersPanel: svg(22, '<path d="m12 3.5 8 4.5-8 4.5-8-4.5 8-4.5z"/><path d="m4 12 8 4.5 8-4.5"/><path d="m4 16 8 4.5 8-4.5"/>'),
  // Reset to flat and north up: a compass needle, the north half in the accent (the always-3D mockup).
  compass: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 2.5 16 12H8z" style="fill:var(--accent)"/><path d="M8 12h8l-4 9.5z" fill="currentColor" opacity="0.6"/></svg>',
  // The always-3D mockup's icons (Dec 23 2026): the tab bar, the map's options, lists and steps.
  tabMap: svg(24, '<path d="M9 4 3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.500zM9 4v13.500M15 6.500V20"/>'),
  tabFind: svg(24, '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M7.8 17.2c3.200-1.200 1.200-4.700 4.200-5.700s1.800-3.600 4.200-4.700"/>'),
  options: svg(24, '<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.600"/><circle cx="8" cy="16" r="2.600"/>'),
  list: svg(22, '<path d="M8 6h13M8 12h13M8 18h13M3.500 6h.01M3.500 12h.01M3.500 18h.01"/>'),
  back: svg(24, '<path d="m15 5-7 7 7 7"/>', 2),
  forward: svg(18, '<path d="m9 5 7 7-7 7"/>', 2),
  plus: svg(20, '<path d="M12 5v14M5 12h14"/>', 2),
  minus: svg(20, '<path d="M5 12h14"/>', 2),
  look: svg(16, '<path d="M12 5v9M12 18.500v.01"/>', 2.6),
  bookmark: svg(22, '<path d="M6.5 4h11v16.5L12 16l-5.5 4.500z"/>'),
  pencil: svg(22, '<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>'),
  reverse: svg(18, '<path d="M7 4v15M3.500 7.500 7 4l3.500 3.500M17 20V5M13.500 16.500 17 20l3.500-3.500"/>', 2),
  hike: svg(24, '<circle cx="13" cy="4.500" r="1.700"/><path d="m8 21 2.500-6L9 11.500l1-4 3-.5 2 3.500 3 1M12.500 13.500l2.500 3 .5 4.500M9.500 8 7 10v3.500M18 9.500V21"/>'),
  lake: svg(24, '<path d="M3 9c2-1.600 4-1.600 6 0s4 1.600 6 0 4-1.600 6 0M3 14.500c2-1.600 4-1.600 6 0s4 1.600 6 0 4-1.600 6 0"/>'),
  falls: svg(24, '<path d="M3 5h5c2 0 2.500 1.500 2.500 3v7M13.500 15V8c0-1.500 1-3 3-3H21M7.500 10v5M16.500 10v5M4 19c1.600-1.300 3.200-1.300 4.800 0s3.200 1.300 4.800 0 3.200-1.300 4.800 0"/>'),
  view: svg(24, '<path d="M2.500 12S6 6 12 6s9.500 6 9.500 6S18 18 12 18s-9.500-6-9.500-6z"/><circle cx="12" cy="12" r="2.600"/>'),
  tent: svg(24, '<path d="M3 19.500 12 5l9 14.500zM12 5l1.500-2M12 5l-1.500-2M12 12l-4 7.500M12 12l4 7.500"/>'),
  close: svg(22, '<path d="M6 6l12 12M18 6 6 18"/>'),
  check: svg(16, '<path d="m5 12.5 4.5 4.5L19 7.5"/>', 2.4),
  play: svg(20, '<path d="M8 5.5v13l11-6.5-11-6.5z"/>', 0, 'currentColor'),
  pause: svg(20, '<path d="M8 5.5h3v13H8zM13 5.5h3v13h-3z"/>', 0, 'currentColor'),
  chevron: svg(16, '<path d="m6 9 6 6 6-6"/>', 2.2),
  chevronUp: svg(16, '<path d="m6 15 6-6 6 6"/>', 2.2),
  // Where the wind blows (rotated by the wind's direction); drawn, not a text arrow (Kaden, Dec 15 2026).
  'arrow-up': svg(14, '<path d="M12 20V5M6 11l6-6 6 6"/>', 2.4),
  gear: svg(20, '<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.2a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.2a2 2 0 0 1 1 1.7V20a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.2a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.2a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'),
  snowflake: svg(20, '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="m9.5 4.5 2.5 2 2.5-2M9.5 19.5l2.5-2 2.5 2"/>'),
  shift: svg(20, '<path d="M19 12a7 7 0 0 1-12 4.9M5 12a7 7 0 0 1 12-4.9"/><path d="M17 3.5v3.6h-3.6M7 20.5v-3.6h3.6"/>'),
  calm: svg(20, '<path d="M5 10c2-1.5 4-1.5 7 0s5 1.5 7 0M5 14.5c2-1.5 4-1.5 7 0s5 1.5 7 0"/>'),
  // The Notification Centre at rest; the warning triangle replaces it while an alert is in force.
  bell: svg(24, '<path d="M6 9.5a6 6 0 0 1 12 0c0 4.8 2 6.3 2 6.3H4s2-1.5 2-6.3z"/><path d="M10 19.2a2 2 0 0 0 4 0"/>'),
  // Something to mind: an alert in force, a cornice on the map.
  warning: svg(24, '<path d="M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17" r="0.6" fill="currentColor"/>'),
  gearLarge: svg(24, '<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.2a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.2a2 2 0 0 1 1 1.7V20a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.2a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.2a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'),
  // The layer menu's icons (Kaden approved Nov 21): one per condition layer, keyed by layer id.
  // The Map layer (Dec 3): the map panel's approved Terrain mountain.
  'layer-map': svg(28, '<path d="M2.5 19.5 9 8l4 6.5 2.5-4 6 9z"/><path d="M6.5 14.5c1.5-.8 2.5 1 4 .2"/>'),
  'layer-routes': svg(28, '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M7.8 17.2c3.2-1.2 1.2-4.7 4.2-5.7s1.8-3.6 4.2-4.7"/>'),
  'layer-precipitation': svg(28, '<path d="M7.5 14.5H7a3.5 3.5 0 0 1-.4-6.98 5.5 5.5 0 0 1 10.7-.9A3.9 3.9 0 0 1 17 14.5h-.5"/><path d="M8.5 17.5l-1 2.5M12.5 17.5l-1 2.5M16.5 17.5l-1 2.5"/>'),
  'layer-snow': svg(28, '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="m9.5 4.5 2.5 2 2.5-2M9.5 19.5l2.5-2 2.5 2M4 10.6l3-.6-.9-3M20 13.4l-3 .6.9 3M4 13.4l3 .6-.9 3M20 10.6l-3-.6.9-3"/>'),
  'layer-rivers': svg(28, '<path d="M9.5 3c2.5 3.2-4.5 5.3-2 9 2.2 3.3-1.8 5.3-3.2 9"/><path d="M14 3c1.8 3.4-3 5.2-.6 8.400C16 15 15.8 17.5 19.7 21"/><path d="M11.2 13.500c.7 1.5.5 2.6.1 3.700M13.3 17.800c.4.9.8 1.5 1.3 2.2"/>'),
  'layer-tide': svg(28, '<path d="M3 13c2.2-2 4 .6 6 0s3.8-2 6 0 4 .4 6-.6"/><path d="M3 17.5c2.2-2 4 .6 6 0s3.8-2 6 0 4 .4 6-.6"/><path d="M8.5 8.5v-5M6.3 5.6l2.2-2.2 2.2 2.2M15.5 3.4v5M13.3 6.3l2.2 2.2 2.2-2.2"/>'),
  'layer-waves': svg(28, '<path d="M2.5 14.5c2.6 0 3.2-5.8 7.8-5.8 3.6 0 5 2.6 4.3 4.6-.6 1.7-3 1.7-3.2.1"/><path d="M14.8 12.8c1.2 1.5 3 1.9 6.7 1.7"/><path d="M2.5 18.5c1.6 0 1.6-1.2 3.2-1.2s1.6 1.2 3.2 1.2 1.6-1.2 3.2-1.2 1.6 1.2 3.2 1.2 1.6-1.2 3.2-1.2 1.4 1.2 3 1.2"/>'),
  'layer-temperature': svg(28, '<path d="M10 14.2V5a2 2 0 0 1 4 0v9.2a4 4 0 1 1-4 0z"/><path d="M12 9.5v7"/><path d="M16.8 6h2M16.8 9h2"/><circle cx="12" cy="17.5" r="1.3" fill="currentColor"/>'),
  'layer-wind': svg(28, '<path d="M3.5 8.5h9.5a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3.5 12.5h14a2.5 2.5 0 1 1-2.5 2.5"/><path d="M3.5 16.5h6a2 2 0 1 1-2 2"/>'),
  'layer-clouds': svg(28, '<path d="M7.5 18.5a4 4 0 0 1-.6-7.95A6 6 0 0 1 18.2 9.4 4.6 4.6 0 0 1 17.5 18.5z"/>'),
  // See through the clouds: a cloud drawn in dashes over the ground's ridge.
  cloudThrough: svg(24, '<path d="M7 13.5a3.6 3.6 0 0 1-.5-7.1A5.4 5.4 0 0 1 16.7 5.3a4.1 4.1 0 0 1-.4 8.2z" stroke-dasharray="2.6 2.6"/><path d="M3 20.5 8.5 14l3.5 4 3-3.5 6 6"/>'),
  'layer-sun': svg(28, '<circle cx="12" cy="12" r="4"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>'),
  'layer-summary': svg(28, '<path d="M4 6.5h3M4 12h3M4 17.5h3"/><path d="M10 7.5v-2M12.5 7.5V4.5M15 7.5V6M17.5 7.5V3.8M20 7.5V5.5"/><path d="M10 13v-1.5M12.5 13v-3M15 13v-2M17.5 13v-1M20 13v-2.5"/><path d="M10 18.5V17M12.5 18.5v-2.5M15 18.5V15.5M17.5 18.5V16.5M20 18.5V15"/>'),
  'layer-radar': svg(28, '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l6-6"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>'),
  'layer-avalanche': svg(28, '<path d="M3 19.5 9.5 7.5l3.8 6.5 1.7-2.8 6 8.3H3z"/><path d="M7.4 11.6 9.5 10l1.9 1.4"/><circle cx="15.2" cy="8" r="0.9" fill="currentColor"/><circle cx="18.3" cy="10.3" r="0.9" fill="currentColor"/><circle cx="19.6" cy="6.6" r="0.9" fill="currentColor"/>'),
  'layer-air-quality': svg(28, '<path d="M3.5 12.5c2-2 3.5 2 5.5 0s3.5 2 5.5 0 3.5 2 5.5 0"/><path d="M3.5 17.5c2-2 3.5 2 5.5 0s3.5 2 5.5 0 3.5 2 5.5 0"/><circle cx="6" cy="7" r="1.1" fill="currentColor"/><circle cx="11" cy="5.2" r="1.1" fill="currentColor"/><circle cx="16" cy="7.4" r="1.1" fill="currentColor"/><circle cx="19.5" cy="5" r="1.1" fill="currentColor"/>'),
  // Settings window icons (Kaden, Nov 22).
  moon: svg(20, '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  sun: svg(20, '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>'),
  phone: svg(20, '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>'),
  download: svg(20, '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>'),
  degC: svg(20, '<circle cx="6" cy="6.5" r="1.6"/><path d="M19 9.5a5.5 5.5 0 1 0 0 8"/>'),
  degF: svg(20, '<circle cx="6" cy="6.5" r="1.6"/><path d="M18.5 8.5H12v10M12 13h5"/>'),
  // The map panel's button icons (Kaden approved Nov 22).
  mapFlat: svg(22, '<path d="M3 6.5 9 4.5l6 2 6-2v13l-6 2-6-2-6 2z"/><path d="M9 4.5v13M15 6.5v13"/>'),
  mapCube: svg(22, '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M12 12 20 7.5M12 12v9M12 12 4 7.5"/>'),
  mapTerrain: svg(22, '<path d="M2.5 19.5 9 8l4 6.5 2.5-4 6 9z"/><path d="M6.5 14.5c1.5-.8 2.5 1 4 .2"/>'),
  mapSatellite: svg(22, '<circle cx="11" cy="13" r="3.8"/><ellipse cx="11" cy="13" rx="9" ry="3.6" transform="rotate(-28 11 13)"/><circle cx="18.6" cy="6.4" r="1.3" fill="currentColor"/>'),
  mapTrails: svg(22, '<path d="M2.5 19.5 12 5l9.5 14.5z"/><path d="M12 5v14.5M9 19.5l3-5 3 5"/>'),
  mapPeaks: svg(22, '<path d="M3 19.5 10 8l4 6.5 2.5-3.5 4.5 8.5z"/><path d="M10 8V3.5l3.5 1.4L10 6.3"/>'),
  mapContours: svg(22, '<path d="M4 12.5c0-4 2.5-7.5 7.5-7.5 5.2 0 8.5 3 8.5 7 0 4.3-3.6 7-8.2 7-4.6 0-7.8-2.5-7.8-6.5z"/><path d="M8.5 12.5c0-2.2 1.4-4 3.4-4 2.2 0 3.7 1.5 3.7 3.5 0 2.2-1.7 3.6-3.8 3.6-2 0-3.3-1.4-3.3-3.1z"/>'),
  mapRoads: svg(22, '<path d="M6.5 21c0-5.5 11-4 11-10.5 0-3-2.3-5.6-5.8-7.5" stroke-dasharray="3 3"/><path d="M4.5 21c0-6.5 11-4.5 11-10.5" opacity="0"/>'),
  mapSki: svg(22, '<path d="M2.5 5.5 21.5 10"/><path d="M12 7.7v3.3"/><path d="M8.5 11h7v5.5h-7z"/><path d="M8.5 13.7h7"/>'),
  mapPark: svg(22, '<ellipse cx="12" cy="12" rx="9.5" ry="8" stroke-dasharray="3 2.6"/><path d="M12 7.2l3 4.3h-2l2.5 3.5h-7l2.5-3.5H9z"/><path d="M12 15v2"/>'),
  mapRegion: svg(22, '<path d="M4 7.5 11 4l9 3.5-1.2 8.8L11 20 4 16z" stroke-dasharray="3 2.6"/>'),
  mapCity: svg(22, '<path d="M4 20V9.5l5-3V20M9 20V4.5l6 2V20M15 20v-8.5l5 2V20M3 20h18"/>'),
  mapGauge: svg(22, '<path d="M8 3h5v13"/><path d="M8 3v13M8 6.500h2.500M8 10h2.5"/><path d="M3 17.500c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 4.5 0 3 1.5 4.5 0M3 21c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 4.5 0 3 1.5 4.5 0"/>'),
  mapStation: svg(22, '<path d="M12 21V9"/><path d="M9 21h6"/><rect x="9.5" y="13" width="5" height="4" rx="0.8"/><path d="M12 9 6 6.3M12 9l6-2.7M12 9V3.8"/><circle cx="5.2" cy="6" r="1.7"/><circle cx="18.8" cy="6" r="1.7"/><circle cx="12" cy="2.9" r="1.5"/>'),
  mapCamera: svg(22, '<path d="M4.5 7.5h3L9 5h6l1.5 2.5h3A1.5 1.5 0 0 1 21 9v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5V9a1.5 1.5 0 0 1 1.5-1.5z"/><circle cx="12" cy="13" r="3.4"/>'),
  mapWaves: svg(22, '<path d="M2.5 14.5c2.6 0 3.2-5.8 7.8-5.8 3.6 0 5 2.6 4.3 4.6-.6 1.7-3 1.7-3.2.1"/><path d="M14.8 12.8c1.2 1.5 3 1.9 6.7 1.7"/><path d="M2.5 18.5c1.6 0 1.6-1.2 3.2-1.2s1.6 1.2 3.2 1.2 1.6-1.2 3.2-1.2 1.6 1.2 3.2 1.2 1.6-1.2 3.2-1.2 1.6 1.2 3.2 1.2"/>'),
  mapRainSnow: svg(22, '<path d="M3 12.5h18" stroke-dasharray="3 2.6"/><path d="M16.5 2.8v7M13.9 4.3l5.2 3M19.1 4.3l-5.2 3"/><path d="M7.5 14.6c1.8 2 2.6 3.3 2.6 4.4a2.6 2.6 0 1 1-5.2 0c0-1.1.8-2.4 2.6-4.4z"/>'),
  mapFreezing: svg(22, '<path d="M3 15.5h18" stroke-dasharray="3 2.6"/><path d="M12 3.5v9M8.1 5.8l7.8 4.4M15.9 5.8l-7.8 4.4"/>'),
  mapDayNight: svg(22, '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor"/>'),
  mapBuildings: svg(22, '<path d="M5 20V9.5l5-2L15 9.5V20M15 20v-7.5l4-1.5V20M3 20h18M8 12.5h4M8 16h4"/>'),
  mapTree: svg(22, '<path d="M12 3.5 7.5 9.5h2L6 14.5h2.2L5 18.5h14l-3.2-4H18l-3.5-5h2zM12 18.5V21"/>'),
  mapCloud: svg(22, '<path d="M7.5 18.5a4 4 0 0 1-.6-7.95A6 6 0 0 1 18.2 9.4 4.6 4.6 0 0 1 17.5 18.5z"/>'),
  info: svg(20, '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r="0.6" fill="currentColor"/>'),
  'pin-small': svg(14, '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>', 2),
} as const;

export type IconName = keyof typeof icons;

/** Fill every element carrying data-icon="name". */
export function hydrateIcons(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
    const name = el.dataset.icon as IconName;
    if (icons[name]) el.innerHTML = icons[name];
  });
}
