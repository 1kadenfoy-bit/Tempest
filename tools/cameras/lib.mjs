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
