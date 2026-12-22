// The areas sources declare, besides the model outlines the starter library
// gives (adapters/openmeteo-maps/catalogue.ts). Drawn by hand, simplified:
// - land borders (the 49th parallel, the Great Lakes, Maine, the Alaska
//   panhandle, the Rockies' divide) within about 20 km;
// - coasts run 20 to 50 km out to sea, so no shore falls outside.
// Enough to say which country's or province's data a place can have; not a
// map. Corners are [longitude, latitude].
import { union, type Area, type Ring } from './area';

/** The Alaska panhandle border, from the Yukon–BC–Alaska corner (60° N) south to Portland Canal. */
const PANHANDLE: Ring = [
  [-139.05, 60.0], [-137.53, 58.9], [-136.5, 59.45], [-135.5, 59.8], [-135.15, 59.62], [-134.4, 59.25],
  [-133.6, 58.75], [-133.25, 58.4], [-132.5, 57.6], [-131.85, 56.75], [-130.8, 56.3], [-130.0, 55.92],
  [-130.1, 55.25], [-130.6, 54.7],
];

/** BC's coast, offshore, from Dixon Entrance round Haida Gwaii and Vancouver Island to Juan de Fuca Strait. */
const BC_COAST: Ring = [
  [-133.3, 54.5], [-133.6, 53.9], [-133.2, 52.8], [-131.0, 51.6], [-129.0, 50.6], [-126.3, 49.0], [-125.2, 48.45],
];

/** Canada and the lower 48, west to east: Juan de Fuca Strait, the 49th parallel, the lakes, the St Lawrence, Maine. */
const CANADA_US: Ring = [
  [-124.75, 48.5], [-123.3, 48.25], [-123.15, 48.7], [-123.32, 49.0], [-95.15, 49.0], [-95.15, 49.38],
  [-94.7, 48.75], [-93.0, 48.62], [-92.0, 48.35], [-90.8, 48.2], [-89.6, 48.0], [-88.4, 48.3], [-86.0, 47.6],
  [-84.8, 46.7], [-84.4, 46.5], [-83.6, 46.0], [-83.0, 45.8], [-82.5, 45.3], [-82.3, 44.0], [-82.42, 43.0],
  [-82.5, 42.6], [-83.15, 42.0], [-82.7, 41.68], [-81.5, 42.0], [-79.8, 42.5], [-78.92, 42.85], [-79.05, 43.25],
  [-78.0, 43.6], [-76.9, 43.65], [-76.4, 44.1], [-75.9, 44.3], [-74.7, 45.0], [-71.5, 45.0], [-71.0, 45.3],
  [-70.25, 45.9], [-70.0, 46.7], [-69.2, 47.45], [-68.3, 47.3], [-67.8, 47.1], [-67.8, 45.7], [-67.4, 45.15],
  [-66.95, 44.8], [-67.1, 44.4],
];

/** BC's border with Alberta: the Rockies' divide from 49° N to 120° W, then 120° W north to 60° N. */
const BC_ALBERTA: Ring = [
  [-114.07, 49.0], [-114.7, 49.6], [-115.3, 50.6], [-116.3, 51.45], [-117.3, 52.15], [-118.2, 52.6],
  [-118.5, 52.9], [-119.5, 53.5], [-120.0, 53.8], [-120.0, 60.0],
];

const close = (ring: Ring): Ring => [...ring, ring[0]!];

export const BC: Area = {
  name: 'British Columbia',
  rings: [close([
    ...CANADA_US.slice(0, 4), ...BC_ALBERTA, ...PANHANDLE, ...BC_COAST,
  ])],
};

/** Alberta: BC's border, 60° N, 110° W and the 49th parallel. */
export const ALBERTA: Area = { name: 'Alberta', rings: [close([...BC_ALBERTA, [-110.0, 60.0], [-110.0, 49.0]])] };

export const CANADA: Area = {
  name: 'Canada',
  rings: [close([
    [-141.0, 69.65], [-141.0, 60.3], ...PANHANDLE, ...BC_COAST, ...CANADA_US,
    // Nova Scotia, Newfoundland and Labrador, offshore.
    [-66.2, 43.2], [-63.0, 43.3], [-59.5, 43.8], [-57.5, 45.7], [-53.0, 46.4], [-52.3, 47.5], [-53.0, 49.5],
    [-55.0, 51.5], [-55.3, 53.5], [-59.0, 55.5], [-61.5, 57.5], [-64.6, 60.4],
    // Baffin Island and Ellesmere, on the line halfway to Greenland.
    [-64.0, 62.0], [-62.5, 64.0], [-59.5, 66.5], [-63.5, 68.5], [-64.5, 70.5], [-68.5, 74.0], [-73.5, 76.0],
    [-74.0, 78.0], [-70.5, 79.5], [-66.0, 81.0], [-61.5, 82.0], [-60.0, 82.5], [-60.0, 84.0],
    // The Arctic Ocean, back to the Yukon–Alaska line.
    [-141.0, 84.0],
  ])],
};

/** The lower 48 states. */
const CONUS: Area = {
  name: 'The lower 48 states',
  rings: [close([
    ...CANADA_US,
    // The Atlantic coast, offshore.
    [-69.5, 42.0], [-71.5, 40.8], [-73.8, 39.5], [-75.4, 36.9], [-75.3, 35.2], [-80.5, 32.0], [-80.2, 28.5],
    [-79.9, 25.0], [-81.8, 24.4], [-82.9, 24.6],
    // The Gulf of Mexico.
    [-83.2, 27.5], [-84.0, 29.5], [-88.5, 29.9], [-89.4, 28.8], [-91.5, 29.2], [-94.0, 29.3], [-97.0, 27.0], [-97.15, 25.95],
    // Mexico, east to west.
    [-98.3, 26.1], [-99.5, 27.5], [-100.9, 29.0], [-101.4, 29.8], [-102.7, 29.75], [-103.1, 29.0], [-104.5, 29.6],
    [-104.9, 30.6], [-106.5, 31.78], [-108.2, 31.78], [-108.2, 31.33], [-111.07, 31.33], [-114.8, 32.5], [-117.1, 32.72],
    // The Pacific coast, offshore.
    [-117.8, 32.4], [-119.6, 33.2], [-120.8, 34.4], [-122.2, 36.5], [-123.3, 38.0], [-124.6, 40.4], [-124.8, 43.0],
    [-124.4, 46.0], [-125.0, 48.4],
  ])],
};

const ALASKA: Area = {
  name: 'Alaska',
  rings: [
    close([
      [-141.0, 69.65], [-141.0, 60.3], ...PANHANDLE, [-133.3, 54.5], [-134.5, 55.5], [-136.5, 57.0], [-139.0, 59.0],
      [-144.0, 59.6], [-148.0, 59.0], [-152.5, 56.5], [-157.0, 55.0], [-162.0, 54.0], [-166.5, 53.3], [-172.0, 52.0],
      [-180.0, 51.3], [-180.0, 56.0], [-171.5, 57.0], [-172.5, 63.5], [-168.97, 65.8], [-169.0, 68.9], [-166.0, 69.5],
      [-161.0, 71.0], [-156.5, 71.6], [-150.0, 71.0],
    ]),
    // The western Aleutians, past the 180° line.
    close([[172.0, 52.2], [180.0, 51.3], [180.0, 53.2], [172.0, 53.3]]),
  ],
};

const HAWAII: Area = { name: 'Hawaii', rings: [close([[-160.6, 18.7], [-154.6, 18.7], [-154.6, 22.4], [-160.6, 22.4]])] };

/** North America, Hawaii and the Caribbean's north: the stations the helper keeps from NOAA's file. */
export const NORTH_AMERICA: Area = { name: 'North America', rings: [close([[-180, 14], [-180, 84], [-50, 84], [-50, 14]])] };

export const US: Area = union('The United States', CONUS, ALASKA, HAWAII);

export const CANADA_AND_US: Area = union('Canada and the United States', CANADA, US);

/** Switzerland, within about 15 km. */
export const SWITZERLAND: Area = {
  name: 'Switzerland',
  rings: [close([
    [5.9, 46.1], [6.1, 46.55], [6.9, 47.45], [7.6, 47.65], [8.55, 47.85], [9.6, 47.6], [9.7, 47.05], [10.5, 46.98],
    [10.55, 46.5], [10.1, 46.2], [9.4, 46.25], [9.05, 45.8], [8.4, 46.05], [7.9, 45.88], [7.0, 45.82],
  ])],
};

/** Austria, within about 15 km. */
export const AUSTRIA: Area = {
  name: 'Austria',
  rings: [close([
    [9.5, 47.2], [9.65, 47.65], [10.4, 47.65], [11.0, 47.45], [12.2, 47.8], [12.95, 47.85], [12.7, 48.15], [13.75, 48.65],
    [14.7, 48.7], [15.0, 49.08], [16.95, 48.8], [17.2, 48.0], [16.5, 47.35], [16.1, 46.8], [14.6, 46.35], [12.7, 46.6],
    [12.1, 46.95], [11.0, 46.7], [10.4, 46.8],
  ])],
};

/** Ontario: Manitoba's border, Hudson and James Bays' shore, the Ottawa River, then the lakes and the 49th parallel back west. */
export const ONTARIO: Area = {
  name: 'Ontario',
  rings: [close([
    [-95.15, 49.0], [-95.15, 52.84], [-89.0, 57.1], [-82.0, 55.5], [-81.0, 53.0], [-79.52, 51.5], [-79.52, 47.5],
    [-78.5, 46.3], [-76.5, 45.9], [-75.5, 45.65], [-74.3, 45.7], ...CANADA_US.slice(5, 32).reverse(),
  ])],
};

/** Quebec: Ontario's border and Hudson Bay's shore in the west, Hudson Strait, Labrador and the Gulf, then the US border. */
export const QUEBEC: Area = {
  name: 'Quebec',
  rings: [close([
    [-74.3, 45.7], [-75.5, 45.65], [-76.5, 45.9], [-78.5, 46.3], [-79.52, 47.5], [-79.52, 51.5], [-79.5, 54.5], [-77.5, 56.0],
    [-77.0, 57.5], [-79.0, 59.0], [-78.0, 62.6], [-73.0, 62.5], [-69.5, 61.2], [-64.6, 60.4], [-67.5, 55.0], [-67.0, 52.0], [-57.1, 51.4],
    [-59.5, 48.5], [-61.0, 47.0], [-64.0, 47.9], [-66.5, 47.9], [-69.1, 47.4], ...CANADA_US.slice(33, 42).reverse(),
  ])],
};

/** Manitoba: between Saskatchewan's border and Ontario's, from the 49th parallel to 60° N. */
export const MANITOBA: Area = {
  name: 'Manitoba',
  rings: [close([[-101.4, 49.0], [-102.0, 60.0], [-94.0, 60.0], [-91.5, 57.5], [-89.0, 57.1], [-95.15, 52.84], [-95.15, 49.0]])],
};

/** New Brunswick, Nova Scotia, PEI, and Newfoundland and Labrador, with the water between them. */
export const ATLANTIC: Area = {
  name: 'Atlantic Canada',
  rings: [close([
    [-69.1, 47.4], [-67.8, 47.1], [-67.8, 45.7], [-67.4, 45.15], [-66.95, 44.8], [-66.2, 43.2], [-63.0, 43.3], [-59.5, 43.8],
    [-57.5, 45.7], [-53.0, 46.4], [-52.3, 47.5], [-53.0, 49.5], [-55.0, 51.5], [-55.3, 53.5], [-59.0, 55.5], [-61.5, 57.5],
    [-64.6, 60.4], [-67.5, 55.0], [-67.0, 52.0], [-57.1, 51.4], [-59.5, 48.5], [-64.0, 48.2],
  ])],
};

/** Saskatchewan. */
export const SASKATCHEWAN: Area = { name: 'Saskatchewan', rings: [close([[-110.0, 49.0], [-110.0, 60.0], [-102.0, 60.0], [-101.4, 49.0]])] };

/** Yukon and the Northwest Territories, to the Arctic coast. */
export const YUKON_NWT: Area = {
  name: 'Yukon and the Northwest Territories',
  rings: [close([[-141.0, 69.9], [-141.0, 60.3], [-139.05, 60.0], [-102.0, 60.0], [-102.0, 64.2], [-111.0, 65.5], [-120.7, 68.0], [-120.7, 70.5], [-129.0, 70.8]])],
};

/** Japan, its islands from Yonaguni to Hokkaido, and the Ogasawara Islands. */
export const JAPAN: Area = {
  name: 'Japan',
  rings: [
    close([[122.5, 24.0], [127.0, 27.5], [128.5, 32.5], [129.0, 34.9], [132.5, 36.0], [135.5, 37.0], [138.5, 39.0], [139.0, 42.5], [140.8, 45.9], [142.5, 45.7], [146.2, 44.0], [146.2, 42.8], [142.5, 40.5], [142.0, 37.5], [141.2, 35.3], [140.3, 32.8], [135.0, 33.0], [131.5, 30.0], [129.0, 26.0], [125.5, 24.0]]),
    close([[141.0, 24.0], [141.0, 28.0], [143.0, 28.0], [143.0, 24.0]]),
  ],
};

/** Germany, within about 20 km. */
export const GERMANY: Area = {
  name: 'Germany',
  rings: [close([
    [7.5, 47.45], [8.6, 47.5], [9.6, 47.45], [10.5, 47.2], [12.2, 47.55], [13.1, 47.4], [13.1, 48.2], [13.95, 48.75], [12.2, 50.2], [15.1, 50.8], [14.9, 53.0],
    [14.6, 54.2], [13.5, 54.9], [11.0, 54.7], [8.2, 55.2], [6.4, 53.8], [6.9, 52.2], [5.8, 51.5], [6.0, 49.8], [6.3, 49.1], [8.0, 48.9],
  ])],
};

/** Italy, within about 30 km, with Sicily and Sardinia. */
export const ITALY: Area = {
  name: 'Italy',
  rings: [close([
    [7.4, 43.6], [6.5, 45.1], [6.8, 45.95], [7.9, 45.85], [8.4, 46.5], [9.3, 46.55], [10.4, 46.95], [12.2, 47.15], [13.8, 46.6], [13.95, 45.5], [13.0, 45.0],
    [12.8, 44.2], [14.3, 42.7], [16.5, 42.1], [18.8, 40.2], [18.2, 39.6], [17.0, 38.6], [15.5, 36.4], [12.0, 36.3], [11.9, 38.3], [14.5, 39.8], [10.0, 42.2], [9.95, 38.9], [8.0, 38.7], [7.9, 41.1], [9.6, 41.4], [9.6, 43.8],
  ])],
};

/** Slovenia, within about 10 km. */
export const SLOVENIA: Area = {
  name: 'Slovenia',
  rings: [close([[13.35, 45.45], [13.3, 46.45], [14.6, 46.55], [16.0, 47.0], [16.7, 46.5], [15.8, 45.75], [15.3, 45.35], [14.4, 45.4]])],
};

/** Tyrol, North and East. */
export const TYROL: Area = {
  name: 'Tyrol',
  rings: [close([[10.05, 46.85], [10.4, 47.7], [11.8, 47.65], [12.75, 47.75], [12.95, 46.9], [12.75, 46.6], [12.1, 46.9], [11.0, 46.7]])],
};
