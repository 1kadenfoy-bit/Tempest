// Adapter: the live cameras of BC's ski resorts, each shown as its own marker
// and opened in the app's camera panel (Kaden, Dec 22, 2026: "I want to have
// the normal camera window open that shows a preview of the exact camera you
// clicked").
//
// There is no list to fetch: the resorts name their cameras on their own
// camera pages, and this file holds what those pages said on Dec 22, 2026.
// Each picture is a still that the resort's page or its video service hands to
// any page, at an address that stays the same. It is loaded straight from
// there when its camera is opened; the app keeps no copy. These pictures belong
// to the resorts and are not open data, so each carries the resort's name and a
// link to its page.
//
// The stills, by host (all answered an <img> on another page that day):
//   player.brownrice.com/snapshot/<name>         Whistler Blackcomb; no time printed
//   relay.ozolio.com/pub.api?cmd=poster&oid=…    Revelstoke, Mount Washington, Grouse
//   g1.ipcamlive.com/player/snapshot.php?alias=… Sasquatch, Manning Park; 404 while a camera is off
//   www.panoramaresort.com/webcam-api/latest/…   Panorama; the numbers after the camera's are the size
//   and plain files: secure.skircr.com (Kicking Horse, Fernie, Kimberley), RED, SilverStar, Sun Peaks
//
// None sends Cross-Origin-Resource-Policy, so the dev and preview servers, whose
// isolation headers ask for it, show "No picture"; the published app has no such
// headers and shows them.
//
// Heights are the ones the resort gives, else null. The resorts do not publish
// where a camera stands: it is put at the lodge, lift or peak it is named for,
// checked against the terrain's height there. Good to about 100 m on most.
//
// Left out: Cypress (its players are YouTube's), Grouse's Peak, Gravity and
// Zips cameras (Skaping: the newest picture has no fixed address, and its
// player brings trackers), Seymour (its camera did not answer the check), Big
// White and Apex (no picture address found).
import type { CameraSite, CameraView } from '../../core/cameras/cameras';
import { BC } from '../../core/sources/areas';

export const source = {
  id: 'resort-cameras',
  name: 'Ski resort cameras',
  publisher: 'BC’s ski resorts',
  provides: 'Live pictures from the resorts’ own cameras',
  licence: 'Each resort’s own pictures, not open data: shown from the resort’s address, with its name and a link, and never stored',
  attribution: 'Pictures belong to the resort named with each camera',
  link: 'https://www.whistlerblackcomb.com/the-mountain/mountain-conditions/mountain-cams',
  kind: 'cameras',
  variables: ['camera pictures'],
  area: BC,
  time: { kind: 'live' },
  gridKm: null,
  offline: false,
} as const;

/** One picture: its address, and what it looks at where a place has several or the name does not say. */
type Picture = readonly [imageUrl: string, caption?: string];
/** A place with a camera: id, name, latitude, longitude, the resort's height for it, its pictures. */
type Place = readonly [id: string, name: string, lat: number, lon: number, elevation: number | null, ...pictures: Picture[]];

interface Resort {
  id: string;
  name: string;
  /** The resort's own camera page. */
  page: string;
  /** Whether its pictures have the time printed on them. */
  stamped: boolean;
  places: readonly Place[];
}

const brownrice = (name: string) => `https://player.brownrice.com/snapshot/${name}`;
const ozolio = (id: string) => `https://relay.ozolio.com/pub.api?cmd=poster&oid=${id}`;
const ipcamlive = (alias: string) => `https://g1.ipcamlive.com/player/snapshot.php?alias=${alias}`;
const rcr = (path: string) => `https://secure.skircr.com/cams/${path}.jpg`;
const red = (name: string) => `https://weather-redresort-com.b-cdn.net/cams/${name}700.jpg`;
const silverstar = (name: string) => `https://s3-us-west-2.amazonaws.com/skisilverstar.webcams/webcams/${name}.jpg`;
const sunPeaks = (name: string) => `https://www.sunpeaksresort.com/sites/default/files/spr_website_data/webcams/${encodeURIComponent(name)}.jpg`;
const panorama = (camera: number) => `https://www.panoramaresort.com/webcam-api/latest/${camera}/1200/720`;

const RESORTS: readonly Resort[] = [
  {
    id: 'whistler-blackcomb', name: 'Whistler Blackcomb', stamped: false,
    page: 'https://www.whistlerblackcomb.com/the-mountain/mountain-conditions/mountain-cams',
    places: [
      ['peak', 'Whistler Peak', 50.0591, -122.9576, 2182, [brownrice('whistlerpeak')]],
      ['roundhouse', 'Roundhouse Lodge', 50.0697, -122.9466, 1850, [brownrice('whistlerroundhouse')]],
      ['7th-heaven', '7th Heaven', 50.0919, -122.8844, 2284, [brownrice('whistler7thheaven')]],
      ['glacier-express', 'Glacier Express', 50.095, -122.885, 2138, [brownrice('whistlerglacier')]],
      ['rendezvous', 'Rendezvous Lodge', 50.0964, -122.9015, 1860, [brownrice('whistlerblackcomb')]],
      ['snow-stake', 'Whistler Snow Stake', 50.0745, -122.952, 1650, [brownrice('whistlersnowstack')]],
      ['village', 'Whistler Village', 50.1132, -122.954, 675, [brownrice('whistlervillagefitz')]],
      ['blackcomb-base', 'Blackcomb Base', 50.1155, -122.947, 685, [brownrice('whistlervillage')]],
      ['creekside', 'Creekside', 50.0935, -122.9905, 673, [brownrice('whistlercreekside')]],
    ],
  },
  {
    id: 'grouse', name: 'Grouse Mountain', stamped: false,
    page: 'https://www.grousemountain.com/web-cams',
    places: [['chalet', 'Grouse Mountain Chalet', 49.3813, -123.0784, null, [ozolio('EMB_KCRL0000012E'), 'The skating pond']]],
  },
  {
    id: 'sasquatch', name: 'Sasquatch Mountain', stamped: true,
    page: 'https://sasquatchmountain.ca/webcams/',
    places: [
      ['yeti', 'Yeti Cruiser Lift Line', 49.3801, -121.9367, null, [ipcamlive('5a342008e8e37'), 'Blue Chair']],
      ['green-chair', 'Sasquatch Chair Lift Line', 49.3919, -121.9363, null, [ipcamlive('5a34204810339'), 'Green Chair']],
      ['top', 'Top of Sasquatch', 49.3839, -121.9468, null, [ipcamlive('5bfda7834246f'), 'Green Chair']],
      ['beginner', 'Beginner Area Base', 49.381, -121.9335, null, [ipcamlive('5a341fad9120f'), 'Snow school']],
    ],
  },
  {
    id: 'manning-park', name: 'Manning Park', stamped: true,
    page: 'https://manningpark.com/webcams/',
    places: [
      ['bear-chair', 'Bear Chair', 49.0699, -120.916, null, [ipcamlive('65bbd53a9d289')]],
      ['novice', 'Alpine Novice Area', 49.0674, -120.9147, null, [ipcamlive('673f66bd8dab2')]],
    ],
  },
  {
    id: 'mount-washington', name: 'Mount Washington', stamped: true,
    page: 'https://www.mountwashington.ca/webcams/',
    places: [
      ['alpine', 'Alpine Lodge', 49.7413, -125.3099, null, [ozolio('EMB_SKAO00000241'), 'The Eagle Chair and the front of the mountain']],
      ['nordic', 'Raven Lodge', 49.7455, -125.3202, null, [ozolio('EMB_ONTI0000039F'), 'The Nordic area and Strathcona Park']],
      ['marmot-metre', 'Marmot Metre', 49.742, -125.3002, null, [ozolio('EMB_XSQP00000CAF'), 'New snow, cleared around 4 pm each day']],
    ],
  },
  {
    id: 'silverstar', name: 'SilverStar', stamped: true,
    page: 'https://www.skisilverstar.com/the-mountain/webcams/',
    places: [
      ['pow', 'Pow Cam', 50.3686, -119.0628, null, [silverstar('SnowCam'), 'New snow']],
      ['village', 'SilverStar Village', 50.3593, -119.0593, null, [silverstar('webcam')]],
    ],
  },
  {
    id: 'sun-peaks', name: 'Sun Peaks', stamped: false,
    page: 'https://www.sunpeaksresort.com/ski-ride/weather-conditions-cams/webcams',
    places: [
      ['west-bowl', 'Top of West Bowl', 50.9045, -119.9261, 2093, [sunPeaks('westbowl-totw'), 'Top of the World'], [sunPeaks('westbowl'), 'West Bowl Express']],
      ['sundance', 'Top of Sundance Express', 50.9021, -119.8797, 1731, [sunPeaks('sundance')]],
      ['morrisey', 'Top of Morrisey Express', 50.8674, -119.885, 1672, [sunPeaks('view of mt todd'), 'Mt. Tod']],
      ['elevation', 'Base of Elevation Chair', 50.8855, -119.914, 1600, [sunPeaks('ele_view_of_morrisey'), 'Mt. Morrisey'], [sunPeaks('ele_view_of_OSV'), 'Base of OSV']],
      ['day-lodge', 'Village Day Lodge', 50.8843, -119.8883, 1255, [sunPeaks('Village Day Lodge Slopeside')]],
      ['village', 'Village Square', 50.8846, -119.8841, 1255, [sunPeaks('Valley'), 'The valley'], [sunPeaks('Village Clock Tower'), 'The clock tower']],
    ],
  },
  {
    id: 'revelstoke', name: 'Revelstoke', stamped: true,
    page: 'https://www.revelstokemountainresort.com/mountain/conditions/webcams/',
    places: [
      ['stoke', 'Top of Stoke Chair', 50.965, -118.1022, 2225, [ozolio('EMB_KPMC000010BF')]],
      ['stellar', 'Top of Stellar Chair', 50.979, -118.106, 1775, [ozolio('EMB_SWUG000010C4')]],
      ['gondola', 'Top of Upper Gondola', 50.9691, -118.127, 1694, [ozolio('EMB_NDZZ000010B5')]],
      ['gnorm', 'Gnorm the Powder Gnome', 50.9669, -118.1219, null, [ozolio('EMB_NJJN000010BA'), 'New snow: Gnorm is 27 cm tall']],
      ['village', 'Revelstoke Resort Village', 50.9583, -118.164, 512, [ozolio('EMB_PVWK000010B0')]],
    ],
  },
  {
    id: 'kicking-horse', name: 'Kicking Horse', stamped: true,
    page: 'https://kickinghorseresort.com/conditions/mountain-cam/',
    places: [
      ['stairway', 'Stairway to Heaven', 51.2775, -117.0913, 2420, [rcr('khcam5/stairway')]],
      ['terminator', 'Terminator', 51.2733, -117.0695, 2410, [rcr('khcam6/terminator')]],
      ['eagles-eye', 'Eagle’s Eye', 51.2744, -117.0786, 2345, [rcr('khcam3/eagleeyecam')]],
      ['snow-plot', 'Snow Plot', 51.2826, -117.0733, 2060, [rcr('khcam4/weatherlogo'), 'New snow']],
      ['crystal-bowl', 'Crystal Bowl', 51.284, -117.0753, null, [rcr('KHCAM7/CrystalBowl')]],
      ['base', 'Kicking Horse Base', 51.2979, -117.0491, 1260, [rcr('khcam2/basecam')]],
      ['catamount', 'Catamount Chair', 51.298, -117.0507, 1260, [rcr('khcam1/catamount')]],
    ],
  },
  {
    id: 'panorama', name: 'Panorama', stamped: true,
    page: 'https://www.panoramaresort.com/panorama-today/mountain-webcams/',
    places: [
      ['summit', 'Panorama Summit', 50.4325, -116.2049, null, [panorama(10)]],
      ['champagne', 'Top of Champagne Express', 50.4373, -116.2181, null, [panorama(13)]],
      ['goldie', 'Goldie Plateau', 50.4428, -116.2003, null, [panorama(17), 'East'], [panorama(18), 'West'], [panorama(19), 'South']],
      ['mile-1', 'Mile 1 Express', 50.4448, -116.231, null, [panorama(14)]],
      ['showoff', 'Showoff', 50.4555, -116.2362, 1180, [panorama(21)]],
      ['village', 'Panorama Village', 50.4569, -116.2381, null, [panorama(20)]],
    ],
  },
  {
    id: 'kimberley', name: 'Kimberley', stamped: true,
    page: 'https://skikimberley.com/conditions/mountain-cam/',
    places: [
      ['caper-vimy', 'Caper and Vimy Ridge', 49.6778, -116.0347, 1790, [rcr('kmcam3/kmcam3')]],
      ['north-star', 'Top of North Star Express', 49.6789, -116.0329, 1789, [rcr('kmcam1/kmcam1')]],
      ['base', 'Kimberley Base Area', 49.6891, -116.006, 1237, [rcr('kmcam2/kmcam2')]],
    ],
  },
  {
    id: 'fernie', name: 'Fernie', stamped: true,
    page: 'https://skifernie.com/conditions/mountain-cam/',
    places: [
      ['lost-boys', 'Lost Boys Cafe', 49.4402, -115.0999, 1732, [rcr('fecam11/image'), 'Up to the top of White Pass']],
      ['great-bear', 'Top of Great Bear', 49.4628, -115.1175, 1680, [rcr('fecam1/image'), 'Cedar Bowl'], [rcr('fecam8/image'), 'Lizard Bowl'], [rcr('fecam6/image'), 'New snow (Griz)']],
      ['bears-den', 'Bear’s Den', 49.4637, -115.1062, 1372, [rcr('fecam7/image')]],
      ['lizard-run', 'Lizard Run', 49.4635, -115.0975, null, [rcr('fecam2/image')]],
    ],
  },
  {
    id: 'red', name: 'RED Mountain', stamped: true,
    page: 'https://www.redresort.com/report/',
    places: [
      ['granite', 'Granite Mountain', 49.1024, -117.8557, null, [red('granitecam')]],
      ['paradise-chair', 'Paradise Chair', 49.103, -117.8585, null, [red('paradisecam')]],
      ['constella', 'Constella Cabins', 49.105, -117.868, null, [red('c5west'), 'West'], [red('cleast'), 'East']],
      ['paradise-lodge', 'Paradise Lodge Deck', 49.1005, -117.8657, null, [red('pldeck')]],
      ['red', 'Red Mountain', 49.0915, -117.8211, null, [red('redcam')]],
      ['base', 'RED Base Lodge', 49.102, -117.819, null, [red('redbasecam')]],
    ],
  },
];

function site(r: Resort, [id, name, lat, lon, elevation, ...pictures]: Place): CameraSite {
  return {
    id: `${source.id}:${r.id}/${id}`, name, sourceId: source.id, lat, lon, elevation,
    owner: r.name,
    note: r.stamped
      ? 'The newest picture, stamped with when it was taken'
      : 'The newest picture. This resort does not print the time on it',
    attribution: `Picture from ${r.name}, shown from its own address`,
    views: pictures.map(([imageUrl, caption], i): CameraView => ({
      id: `${r.id}/${id}/${i + 1}`, caption: caption ?? '', orientation: '', imageUrl, link: r.page, credit: '',
    })),
  };
}

/** Every resort camera the app can show, a site per place. */
export const RESORT_CAMERAS: readonly CameraSite[] = RESORTS.flatMap((r) => r.places.map((p) => site(r, p)));
