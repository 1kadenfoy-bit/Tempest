// The camera helper's reading: each source's own list into one shape. Pure
// functions, tested without a network (lib.test.ts); tools/cameras/relay.mjs
// asks the servers.
//
// A camera place is [id, source, name, latitude, longitude, height in metres
// or null, whose camera (empty: the source's publisher), page (empty: the
// source's), pictures], each picture [address, caption, the way it looks (N,
// NE… or empty)]. The app reads them back in adapters/camera-relay/relay.ts.

export const CELL_DEG = 5;
export const cellKey = (lat, lon) => `${Math.floor(lon / CELL_DEG) * CELL_DEG}_${Math.floor(lat / CELL_DEG) * CELL_DEG}`;

const text = (v) => (v === null || v === undefined ? '' : String(v).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim());
const num = (v) => (v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const round = (v) => Math.round(v * 1e5) / 1e5;
/** A page over https may show only pictures over https. */
const https = (v) => {
  try { return new URL(text(v).replace(/^http:/, 'https:')).href; } catch { return ''; }
};
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const NAMES = { NORTH: 'N', NORTHEAST: 'NE', EAST: 'E', SOUTHEAST: 'SE', SOUTH: 'S', SOUTHWEST: 'SW', WEST: 'W', NORTHWEST: 'NW' };
/** One of the eight directions, from its name, its letters or degrees; empty for anything else. */
export function direction(v) {
  if (typeof v === 'number') return COMPASS[Math.round((((v % 360) + 360) % 360) / 45) % 8];
  const s = text(v).toUpperCase();
  return COMPASS.includes(s) ? s : NAMES[s] ?? '';
}
/** "LAMAR BLVD / 5TH ST" as "Lamar Blvd / 5th St"; a name with small letters stays as it is. */
export const plainCase = (v) => (/[a-z]/.test(text(v)) ? text(v) : text(v).toLowerCase().replace(/(^|[\s/(&-])([a-zà-ÿ])/g, (_, a, b) => a + b.toUpperCase()));

/**
 * Places from single cameras `{ id, name, lat, lon, elev?, by?, page?, url,
 * caption?, looks? }`: the cameras at one spot (within a metre or so) are one
 * place. Cameras without a place, a name or a secure address are left out.
 */
export function places(src, cameras) {
  const at = new Map();
  const seen = new Set();
  for (const c of cameras) {
    const lat = num(c.lat), lon = num(c.lon), url = https(c.url), name = text(c.name);
    if (lat === null || lon === null || (lat === 0 && lon === 0) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !url || !name || seen.has(url)) continue;
    seen.add(url);
    const key = `${round(lat)},${round(lon)}`;
    let p = at.get(key);
    if (!p) at.set(key, (p = { id: text(c.id), name, lat: round(lat), lon: round(lon), elev: num(c.elev), by: text(c.by), page: c.page ? https(c.page) : '', pictures: [] }));
    p.pictures.push({ url, name, caption: text(c.caption), looks: direction(c.looks ?? '') });
  }
  return [...at.values()].map((p) => [p.id, src, p.name, p.lat, p.lon, p.elev === null ? null : Math.round(p.elev), p.by, p.page,
    // At a place with several, a camera with another name says so itself.
    p.pictures.map((q) => [q.url, q.caption || (q.name === p.name ? '' : q.name), q.looks])]);
}

/** The rows of an ArcGIS layer's answer: its fields, with the place as `lon` and `lat`. */
export const arcgisRows = (json) => (json.features ?? []).map((f) => ({ ...f.attributes, lon: f.geometry?.x ?? null, lat: f.geometry?.y ?? null }));

const FT = 0.3048;
/** One Caltrans district's list (cwwp2.dot.ca.gov/data/d<n>/cctv/cctvStatusD<nn>.json). */
export const caltrans = (json) => (json.data ?? []).map((r) => r.cctv).filter((c) => c?.inService === 'true').map((c) => {
  const l = c.location, ft = num(l.elevation);
  return {
    id: `${l.district}-${c.index}`, name: l.locationName, lat: l.latitude, lon: l.longitude, elev: ft ? ft * FT : null,
    url: c.imageData?.static?.currentImageURL, caption: [text(l.route), text(l.nearbyPlace) && `near ${text(l.nearbyPlace)}`].filter(Boolean).join(', '),
  };
});

/** California's mountaintop fire cameras, from the state's public layer. "Antelope Mtn. (Lassen) 1" and "… 2" stand on one tower. */
export const alertCalifornia = (rows) => rows.filter((r) => /alert california/i.test(text(r.Source)) && /\/\/cameras\.alertcalifornia\.org\//.test(text(r.Thumbnail_Url))).map((r) => ({
  id: text(r.Thumbnail_Url).split('/').at(-2), name: text(r.Location).replace(/\s+\d$/, ''), lat: r.lat, lon: r.lon, url: r.Thumbnail_Url, page: text(r.Webcam_URL),
  caption: /\s\d$/.test(text(r.Location)) ? `Camera ${text(r.Location).at(-1)}` : '',
}));

export const washington = (rows) => rows.filter((r) => /\/\/images\.wsdot\.wa\.gov\//.test(text(r.ImageURL)))
  .map((r) => ({ id: r.OBJECTID, name: r.CameraTitle, lat: r.lat, lon: r.lon, url: r.ImageURL, looks: r.CompassDirection }));

export const oregon = (rows) => rows.map((r) => ({
  id: r.attributes_cameraId, name: r.attributes_title, lat: r.attributes_latitude, lon: r.attributes_longitude, url: r.attributes_filename,
}));

export const iowa = (rows) => rows.map((r) => ({
  // "RWIS - I-35 MM 153 @ Williams": a road weather station with several views, "R47: I-35 South".
  id: r.FID, name: text(r.Desc_).replace(/^RWIS - /, '') || text(r.ImageName), lat: r.latitude, lon: r.longitude, url: r.ImageURL,
  caption: r.Type === 'RWIS' ? text(r.ImageName).replace(/^R\d+:\s*/, '') : '',
}));

export const kentucky = (rows) => rows.filter((r) => /\/\/www\.trimarc\.org\//.test(text(r.snapshot)))
  .map((r) => ({ id: text(r.snapshot).split('/').at(-1).replace(/\.\w+$/, ''), name: r.description, lat: r.latitude, lon: r.longitude, url: r.snapshot }));

export const louisiana = (rows) => rows.filter((r) => text(r.Status) === 'Enabled')
  .map((r) => ({ id: text(r.Id), name: r.Name, lat: r.Latitude, lon: r.Longitude, url: r.Url }));

// Its own ID is one county's number, given again in the next: the picture's channel is the camera's.
export const florida = (rows) => rows.map((r) => ({ id: text(r.IMAGE).split('/').at(-1).replace(/\.\w+$/, ''), name: r.DESCRIPT, lat: r.LATITUDE, lon: r.LONGITUDE, url: r.IMAGE, caption: text(r.COUNTY) && `${text(r.COUNTY)} County` }));

export const lakeCounty = (rows) => rows.filter((r) => /\/\/www\.lakecountypassage\.com\//.test(text(r.SnapShot)))
  .map((r) => ({ id: r.OBJECTID, name: r.CameraLocation, lat: r.lat, lon: r.lon, url: r.SnapShot, looks: r.CameraDirection }));

export const austin = (rows) => rows.filter((r) => r.CAMERA_STATUS === 'TURNED_ON')
  .map((r) => ({ id: r.CAMERA_ID, name: plainCase(r.LOCATION_NAME), lat: r.lat, lon: r.lon, url: r.SCREENSHOT_ADDRESS }));

export const kingCounty = (rows) => rows.filter((r) => /\/\/info\.kingcounty\.gov\//.test(text(r.ImageURL)))
  .map((r) => ({ id: r.AssetID, name: r.Location, lat: r.lat, lon: r.lon, url: r.ImageURL }));

export const toronto = (json) => (json.features ?? []).map((f) => {
  const p = f.properties, c = [f.geometry?.coordinates].flat(3);
  return { id: p.REC_ID, name: plainCase([p.MAINROAD, p.CROSSROAD].filter(Boolean).join(' / ')), lon: c[0], lat: c[1], url: p.IMAGEURL };
});

export const calgary = (json) => json.map((r) => ({
  id: text(r.camera_url?.url).split('/').at(-1).replace(/\.\w+$/, ''), name: r.camera_location, lon: r.point?.coordinates?.[0], lat: r.point?.coordinates?.[1], url: r.camera_url?.url,
}));

const DAY = 86_400_000;
/** The US Geological Survey's river cameras that sent a picture in the past two days. */
export const rivers = (json, now) => json.filter((c) => !c.hideCam && c.smallDir && now - Date.parse(c.newestImageDT ?? 0) < 2 * DAY).map((c) => ({
  id: c.camId, name: c.camName, lat: c.lat, lon: c.lng, url: `${c.smallDir}${c.camId}_newest.jpg`, page: `https://apps.usgs.gov/hivis/camera/${c.camId}`,
}));

/** Buoys whose camera sent pictures: six, side by side, one all the way round. */
export const buoys = (json) => json.filter((b) => b.img).map((b) => {
  // "EDISTO - 41 NM Southeast of Charleston, SC"
  const [name, ...where] = text(b.name).split(/\s*-\s+/);
  return {
    id: b.id, name: name && name !== b.id ? `Buoy ${plainCase(name)}` : `Buoy ${b.id}`, lat: b.lat, lon: b.lng, elev: 0, caption: where.join(' - '),
    url: `https://www.ndbc.noaa.gov/buoycam.php?station=${b.id}`, page: `https://www.ndbc.noaa.gov/station_page.php?station=${b.id}`,
  };
});

/** foto-webcam.eu's own cameras (its partners' have terms of their own), in and around the Alps. */
export const fotoWebcam = (json) => (json.cams ?? [])
  .filter((c) => !c.offline && !c.hidden && /\/\/www\.foto-webcam\.eu\//.test(text(c.imgurl)) && c.latitude > 43 && c.latitude < 55 && c.longitude > 5 && c.longitude < 18)
  .map((c) => ({
    id: c.id, name: c.name, lat: c.latitude, lon: c.longitude, elev: c.elevation, url: text(c.imgurl).replace('/400.jpg', '/720.jpg'), page: c.link,
    caption: text(c.title) === text(c.name) ? '' : c.title, looks: typeof c.direction === 'number' ? c.direction : '',
  }));

/** The National Park Service's haze cameras: places from its map layer, pictures by the park's four letters. */
export const parks = (rows) => rows.flatMap((r) => {
  const park = /[?&]site=([a-z]{4})/.exec(text(r.webcam_url))?.[1];
  return park ? [{ id: park, name: `${text(r.InparkList)}, ${text(r.SITE_NAME)}`, lat: r.lat, lon: r.lon, page: r.webcam_url, url: `https://www.nps.gov/featurecontent/ard/webcams/images/${park}.jpg` }] : [];
});

/**
 * Webcams de México has no list with places. These are the cameras its pages
 * showed running on Dec 22, 2026 (most of its 93 have stood still for months),
 * put at the viewpoint or town square each is named for. The relay keeps the
 * ones whose picture is new.
 */
const MEXICO = [
  ['popocatepetl8', 'popocatepetl-altzomoni', 'Popocatépetl from Altzomoni', 19.1187, -98.6553, 3985],
  ['popocatepetl6', 'popocatepetl-tlamacas', 'Popocatépetl from Tlamacas', 19.0664, -98.6281, null],
  ['popocatepetl7', 'popocatepetl-tianguismanalco', 'Popocatépetl from Tianguismanalco', 18.9777, -98.4486, null],
  ['colima4', 'volcan-de-colima-desde-montitlan', 'Volcán de Colima from Montitlán', 19.4014, -103.6208, 1450],
  ['colima3', 'volcan-de-colima-palmillas', 'Volcán de Colima from Cuauhtémoc', 19.3278, -103.6028, null],
  ['realdecatorce1', 'real-de-catorce', 'Real de Catorce', 23.69, -100.8868, 2680],
  ['bernal1', 'bernal', 'Bernal', 20.7403, -99.9413, 2070],
  ['amealco1', 'amealco', 'Amealco', 20.1866, -100.1444, 2630],
  ['jalpan1', 'jalpan', 'Jalpan', 21.2167, -99.4725, null],
  ['guanajuato1', 'guanajuato', 'Guanajuato', 21.0161, -101.2536, 2010],
  ['patzcuaro2', 'patzcuaro-centro', 'Pátzcuaro', 19.5132, -101.61, 2150],
  ['ixtapa4', 'ixtapa-centro', 'Ixtapa', 17.6678, -101.6417, 10],
  ['mexicodf10', 'mexico-aeropuerto-panoramica', 'Mexico City Airport', 19.4363, -99.0721, 2230],
];
export const mexico = () => MEXICO.map(([id, page, name, lat, lon, elev]) => ({
  id, name, lat, lon, elev, url: `https://webcamsdemexico.net/${id}/live.jpg`, page: `https://webcamsdemexico.com/webcam/${page}/`,
}));

/** Saskatchewan's highway cameras, from the Highway Hotline's layer. */
export const saskatchewan = (rows) => rows.filter((r) => r.Status === 'Enabled').map((r) => ({ id: r.Id, name: r.Name, lat: r.lat, lon: r.lon, url: r.Url }));

/**
 * A province's highway cameras, from the public copy of its 511 list that Esri
 * Canada keeps. Only Alberta's descriptions say which way a camera looks
 * ("SW", "North (road)"); Ontario's can be another view's. Calgary's own
 * cameras are left to Calgary's list, and New Brunswick gives no status.
 */
export const canada511 = (rows) => rows.filter((r) => (r.Status ?? 'Enabled') === 'Enabled' && r.Source !== 'Calgary').map((r) => ({
  id: r.Id, name: text(r.Location) || text(r.Name) || text(r.Roadway), lat: r.lat, lon: r.lon, url: r.Url,
  looks: text(r.Description).replace(/\s*\(road\)$/, ''),
}));

/**
 * The cameras of a province whose road service runs on the "511" system
 * (…/api/v2/get/cameras, with that service's key), one entry per place with
 * its views.
 */
export const roads511 = (json) => json.flatMap((c) => (c.Views ?? []).filter((v) => text(v.Status) === 'Enabled').map((v) => ({
  id: c.Id, name: text(c.Location) || text(c.Roadway), lat: c.Latitude, lon: c.Longitude, url: v.Url, caption: v.Description,
})));

/**
 * Nova Scotia's page of road cameras names no places. Its road weather
 * stations carry the same names, and their places are used here; the ones
 * without a station (height null) stand at the village or bridge they are named
 * for. Weavers Mountain is left out: no place was found for it.
 */
const NOVA_SCOTIA = [
  ['Yarmouth', 43.9849, -66.1225, 30], ['Pubnico', 43.6609, -65.7031, 55], ['Meteghan', 44.2155, -66.1051, 20], ['Granite Village', 43.85872, -64.98975, 75],
  ['Weymouth', 44.44, -66, 10], ['Cornwallis', 44.6271, -65.6125, 145], ['Lequille', 44.7486, -65.3715, 160], ['Bridgetown', 44.843, -65.289, null],
  ['Bridgewater', 44.3786, -64.5188, null], ['Kingston', 44.9972, -64.947, 53], ['Viewmount', 45.0861, -64.5313, 210], ['Coldbrook', 45.0799, -64.5799, 20],
  ['Trunk 12', 44.8926, -64.5313, 220], ['Avonport', 45.0698, -64.2213, 110], ['Chester Basin', 44.5673, -64.3074, null], ['Tantallon', 44.7106, -63.8999, 33],
  ['Mt Uniacke', 44.844, -63.8055, 130], ['Bedford', 44.7466, -63.6552, 20], ['Beechville', 44.6449, -63.6619, 120], ['Portobello', 44.743, -63.5606, 42],
  ['Waverley', 44.80633, -63.60207, 40], ['Kelly Lake', 44.84833, -63.56583, 135], ['Lake Charlotte', 44.76766, -62.93173, 135], ['Lake Echo', 44.7126, -63.3945, 20],
  ['Milford', 45.0552, -63.44368, 40], ['Amherst', 45.84, -64.24, 7], ['Springhill', 45.6915, -64.0051, 25], ['Westchester', 45.6168, -63.6654, null],
  ['Pugwash', 45.87948, -63.83214, 20], ['Lornevale', 45.47096, -63.64841, 125], ['Truro', 45.38736, -63.33283, 30], ['Mt Thom', 45.4919, -62.9985, 217],
  ['Mt William Rd', 45.58, -62.69, 90], ['Pictou', 45.6667, -62.7276, 3], ['Trafalgar', 45.28885, -62.65987, 160], ['Marshy Hope', 45.59, -62.2, 140],
  ['Cochrane Hill', 45.2456, -62.0171, 127], ['Monastery', 45.613, -61.63, 30], ['Lincolnville', 45.5107, -61.5487, null], ['Canso Causeway', 45.6474, -61.4142, 12],
  ['Mabou', 46.10337, -61.3567, 93], ['BuckLaw', 46.0238, -60.9742, 30], ['River Bourgeois', 45.64126, -60.96385, 30], ['Irish Cove', 45.8151, -60.6936, 100],
  ['East Bay', 46.0116, -60.3846, 20], ["Kelly's Mountain", 46.2507, -60.5245, 250], ['Seal Island', 46.2333, -60.4893, null], ['North Sydney', 46.2, -60.28, 18],
  ['Cape Smokey', 46.5973, -60.3782, null], ['Margaree Harbour', 46.4334, -61.1152, null], ['Windsor', 44.9834, -64.132, null],
];
/** A picture's name there where it is not "<place>_1", and what sets a place's two apart. */
const NOVA_SCOTIA_VIEWS = { 'Seal Island': [['Seal Island_1', 'West'], ['Seal Island_2', 'East']], Waverley: [['Waverley_1', 'Highway 118'], ['waverley_2', 'Highway 102']] };
export const novaScotia = () => NOVA_SCOTIA.flatMap(([name, lat, lon, elev]) => (NOVA_SCOTIA_VIEWS[name] ?? [[`${name}_1`, '']]).map(([file, caption]) => ({
  id: name, name, lat, lon, elev, caption, url: `https://novascotia.ca/tran/webcam/secure/images/rwis_cam/${encodeURIComponent(file)}.jpg`,
  page: `https://novascotia.ca/tran/cameras/cameradetails.asp?id=${encodeURIComponent(name)}`,
})));

/** Vancouver: the city's list of crossings, and each crossing's own page with its pictures. */
export const vancouver = (rows, pages) => rows.flatMap((r) => [...(pages.get(r.url) ?? '').matchAll(/<strong>([^<]*)<\/strong>\s*<\/p>\s*<img\s[^>]*src="(cameraimages\/[^"]+)"/g)].map((m) => ({
  id: r.mapid, name: r.name, lat: r.geo_point_2d?.lat, lon: r.geo_point_2d?.lon, url: new URL(m[2], r.url).href, page: r.url, looks: m[1], caption: direction(m[1]) ? '' : m[1],
})));

/** Kyrgyzstan's scenic cameras, from the page of kg.camera: each camera's link carries its place. */
export const kyrgyzstan = (html) => [...html.matchAll(/<a\s([^>]*\bdata-lat=[^>]*)>(.*?)<\/a>/gs)].flatMap(([, attributes, inside]) => {
  const at = Object.fromEntries([...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const title = /class="video-title">([^<]*)/.exec(inside)?.[1];
  return at['data-alive'] === '1' ? [{
    id: at['data-name'], name: title, lat: at['data-lat'], lon: at['data-lon'],
    url: new URL(at['data-preview'], 'https://kg.camera/').href, page: new URL(at.href, 'https://kg.camera/').href,
  }] : [];
});

const OPEN_DATA_HUB = { dss: 'Dolomiti Superski', a22: 'Autobrennero A22', idm: 'IDM Südtirol', lts: 'LTS Südtirol' };
const feratelId = (url) => /feratel\.com\/(?:thumbnails|picture\/\d+)\/(\d+)\.jpe?g/.exec(url)?.[1];
/**
 * The cameras of South Tyrol's Open Data Hub that it gives away (CC0) and that
 * have a place. feratel's reach over the whole Alps and beyond; the others stand
 * in and around the Dolomites. A feratel camera in both lists is feratel's.
 */
function openDataHub(json) {
  const rows = (json.Items ?? []).filter((r) => r.Active && r.LicenseInfo?.License === 'CC0' && !r.LicenseInfo.ClosedData).map((r) => {
    const g = r.GpsInfo?.[0] ?? {}, url = text(r.ImageGallery?.[0]?.ImageUrl);
    return {
      source: r.Source, feratel: feratelId(url), id: r.Id, name: r['Detail.en.Title'] || r['Detail.de.Title'] || r['Detail.it.Title'],
      lat: g.Latitude, lon: g.Longitude, elev: g.Altitude || null, url, page: r['ContactInfos.de.Url'] ?? '',
    };
  }).filter((c) => c.lat > 35);
  return { theirs: rows.filter((c) => c.source === 'feratel'), others: rows.filter((c) => c.source !== 'feratel') };
}
export const feratel = (json) => openDataHub(json).theirs.map((c) => ({ ...c, id: c.feratel }));
export function dolomites(json) {
  const { theirs, others } = openDataHub(json);
  const listed = new Set(theirs.map((c) => c.feratel));
  return others.filter((c) => !c.feratel || !listed.has(c.feratel)).map((c) => ({ ...c, by: OPEN_DATA_HUB[c.source] ?? '' }));
}

/** The Slovenian Environment Agency's cameras; it has no list, so these are the ones its pages show, placed at the station each stands on. */
const SLOVENIA = [
  ['KOPER_MARKOVEC', 'n', 'Koper, Markovec', 45.5423, 13.7236, null], ['PORTOROZ_SECOVLJE', 'w', 'Portorož airport', 45.4753, 13.616, 2],
  ['LJUBL-ANA_BRNIK', 'n', 'Ljubljana airport', 46.2178, 14.4728, 364], ['LJUBL-ANA_BEZIGRAD', 's-zoom', 'Ljubljana, Bežigrad', 46.0655, 14.5124, 299],
  ['PTUJ', 'sw', 'Ptuj', 46.4197, 15.8492, 222], ['LISCA', 'w', 'Lisca', 46.0678, 15.2849, 943], ['KREDA-ICA', 'e', 'Kredarica', 46.3787, 13.8489, 2513],
];
export const slovenia = () => SLOVENIA.map(([station, way, name, lat, lon, elev]) => ({
  id: station, name, lat, lon, elev, looks: way.split('-')[0], url: `https://meteo.arso.gov.si/uploads/probase/www/observ/webcam/${station}_dir/siwc_${station}_${way}_latest.jpg`,
}));

// In Japan each picture has an address of its own, with its time in it. The
// list carries the address with TIME in that place (the year to the seconds,
// Japan's clock); the app puts the newest time in.

/** Japan's national highways: one region's list from the road ministry's own map. */
export const japanRoads = (json) => Object.values(json).flat().flatMap((r) => Object.values(r)).flatMap((c) => {
  const file = (c.fileList ?? []).find((f) => f.kiki_jotai_cd === 1 && /^\d{14}\/s_/.test(f.file))?.file;
  if (!file) return [];
  // "Ohama, Oshamanbe Town, Yamakoshi County, Hokkaido Prefecture"
  const at = text(c.shozaichi_en).split(/,\s*/), prefecture = at.length > 1 ? at.pop().replace(/ Prefecture$/, '') : '';
  return [{
    id: c.doro_gazo_joho_kanri_id, name: at.slice(0, 2).join(', ') || c.image_name, lon: c.gis_point?.[0], lat: c.gis_point?.[1],
    caption: [c.kokudo_no > 0 ? `Route ${c.kokudo_no}` : '', prefecture, text(c.image_name)].filter(Boolean).join(' · '),
    url: `https://www.road-info-prvs.mlit.go.jp/roadinfo/img/doro_gazo/pc/TIME/${file.split('/s_')[1]}`,
  }];
});

/**
 * The Japan Meteorological Agency's volcano cameras: its number for each, the
 * volcano, and where the camera stands. Places are from its list of observation
 * points (Opoint.pdf, "Parameters of Site for Volcanic Observation"). It leaves
 * out the newer cameras: of those, the ones on a summit, a pass or a crater of
 * that name are put there (no height), and the others (about 15) are left out.
 */
const VOLCANOES = [
  ['10401', 'Atosanupuri', 'the northeast foot', 43.6383, 144.465, 149],
  ['10501', 'Meakandake', 'Kamiteshibetsu', 43.2617, 144.1117, 145],
  ['10502', 'Meakandake', 'Akan-Fuji', 43.376, 144.005, null],
  ['10701', 'Taisetsuzan', 'Lake Chubetsu', 43.6233, 142.6717, 420],
  ['10702', 'Taisetsuzan', 'Asahidake Sugatami', 43.6617, 142.825, 1592],
  ['10801', 'Tokachidake', 'Shirogane farm', 43.4967, 142.6417, 714],
  ['10901', 'Tarumaesan', 'Betsubetsu River', 42.59, 141.4167, 55],
  ['11101', 'Kuttara', 'the 414 m hill', 42.4883, 141.1383, 410],
  ['11102', 'Kuttara', 'Jigokudani', 42.4985, 141.148, null],
  ['11201', 'Usuzan', 'the east shore of Lake Toya', 42.5667, 140.8933, 195],
  ['11202', 'Usuzan', 'Tsukiura', 42.6083, 140.7917, 98],
  ['11301', 'Hokkaido-Komagatake', 'Shikabe', 42.0317, 140.8133, 45],
  ['11302', 'Hokkaido-Komagatake', 'Akaigawa', 42.0133, 140.6433, 166],
  ['11303', 'Hokkaido-Komagatake', 'Kengamine', 42.0623, 140.6833, 920],
  ['11401', 'Esan', 'Takadai', 41.78, 141.1, 8],
  ['11402', 'Esan', 'the crater floor', 41.807, 141.16, null],
  ['20201', 'Iwakisan', 'Hyakuzawa', 40.6267, 140.3317, 306],
  ['20302', 'Hakkodasan', 'Jigokunuma', 40.6517, 140.849, null],
  ['20501', 'Akita-Yakeyama', 'Tsugamori', 39.956, 140.783, null],
  ['20701', 'Iwatesan', 'Kashiwadai', 39.9167, 140.9817, 452],
  ['20702', 'Iwatesan', 'Kurokurayama', 39.8617, 140.9805, null],
  ['20901', 'Chokaisan', 'Kamigo', 39.1917, 139.9467, 179],
  ['21001', 'Kurikomayama', 'Oyanagi', 38.815, 140.99, 62],
  ['21002', 'Kurikomayama', 'Tenbo Ganto', 38.9555, 140.781, null],
  ['21201', 'Zaozan', 'Togatta Onsen', 38.1267, 140.58, 353],
  ['21204', 'Zaozan', 'Kattadake', 38.1283, 140.4483, 1752],
  ['21301', 'Azumayama', 'Kaminodera', 37.7583, 140.3967, 112],
  ['21401', 'Adatarayama', 'Wakamiya', 37.655, 140.1933, 819],
  ['21402', 'Adatarayama', 'Tetsuzan', 37.635, 140.281, null],
  ['21501', 'Bandaisan', 'Kengamine', 37.66, 140.08, 810],
  ['21502', 'Bandaisan', 'Kushigamine', 37.606, 140.0853, null],
  ['30101', 'Nasudake', 'Yumoto', 37.0867, 140.0017, 740],
  ['30102', 'Nasudake', 'Hinodedaira', 37.116, 139.966, null],
  ['30201', 'Nikko-Shiranesan', 'Utagahama, Lake Chuzenji', 36.73, 139.49, 1270],
  ['30501', 'Kusatsu-Shiranesan', 'Okuyamada', 36.66, 138.535, 2168],
  ['30502', 'Kusatsu-Shiranesan', 'Ainomine', 36.635, 138.535, 2099],
  ['30504', 'Kusatsu-Shiranesan', 'Kusatsu', 36.62, 138.596, null],
  ['30601', 'Asamayama', 'Onioshi', 36.4417, 138.5367, 1345],
  ['30602', 'Asamayama', 'Oiwake', 36.3417, 138.5467, 1001],
  ['30701', 'Niigata-Yakeyama', 'Udana', 36.8583, 138.075, 1229],
  ['31001', 'Yakedake', 'Nakao Pass', 36.23, 137.5905, null],
  ['31101', 'Norikuradake', 'Norikura Kogen', 36.1217, 137.625, 1465],
  ['31201', 'Ontakesan', 'Mitake Kurosawa', 35.8467, 137.6267, 830],
  ['31202', 'Ontakesan', 'Okunoin', 35.8905, 137.4825, null],
  ['31301', 'Hakusan', 'Shiramine', 36.165, 136.635, 527],
  ['31401', 'Mount Fuji', 'Hagiwara, Gotemba', 35.31, 138.9317, 480],
  ['31501', 'Hakoneyama', 'Miyagino', 35.2533, 139.0505, 500],
  ['31502', 'Hakoneyama', 'Owakudani', 35.2442, 139.0195, null],
  ['31504', 'Hakoneyama', 'Hakone Pass', 35.185, 139.012, null],
  ['31601', 'Izu-Tobu volcanoes', 'Ohara, Ito', 34.9667, 139.1017, 40],
  ['31602', 'Izu-Tobu volcanoes', 'Osaki', 35.0083, 139.0983, 15],
  ['31701', 'Izu-Oshima', 'the northwest rim', 34.7383, 139.38, 556],
  ['31702', 'Izu-Oshima', 'north of the central crater', 34.7283, 139.395, 687],
  ['31801', 'Niijima', 'Shikine', 34.3283, 139.2167, 40],
  ['31901', 'Kozushima', 'Maehama', 34.2, 139.135, 40],
  ['32001', 'Miyakejima', 'Tsubota', 34.08, 139.5583, 31],
  ['32002', 'Miyakejima', 'Kamitsuki', 34.125, 139.5217, 36],
  ['32003', 'Miyakejima', 'the northwest crater rim', 34.0917, 139.52, 697],
  ['32101', 'Hachijojima', 'Youmegahara', 33.105, 139.785, 70],
  ['32201', 'Aogashima', 'Tedoriyama', 32.4617, 139.7633, 395],
  ['50201', 'Kujusan', 'Ueno', 33.1333, 131.225, 982],
  ['50202', 'Kujusan', 'Hosshozan’s north ridge', 33.0975, 131.236, null],
  ['50301', 'Asosan', 'Kusasenri', 32.885, 131.0517, 1139],
  ['50401', 'Unzendake', 'Nodake', 32.7417, 130.2883, 1114],
  ['50402', 'Unzendake', 'Tarukidaichi', 32.77, 130.325, 579],
  ['50501', 'Kirishimayama (Shinmoedake)', 'Inokoishi', 31.845, 130.8733, 494],
  ['50502', 'Kirishimayama (Ohachi)', 'Inokoishi', 31.845, 130.8733, 494],
  ['50507', 'Kirishimayama', 'Ohachi’s south rim', 31.8833, 130.91, 1338],
  ['50508', 'Kirishimayama', 'Takaharu', 31.9283, 131.0083, 211],
  ['50503', 'Kirishimayama', 'Hachikubo', 32.0383, 130.9317, 379],
  ['50504', 'Kirishimayama', 'Karakunidake', 31.9333, 130.8617, 1674],
  ['50505', 'Kirishimayama', 'Ebino Kogen', 31.9467, 130.845, 1193],
  ['50506', 'Kirishimayama', 'south of Ioyama', 31.945, 130.853, 1310],
  ['50601', 'Sakurajima', 'Ushine', 31.5833, 130.7833, 4],
  ['50801', 'Satsuma-Iojima', 'Iwanoue', 30.785, 130.275, 118],
  ['50901', 'Kuchinoerabujima', 'Honmura', 30.4633, 130.19, 5],
  ['51001', 'Nakanoshima', 'Yoriki', 29.8333, 129.855, 22],
  ['51002', 'Nakanoshima', 'Ontake’s summit', 29.859, 129.857, null],
  ['51101', 'Suwanosejima', 'Yoriki, Nakanoshima', 29.8333, 129.855, 22],
  ['51102', 'Suwanosejima', 'the campground', 29.6117, 129.7067, 112],
];
export const VOLCANO_PAGES = VOLCANOES.map(([code]) => `https://www.data.jma.go.jp/vois/data/obs/volcam/volcam.php?VC=${code}`);
/** Each camera's page names the folder its pictures are in, and the newest ones; a camera that is off names none. */
export const japanVolcanoes = (pages) => VOLCANOES.flatMap(([code, volcano, site, lat, lon, elev], i) => {
  const folder = /camera\/([\w-]+)\/\d{14}\.jpg/.exec(pages.get(VOLCANO_PAGES[i]) ?? '')?.[1];
  return folder ? [{ id: code, name: `${volcano} from ${site}`, lat, lon, elev, page: VOLCANO_PAGES[i], url: `https://www.data.jma.go.jp/vois/data/obs/camera/${folder}/TIME.jpg` }] : [];
});

/** The places by 5° cell, and the source's own order inside each. */
export function toCells(list) {
  const cells = new Map();
  for (const p of list) {
    const k = cellKey(p[3], p[4]);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(p);
  }
  return cells;
}

/** Places without the pictures that failed the check, and without the places left with none. */
export const without = (list, dead) => list.flatMap((p) => {
  const pictures = p[8].filter((q) => !dead.has(q[0]));
  return pictures.length ? [[...p.slice(0, 8), pictures]] : [];
});
