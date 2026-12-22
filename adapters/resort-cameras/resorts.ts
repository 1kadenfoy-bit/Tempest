// Adapter: the live cameras of the ski resorts of BC and Alberta's Rockies, each shown as its own marker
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
// Added the same day, after Kaden pointed to their streams: Seymour, Cypress,
// Big White and the rest of Grouse.
//   i.ytimg.com/vi/<stream>/hqdefault_live.jpg   the still YouTube renews about every 5 minutes for a
//       live video (Seymour, Cypress). The larger "maxresdefault_live" is a fixed title picture on
//       some streams. A resort that restarts its stream gets a new id, which must be put here.
//   skaping.s3.gra.io.cloud.ovh.net              panoramas every 10 minutes, the time (France's) in the
//       name; each arrives about 3 minutes late (Grouse's peak, Cypress's Mount Strachan)
//   skapingcan.quanteec.com/…/thumbnail.jpg      Grouse's two live videos, renewed continuously
//   www.bigwhite.com/sites/default/files         Big White, renewed every few minutes
//
// Left out: Cypress's Eagle Chair (its stream was stuck on a night picture in
// the morning), Big White's Easy Street (its picture says it is unavailable),
// Grouse's bear den (indoors) and Apex (its site refuses the check).
//
// Alberta's, added later that day (Kaden: "Find all the cameras you can"):
//   cams.skilouise.com/cam<n>.jpg                Lake Louise, every minute
//   cameras.skibanff.com/dynamic/<n>m            Banff Sunshine, every few minutes
//   secure.skircr.com/cams/nacam<n>              Nakiska
//   www.skicastle.ca/images/<n>                  Castle Mountain
// Their lifts and lodges are placed from OpenStreetMap. Left out: Norquay (its
// pictures at noon were still the night's) and Marmot Basin (its site shows none).
import type { CameraSite, CameraView } from '../../core/cameras/cameras';
import { ALBERTA, BC } from '../../core/sources/areas';
import { union } from '../../core/sources/area';

export const source = {
  id: 'resort-cameras',
  name: 'Ski resort cameras',
  publisher: 'the ski resorts of BC and Alberta',
  provides: 'Live pictures from the resorts’ own cameras',
  licence: 'Each resort’s own pictures, not open data: shown from the resort’s address, with its name and a link, and never stored',
  attribution: 'Pictures belong to the resort named with each camera',
  link: 'https://www.whistlerblackcomb.com/the-mountain/mountain-conditions/mountain-cams',
  kind: 'cameras',
  variables: ['camera pictures'],
  area: union('British Columbia and Alberta', BC, ALBERTA),
  time: { kind: 'live' },
  gridKm: null,
  offline: false,
} as const;

/** One picture: its address, and what it looks at where a place has several or the name does not say. */
type Picture = readonly [imageUrl: CameraView['imageUrl'], caption?: string];
/** A place with a camera: id, name, latitude, longitude, the resort's height for it, its pictures. */
type Place = readonly [id: string, name: string, lat: number, lon: number, elevation: number | null, ...pictures: Picture[]];

interface Resort {
  id: string;
  name: string;
  /** The resort's own camera page. */
  page: string;
  /** What its pictures say about their own time. */
  note: string;
  places: readonly Place[];
}

const STAMPED = 'The newest picture, stamped with when it was taken';
const UNSTAMPED = 'The newest picture. This resort does not print the time on it';
const VIDEO = 'A still from the resort’s live video, a few minutes old. Few have the time on them, so a stopped camera can show an old one';

const brownrice = (name: string) => `https://player.brownrice.com/snapshot/${name}`;
const ozolio = (id: string) => `https://relay.ozolio.com/pub.api?cmd=poster&oid=${id}`;
const ipcamlive = (alias: string) => `https://g1.ipcamlive.com/player/snapshot.php?alias=${alias}`;
const rcr = (path: string) => `https://secure.skircr.com/cams/${path}.jpg`;
const red = (name: string) => `https://weather-redresort-com.b-cdn.net/cams/${name}700.jpg`;
const louise = (camera: number) => `https://cams.skilouise.com/cam${camera}.jpg`;
const sunshine = (camera: number) => `https://cameras.skibanff.com/dynamic/${camera}m`;
const castle = (path: string) => `https://www.skicastle.ca/images/${path}.jpg`;
const silverstar = (name: string) => `https://s3-us-west-2.amazonaws.com/skisilverstar.webcams/webcams/${name}.jpg`;
const sunPeaks = (name: string) => `https://www.sunpeaksresort.com/sites/default/files/spr_website_data/webcams/${encodeURIComponent(name)}.jpg`;
const panorama = (camera: number) => `https://www.panoramaresort.com/webcam-api/latest/${camera}/1200/720`;
const bigWhite = (name: string) => `https://www.bigwhite.com/sites/default/files/${name}.jpg`;
const youtube = (stream: string) => `https://i.ytimg.com/vi/${stream}/hqdefault_live.jpg`;
const quanteec = (stream: string) => `https://skapingcan.quanteec.com/contents/encodings/live/${stream}/thumbnail.jpg`;

const SLOT_MS = 10 * 60_000;
/** A panorama older than an hour is not offered as the newest. */
const SLOTS = 6;
const FRANCE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** A Skaping panorama's addresses for the last hour, newest first. */
export const skaping = (camera: string) => (now: Date): string[] =>
  Array.from({ length: SLOTS }, (_, i) => {
    const at = new Date(Math.floor(now.getTime() / SLOT_MS - i) * SLOT_MS);
    const p = Object.fromEntries(FRANCE.formatToParts(at).map((x) => [x.type, x.value]));
    return `https://skaping.s3.gra.io.cloud.ovh.net/${camera}/${p.year}/${p.month}/${p.day}/large/${p.hour}-${p.minute}.jpg`;
  });

const RESORTS: readonly Resort[] = [
  {
    id: 'whistler-blackcomb', name: 'Whistler Blackcomb', note: UNSTAMPED,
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
    id: 'grouse', name: 'Grouse Mountain', note: UNSTAMPED,
    page: 'https://www.grousemountain.com/web-cams',
    places: [
      ['peak', 'Grouse Peak', 49.3862, -123.0761, null, [skaping('grouse-mountain/peak-cam')]],
      ['gravity', 'The Cut', 49.3802, -123.0795, null, [quanteec('58295649-cbe6-4a09-746c-7561-6665-64-9127-e834bc7f6bccd'), 'Top of The Cut and the Gravity Coaster']],
      ['zips', 'Blue Grouse Lake', 49.3816, -123.0817, null, [quanteec('02964f66-3354-4e3c-746c-7561-6665-64-847f-6f575613c132d')]],
      ['chalet', 'Grouse Mountain Chalet', 49.3813, -123.0784, null, [ozolio('EMB_KCRL0000012E'), 'The skating pond']],
    ],
  },
  {
    id: 'cypress', name: 'Cypress Mountain', note: VIDEO,
    page: 'https://www.cypressmountain.com/webcams',
    places: [
      ['sky-chair', 'Top of Sky Chair', 49.4108, -123.1953, null, [skaping('bc-canada')]],
      ['lions', 'Lions Chair', 49.406, -123.2027, null, [youtube('qJTtV3jTWzI')]],
      ['mid-stake', 'Mid-Mountain Snow Stake', 49.4036, -123.205, null, [youtube('wtMOCL1acUQ')]],
      ['base-stake', 'Base Area Snow Stake', 49.3975, -123.204, null, [youtube('Vk7lEg9VW9U')]],
      ['plaza', 'Cypress Plaza', 49.3963, -123.2056, null, [youtube('OSKgIDnBwwQ')]],
      ['nordic', 'Cypress Nordic Area', 49.3791, -123.1925, null, [youtube('VO_KHtz7Ths')]],
    ],
  },
  {
    id: 'seymour', name: 'Mt Seymour', note: VIDEO,
    page: 'https://mtseymour.ca/the-mountain/todays-conditions-hours',
    places: [
      ['mystery-peak', 'Mystery Peak', 49.3767, -122.9423, null, [youtube('vLawo-FrBKk')]],
      ['stoke-o-meter', 'Stoke-O-Meter', 49.369, -122.946, null, [youtube('yQdKq9NuEa0'), 'New snow']],
    ],
  },
  {
    id: 'big-white', name: 'Big White', note: STAMPED,
    page: 'https://www.bigwhite.com/mountain-conditions/webcams',
    places: [
      ['gem-lake-top', 'Gem Lake Top', 49.7437, -118.9486, 2222, [bigWhite('gemlake_234')]],
      ['cliff', 'The Cliff', 49.7444, -118.9423, 2195, [bigWhite('cliff_234')]],
      ['bullet', 'Bullet Express', 49.7409, -118.9398, 2195, [bigWhite('bullet_221')]],
      ['telus-park', 'Telus Park', 49.724, -118.9343, 1820, [bigWhite('teluspark_235')]],
      ['pow', 'Big White Pow Cam', 49.7238, -118.926, 1768, [bigWhite('powpow_234'), 'New snow, cleared each day at 3:30 pm']],
      ['village', 'Big White Village', 49.7214, -118.9278, 1755, [bigWhite('village_236')]],
      ['black-forest', 'Black Forest', 49.7245, -118.9135, 1720, [bigWhite('blackforest_235')]],
      ['happy-valley', 'Happy Valley Skating Rink', 49.7174, -118.9212, 1667, [bigWhite('happyvalley_235')]],
      ['tube-park', 'Tube Park', 49.7169, -118.9249, 1667, [bigWhite('tubepark_221')]],
      ['snow-ghost', 'Snow Ghost Express', 49.717, -118.933, 1655, [bigWhite('snowghost_235')]],
      ['gem-lake-bottom', 'Gem Lake Bottom', 49.7446, -118.9798, 1511, [bigWhite('westridge_234')]],
    ],
  },
  {
    id: 'sasquatch', name: 'Sasquatch Mountain', note: STAMPED,
    page: 'https://sasquatchmountain.ca/webcams/',
    places: [
      ['yeti', 'Yeti Cruiser Lift Line', 49.3801, -121.9367, null, [ipcamlive('5a342008e8e37'), 'Blue Chair']],
      ['green-chair', 'Sasquatch Chair Lift Line', 49.3919, -121.9363, null, [ipcamlive('5a34204810339'), 'Green Chair']],
      ['top', 'Top of Sasquatch', 49.3839, -121.9468, null, [ipcamlive('5bfda7834246f'), 'Green Chair']],
      ['beginner', 'Beginner Area Base', 49.381, -121.9335, null, [ipcamlive('5a341fad9120f'), 'Snow school']],
    ],
  },
  {
    id: 'manning-park', name: 'Manning Park', note: STAMPED,
    page: 'https://manningpark.com/webcams/',
    places: [
      ['bear-chair', 'Bear Chair', 49.0699, -120.916, null, [ipcamlive('65bbd53a9d289')]],
      ['novice', 'Alpine Novice Area', 49.0674, -120.9147, null, [ipcamlive('673f66bd8dab2')]],
    ],
  },
  {
    id: 'mount-washington', name: 'Mount Washington', note: STAMPED,
    page: 'https://www.mountwashington.ca/webcams/',
    places: [
      ['alpine', 'Alpine Lodge', 49.7413, -125.3099, null, [ozolio('EMB_SKAO00000241'), 'The Eagle Chair and the front of the mountain']],
      ['nordic', 'Raven Lodge', 49.7455, -125.3202, null, [ozolio('EMB_ONTI0000039F'), 'The Nordic area and Strathcona Park']],
      ['marmot-metre', 'Marmot Metre', 49.742, -125.3002, null, [ozolio('EMB_XSQP00000CAF'), 'New snow, cleared around 4 pm each day']],
    ],
  },
  {
    id: 'silverstar', name: 'SilverStar', note: STAMPED,
    page: 'https://www.skisilverstar.com/the-mountain/webcams/',
    places: [
      ['pow', 'Pow Cam', 50.3686, -119.0628, null, [silverstar('SnowCam'), 'New snow']],
      ['village', 'SilverStar Village', 50.3593, -119.0593, null, [silverstar('webcam')]],
    ],
  },
  {
    id: 'sun-peaks', name: 'Sun Peaks', note: UNSTAMPED,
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
    id: 'revelstoke', name: 'Revelstoke', note: STAMPED,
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
    id: 'kicking-horse', name: 'Kicking Horse', note: STAMPED,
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
    id: 'panorama', name: 'Panorama', note: STAMPED,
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
    id: 'kimberley', name: 'Kimberley', note: STAMPED,
    page: 'https://skikimberley.com/conditions/mountain-cam/',
    places: [
      ['caper-vimy', 'Caper and Vimy Ridge', 49.6778, -116.0347, 1790, [rcr('kmcam3/kmcam3')]],
      ['north-star', 'Top of North Star Express', 49.6789, -116.0329, 1789, [rcr('kmcam1/kmcam1')]],
      ['base', 'Kimberley Base Area', 49.6891, -116.006, 1237, [rcr('kmcam2/kmcam2')]],
    ],
  },
  {
    id: 'fernie', name: 'Fernie', note: STAMPED,
    page: 'https://skifernie.com/conditions/mountain-cam/',
    places: [
      ['lost-boys', 'Lost Boys Cafe', 49.4402, -115.0999, 1732, [rcr('fecam11/image'), 'Up to the top of White Pass']],
      ['great-bear', 'Top of Great Bear', 49.4628, -115.1175, 1680, [rcr('fecam1/image'), 'Cedar Bowl'], [rcr('fecam8/image'), 'Lizard Bowl'], [rcr('fecam6/image'), 'New snow (Griz)']],
      ['bears-den', 'Bear’s Den', 49.4637, -115.1062, 1372, [rcr('fecam7/image')]],
      ['lizard-run', 'Lizard Run', 49.4635, -115.0975, null, [rcr('fecam2/image')]],
    ],
  },
  {
    id: 'red', name: 'RED Mountain', note: STAMPED,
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
  {
    id: 'lake-louise', name: 'Lake Louise', note: UNSTAMPED,
    page: 'https://www.skilouise.com/mountain-cam/',
    places: [
      ['paradise', 'Top of Paradise', 51.4605, -116.1315, null, [louise(8)]],
      ['ptarmigan', 'Top of Ptarmigan', 51.4543, -116.1248, null, [louise(3), 'The Larch area']],
      ['whitehorn', 'Whitehorn Bistro', 51.4507, -116.14, null, [louise(7), 'The Lake Louise peaks']],
      ['base', 'Lake Louise Base', 51.4428, -116.1615, null, [louise(2), 'Base area'], [louise(6), 'Lodge of the Ten Peaks']],
      ['tube-park', 'Learning Area and Tube Park', 51.4421, -116.159, null, [louise(12)]],
    ],
  },
  {
    id: 'sunshine', name: 'Banff Sunshine', note: UNSTAMPED,
    page: 'https://www.skibanff.com/webcams',
    places: [
      ['divide', 'Top of Great Divide', 51.0739, -115.7545, null, [sunshine(236)]],
      ['goats-eye', 'Top of Goat’s Eye', 51.0958, -115.7513, null, [sunshine(228)]],
      ['angel', 'Top of Super Angel', 51.074, -115.7614, null, [sunshine(182), 'Top of the lift'], [sunshine(132), 'Lookout Mountain’s trails']],
      ['wawa', 'Top of Wawa', 51.0813, -115.7916, null, [sunshine(40)]],
      ['standish', 'Top of Standish', 51.0712, -115.7866, null, [sunshine(15)]],
      ['standish-deck', 'Standish Viewing Deck', 51.0683, -115.787, null, [sunshine(181), 'The meadows'], [sunshine(17), 'Mount Assiniboine']],
      ['strawberry', 'Top of Strawberry', 51.0711, -115.7821, null, [sunshine(14)]],
      ['jackrabbit', 'Top of Jackrabbit', 51.0838, -115.7729, null, [sunshine(16)]],
      ['terrain-park', 'Divide Terrain Park', 51.0719, -115.778, null, [sunshine(50)]],
      ['goats-eye-base', 'Goat’s Eye Base', 51.0954, -115.7719, null, [sunshine(6)]],
      ['village', 'Sunshine Village', 51.0784, -115.7836, null, [sunshine(131), 'The lodge and village'], [sunshine(136), 'Strawberry and Standish lifts'], [sunshine(135), 'New snow, cleared daily at 3 pm'], [sunshine(10), 'The sky (Aurora Cam)']],
    ],
  },
  {
    id: 'nakiska', name: 'Nakiska', note: STAMPED,
    page: 'https://skinakiska.com/conditions/mountain-cam/',
    places: [
      ['gold', 'Top of Gold Chair', 50.9467, -115.1888, null, [rcr('nacam3/nacam3')]],
      ['silver', 'Top of Silver Chair', 50.9458, -115.1767, null, [rcr('nacam2/nacam2')]],
      ['mid-mountain', 'Mid-Mountain Lodge', 50.9523, -115.1788, null, [rcr('nacam1/nacam1')]],
      ['base', 'Nakiska Base', 50.9427, -115.1519, null, [rcr('nacam4/nacam4'), 'Kids World and tube park'], [rcr('nacam6/nacam6'), 'Kids World from the rentals'], [rcr('nacam5/nacam5'), 'Big Bear']],
    ],
  },
  {
    id: 'castle', name: 'Castle Mountain', note: UNSTAMPED,
    page: 'https://www.skicastle.ca/webcams/',
    places: [
      ['tamarack', 'Tamarack Chair', 49.3125, -114.4406, null, [castle('7083/video'), 'First camera'], [castle('7084/video'), 'Second camera']],
      ['north-road', 'North Road', 49.3155, -114.4325, null, [castle('7082/webcamimage'), 'North Road'], [castle('7081/video'), 'New snow (Storm Cam)']],
    ],
  },
];

function site(r: Resort, [id, name, lat, lon, elevation, ...pictures]: Place): CameraSite {
  return {
    id: `${source.id}:${r.id}/${id}`, name, sourceId: source.id, lat, lon, elevation,
    owner: r.name,
    note: r.note,
    attribution: `Picture from ${r.name}, shown from ${r.note === VIDEO ? 'its live video' : 'its own address'}`,
    views: pictures.map(([imageUrl, caption], i): CameraView => ({
      id: `${r.id}/${id}/${i + 1}`, caption: caption ?? '', orientation: '', imageUrl, link: r.page, credit: '',
    })),
  };
}

/** Every resort camera the app can show, a site per place. */
export const RESORT_CAMERAS: readonly CameraSite[] = RESORTS.flatMap((r) => r.places.map((p) => site(r, p)));
