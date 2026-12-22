import { describe, expect, it } from 'vitest';
import * as lib from './lib.mjs';

type Place = [id: string, src: string, name: string, lat: number, lon: number, elev: number | null, by: string, page: string, pictures: [url: string, caption: string, looks: string][]];
const places = (src: string, cameras: unknown): Place[] => lib.places(src, cameras as never) as Place[];

// Rows as each source gave them on Dec 22, 2026, with the fields that are read.
describe('camera helper', () => {
  it('names a direction from letters, a word or degrees, and nothing else', () => {
    expect([lib.direction('NE'), lib.direction('South'), lib.direction(178), lib.direction(359), lib.direction('B')]).toEqual(['NE', 'S', 'S', 'N', '']);
  });

  it('puts the cameras at one spot in one place, and leaves out what cannot be shown', () => {
    const got = places('x', [
      { id: 1, name: 'Pass (West)', lat: 47.4, lon: -121.4, url: 'http://a.example/1.jpg', looks: 'W' },
      { id: 2, name: 'Pass (East)', lat: 47.400001, lon: -121.4, url: 'https://a.example/2.jpg', looks: 'E' },
      { id: 3, name: 'Same picture again', lat: 48, lon: -121, url: 'https://a.example/2.jpg' },
      { id: 4, name: 'No place', lat: 0, lon: 0, url: 'https://a.example/4.jpg' },
      { id: 5, name: 'No picture', lat: 48, lon: -121, url: '' },
    ]);
    expect(got).toEqual([['1', 'x', 'Pass (West)', 47.4, -121.4, null, '', '', [['https://a.example/1.jpg', '', 'W'], ['https://a.example/2.jpg', 'Pass (East)', 'E']]]]);
  });

  it('reads Caltrans: only cameras in service, feet as metres', () => {
    const cctv = (inService: string) => ({
      cctv: {
        index: '15', inService,
        location: { district: '3', locationName: 'I-80 : Donner Summit', nearbyPlace: 'Truckee', route: 'I-80', latitude: '39.3157', longitude: '-120.3286', elevation: '7239' },
        imageData: { static: { currentImageURL: 'https://cwwp2.dot.ca.gov/data/d3/cctv/image/donner/donner.jpg' } },
      },
    });
    expect(places('ca-highways', lib.caltrans({ data: [cctv('true'), cctv('false')] }))).toEqual([
      ['3-15', 'ca-highways', 'I-80 : Donner Summit', 39.3157, -120.3286, 2206, '', '', [['https://cwwp2.dot.ca.gov/data/d3/cctv/image/donner/donner.jpg', 'I-80, near Truckee', '']]],
    ]);
  });

  it('puts the two fire cameras of one tower in one place', () => {
    const row = (n: number) => ({
      Source: 'Alert California', Location: `Antelope Mtn. (Lassen) ${n}`, lat: 40.6, lon: -120.9,
      Thumbnail_Url: `https://cameras.alertcalifornia.org/public-camera-data/Axis-Antelope${n}/latest-frame.jpg`, Webcam_URL: `https://cameras.alertcalifornia.org/?id=Axis-Antelope${n}`,
    });
    const [p, ...rest] = places('alert-california', lib.alertCalifornia([row(1), row(2), { ...row(3), Source: 'HPWREN' }]));
    expect(rest).toEqual([]);
    expect([p![0], p![2], p![8].map((q) => q[1])]).toEqual(['Axis-Antelope1', 'Antelope Mtn. (Lassen)', ['Camera 1', 'Camera 2']]);
  });

  it('tells Florida’s cameras apart by their picture: one number is used in several counties', () => {
    const row = (county: string, chan: number, lat: number) => ({ ID: '1236', DESCRIPT: `Camera in ${county}`, COUNTY: county, LATITUDE: lat, LONGITUDE: -82, IMAGE: `https://images-dis.divas.cloud/DGI/chan-${chan}_h.jpg` });
    expect(places('fl-highways', lib.florida([row('Monroe', 12462, 24.6), row('Sumter', 9399, 28.9)])).map((p) => p[0])).toEqual(['chan-12462_h', 'chan-9399_h']);
  });

  it('keeps foto-webcam.eu’s own running cameras in and around the Alps', () => {
    const cam = { id: 'brunnen', name: 'Brunnen', title: 'Vierwaldstättersee', latitude: 46.99557, longitude: 8.59863, elevation: 438, direction: 180, link: 'https://www.foto-webcam.eu/webcam/brunnen/', imgurl: 'https://www.foto-webcam.eu/webcam/brunnen/current/400.jpg', offline: false, hidden: false };
    const got = places('foto-webcam', lib.fotoWebcam({ cams: [cam, { ...cam, id: 'off', offline: true }, { ...cam, id: 'far', latitude: -54 }, { ...cam, id: 'partner', imgurl: 'https://www.terra-hd.de/x/400.jpg' }] }));
    expect(got).toEqual([['brunnen', 'foto-webcam', 'Brunnen', 46.99557, 8.59863, 438, '', cam.link, [['https://www.foto-webcam.eu/webcam/brunnen/current/720.jpg', 'Vierwaldstättersee', 'S']]]]);
  });

  it('keeps river cameras that sent a picture in the past two days, and buoys that sent any', () => {
    const now = Date.parse('2026-12-22T19:00:00Z');
    const river = { camId: 'MN_River', camName: 'Minnesota River', lat: 44.9, lng: -95.7, smallDir: 'https://usgs-nims-images.s3.amazonaws.com/720/MN_River/', hideCam: false, newestImageDT: '2026-12-22T18:00:00Z' };
    expect(places('usgs-rivers', lib.rivers([river, { ...river, camId: 'Old', newestImageDT: '2026-11-01T00:00:00Z' }], now)).map((p) => p[8][0]![0])).toEqual(['https://usgs-nims-images.s3.amazonaws.com/720/MN_River/MN_River_newest.jpg']);
    const [b, ...none] = places('noaa-buoys', lib.buoys([{ id: '41004', name: 'EDISTO - 41 NM Southeast of Charleston, SC', lat: 32.5, lng: -79.1, img: 'x.jpg' }, { id: '41008', name: 'GRAYS REEF', lat: 31.4, lng: -80.9, img: null }]));
    expect(none).toEqual([]);
    expect([b![2], b![8][0]![1]]).toEqual(['Buoy Edisto', '41 NM Southeast of Charleston, SC']);
  });

  it('reads Calgary and Toronto', () => {
    expect(places('calgary', lib.calgary([{ camera_url: { url: 'http://trafficcam.calgary.ca/loc0.jpg' }, camera_location: 'Glenmore Trail / Macleod Trail S', point: { coordinates: [-114.07159, 50.99399] } }]))[0]!.slice(0, 5))
      .toEqual(['loc0', 'calgary', 'Glenmore Trail / Macleod Trail S', 50.99399, -114.07159]);
    expect(places('toronto', lib.toronto({ features: [{ properties: { REC_ID: 8001, MAINROAD: 'YORK ST', CROSSROAD: 'BREMNER BLVD', IMAGEURL: 'http://opendata.toronto.ca/loc8001.jpg' }, geometry: { coordinates: [[-79.38, 43.64]] } }] }))[0]!.slice(0, 5))
      .toEqual(['8001', 'toronto', 'York St / Bremner Blvd', 43.64, -79.38]);
  });

  it('drops pictures that failed the check, and a place left with none', () => {
    const list = places('x', [{ id: 1, name: 'A', lat: 40, lon: -90, url: 'https://a.example/1.jpg' }, { id: 2, name: 'B', lat: 41, lon: -90, url: 'https://a.example/2.jpg' }]);
    expect((lib.without(list as never, new Set(['https://a.example/1.jpg'])) as Place[]).map((p) => p[0])).toEqual(['2']);
  });

  it('files places by 5° cell, named by its southwest corner', () => {
    const cells = lib.toCells([...places('x', [{ id: 1, name: 'A', lat: 47, lon: -121.4, url: 'https://a.example/1.jpg' }])] as never);
    expect([...cells.keys()]).toEqual(['-125_45']);
  });
});
