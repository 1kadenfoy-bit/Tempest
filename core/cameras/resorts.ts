// BC's ski resorts with a live camera page of their own. Their pictures are
// theirs and not open data, so the app shows none: a marker opens the resort's
// page (Kaden, Dec 21, 2026: "Markers that open the resort's page").
//
// Places are from BC Geographical Names (the resort, else the mountain or pass
// it is on); Fernie and Kimberley have no entry there and stand at the
// resort's base. Every page was opened on Dec 22, 2026 and is the resort's
// own, except Whistler Blackcomb's, which answers only a person's browser (its
// address is the one search engines list).

export interface ResortCameras {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** The resort's own live camera page. */
  page: string;
}

export const RESORTS: readonly ResortCameras[] = [
  { id: 'whistler-blackcomb', name: 'Whistler Blackcomb', lat: 50.0592, lon: -122.9569, page: 'https://www.whistlerblackcomb.com/the-mountain/mountain-conditions/mountain-cams' },
  { id: 'cypress', name: 'Cypress Mountain', lat: 49.4128, lon: -123.1936, page: 'https://www.cypressmountain.com/webcams' },
  { id: 'grouse', name: 'Grouse Mountain', lat: 49.3792, lon: -123.0819, page: 'https://www.grousemountain.com/web-cams' },
  { id: 'seymour', name: 'Mt Seymour', lat: 49.3667, lon: -122.9478, page: 'https://mtseymour.ca/the-mountain/todays-conditions-hours' },
  { id: 'sasquatch', name: 'Sasquatch Mountain', lat: 49.3769, lon: -121.9353, page: 'https://sasquatchmountain.ca/webcams/' },
  { id: 'manning-park', name: 'Manning Park', lat: 49.0667, lon: -120.8833, page: 'https://manningpark.com/webcams/' },
  { id: 'mount-washington', name: 'Mount Washington', lat: 49.7383, lon: -125.3047, page: 'https://www.mountwashington.ca/webcams/' },
  { id: 'big-white', name: 'Big White', lat: 49.7214, lon: -118.9278, page: 'https://www.bigwhite.com/mountain-conditions/webcams' },
  { id: 'silverstar', name: 'SilverStar', lat: 50.3572, lon: -119.0594, page: 'https://www.skisilverstar.com/the-mountain/webcams/' },
  { id: 'sun-peaks', name: 'Sun Peaks', lat: 50.8844, lon: -119.8794, page: 'https://www.sunpeaksresort.com/ski-ride/weather-conditions-cams/webcams' },
  { id: 'revelstoke', name: 'Revelstoke', lat: 50.9636, lon: -118.0892, page: 'https://www.revelstokemountainresort.com/mountain/conditions/webcams/' },
  { id: 'kicking-horse', name: 'Kicking Horse', lat: 51.2999, lon: -117.0545, page: 'https://kickinghorseresort.com/conditions/mountain-cam/' },
  { id: 'panorama', name: 'Panorama', lat: 50.4583, lon: -116.2375, page: 'https://www.panoramaresort.com/panorama-today/mountain-webcams/' },
  { id: 'kimberley', name: 'Kimberley', lat: 49.6876, lon: -115.9985, page: 'https://skikimberley.com/conditions/mountain-cam/' },
  { id: 'fernie', name: 'Fernie', lat: 49.4627, lon: -115.0873, page: 'https://skifernie.com/conditions/mountain-cam/' },
  { id: 'red', name: 'RED Mountain', lat: 49.0919, lon: -117.8211, page: 'https://www.redresort.com/report/' },
];
