// "How it's calculated" for the Tides layer: what the app does, as the code
// does it (core/tide). Equations and symbols are LaTeX. Change this when the
// method changes.
import type { MethodPart } from '../contract';

const R = String.raw;

export const method: readonly MethodPart[] = [
  {
    title: 'Tide from the moon and the sun',
    equations: [R`h(t) = Z_0 + \sum_{i=1}^{40} f_i\,A_i \cos(\omega_i t + V_i + u_i - g_i)`],
    terms: [
      { symbol: 'Z_0', meaning: 'Middle level above the chart’s zero, about the lowest tides (m)' },
      { symbol: R`A_i,\ g_i`, meaning: 'Size and delay of each tide wave at this station, from past gauge readings' },
      { symbol: R`\omega_i`, meaning: 'Its speed, set by the orbits: 12.42 h for the moon, 12.00 h for the sun' },
      { symbol: R`f_i,\ u_i,\ V_i`, meaning: 'Where the moon is in its 18.6-year cycle, and at the start' },
    ],
    note: 'For the nearest of 5,690 tide stations, with up to 40 waves each. Checked at gauges round the Strait of Georgia and the mouth of the Fraser from November 26 to December 26 2026: typically 19 to 24 cm off, about 50 cm at the worst. What was left over was mostly weather.',
  },
  {
    title: 'Weather',
    equations: [R`H(t) = h(t) + s(t)`, R`s \approx \dfrac{1013 - p}{100} + s_{wind}`],
    terms: [
      { symbol: 's', meaning: 'Height the weather adds (m), from the storm surge forecast, read every 3 to 6 hours' },
      { symbol: 'p', meaning: 'Air pressure at sea level (hPa): 1 hPa lower lifts the sea about 1 cm' },
    ],
    note: 'The surge forecast has the pressure and the wind in it already. The second line shows why it changes.',
  },
  {
    title: 'On the open sea',
    when: 'more than 60 km from a tide station',
    equations: [R`H(t) = \eta(t) - \min \eta`],
    terms: [{ symbol: R`\eta`, meaning: 'Level of the sea in the world forecast (m), tide and weather together, one value every 8 km' }, { symbol: R`\min \eta`, meaning: 'Its lowest in the last 15 days and the days ahead' }],
    note: 'Compared with ECCC’s sea level forecast over one day, December 26 to 27 2026, at 11 places round Canada: 3 to 24 cm apart at nine, 60 cm in Foxe Basin and 1 m in Ungava Bay, where the tide swings 5 and 10 m. Not checked against gauges.',
  },
  {
    title: 'Up the Fraser and the Pitt',
    equations: [R`R(t) = \bar R + \sum_{k=0}^{12} a_k\,x(t-k) + \sum_{k=0}^{6} b_k\,x(t-2k)^2 + c\,\bar S + d\,\sigma_S`],
    terms: [
      { symbol: 'R', meaning: 'Level at a river gauge (m)' },
      { symbol: 'x', meaning: 'The sea at Steveston from its mean over 25 hours, k hours earlier' },
      { symbol: R`\bar S,\ \sigma_S`, meaning: 'That mean, and how much the sea swings' },
      { symbol: R`a_k,\ b_k,\ c,\ d`, meaning: 'Learned again from the gauge’s last 10 days, each time' },
    ],
    note: 'Tried on December 2026, 3 days ahead, with the sea’s level known: about 10 cm off at Port Mann and the Pitt River, 14 cm at Whonnock, 18 cm at Mission. A weather forecast that is wrong adds to that. A fast rise of the river itself is not foreseen.',
  },
  {
    title: 'Pitt Lake',
    when: 'an estimate',
    equations: [R`\dfrac{dL}{dt} = K\,\mathrm{sgn}(R - L)\sqrt{|R - L|}`],
    terms: [
      { symbol: 'L', meaning: 'Lake level' }, { symbol: 'R', meaning: 'Pitt River level at the gauge near Port Coquitlam' },
      { symbol: 'K', meaning: 'How easily water gets through, set so the lake swings about 1.2 m, as measured in the 1970s' },
    ],
    note: 'The lake fills while the river stands higher and drains while it stands lower. No gauge reads the lake, so this is not checked.',
  },
  {
    title: 'Height on the map',
    equations: [R`c(x) = F(x) + \dfrac{\sum_s (H_s - F_s)/(d_s^2 + 1)}{\sum_s 1/(d_s^2 + 1) + 1/45^2}`],
    terms: [
      { symbol: 'c', meaning: 'Height above or below that place’s own middle level (m)' },
      { symbol: 'F', meaning: 'The sea level forecast, one value every 15 km, tide and weather together' },
      { symbol: 'H_s,\\ F_s', meaning: 'Height worked out at a tide station, and the forecast there' },
      { symbol: 'd_s', meaning: 'Distance to the station (km); the nearest five count' },
    ],
    note: 'So the map and the card agree at the stations. Zoomed out it is the forecast alone; without a connection, the stations alone. The Fraser, the Pitt, Pitt Lake and Sechelt Inlet take their own levels.',
  },
  {
    title: 'Flow',
    equations: [R`v = 1.94\,\sqrt{u_e^2 + u_n^2}`],
    terms: [{ symbol: 'v', meaning: 'Speed of the water (knots)' }, { symbol: R`u_e,\ u_n`, meaning: 'Its parts towards the east and the north, half a metre deep (m/s)' }],
    note: 'From the finest forecast with water at the place: ECCC’s for the Salish Sea (500 m, experimental), off BC and Atlantic Canada (2 km), and in the Arctic and Hudson Bay (3 km, experimental), each 2 days ahead; the Mercator Ocean world forecast (8 km, 9 days) everywhere else and for the hours past them. The world one also counts what the waves push along. Where two take over from each other the number can jump. Passes narrower than a square run faster than it says.',
  },
];

export const sources: readonly string[] = [
  'Tide waves: TICON-4 (Hart-Davis, Dettmering and Seitz, 2025), CC BY 4.0, and NOAA; worked out with the Neaps tide predictor after the tables of the International Hydrographic Organization',
  'Sea level, storm surge and currents: ECCC GDSPS, CIOPS and CAPS',
  'World currents and the open sea’s level: Mercator Ocean (Copernicus Marine), through Open-Meteo',
  'River levels: Water Survey of Canada, provisional readings',
  'Pitt Lake’s swing: Ashley (1980)',
];
