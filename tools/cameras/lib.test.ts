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

  it('reads the provinces’ lists from Esri Canada’s copies: running cameras, and Calgary’s left to Calgary', () => {
    const row = { Id: 9, Location: 'Hwy 2: South of Hwy 581 near Carstairs', Url: 'https://511.alberta.ca/map/Cctv/9', Status: 'Enabled', Source: 'WOOD', Description: 'South (road)', lat: 51.55, lon: -114.03 };
    const got = places('ab-511', lib.canada511([row, { ...row, Url: 'https://511.alberta.ca/map/Cctv/10', Status: 'Disabled' }, { ...row, Url: 'https://511.alberta.ca/map/Cctv/406', Source: 'Calgary' }]));
    expect(got).toEqual([['9', 'ab-511', row.Location, 51.55, -114.03, null, '', '', [[row.Url, '', 'S']]]]);
    expect(places('nb-511', lib.canada511([{ Id: 13, Location: 'Meductic Route 2', Url: 'https://511.gnb.ca/map/Cctv/16', lat: 46, lon: -67.5 }]))).toHaveLength(1);
  });

  it('reads a province’s 511 list: every running view of a camera, in one place', () => {
    const view = (id: number, status = 'Enabled') => ({ Id: id, Url: `https://511on.ca/map/Cctv/${id}`, Status: status, Description: id === 815 ? '' : 'Eastbound' });
    const json = [{ Id: 455, Roadway: 'Highway 407', Direction: 'Unknown', Latitude: 43.992, Longitude: -78.6864, Location: 'Highway 407 East of Bethesda', Views: [view(815), view(816), view(817, 'Disabled')] }];
    expect(places('on-511', lib.roads511(json))).toEqual([
      ['455', 'on-511', 'Highway 407 East of Bethesda', 43.992, -78.6864, null, '', '', [['https://511on.ca/map/Cctv/815', '', ''], ['https://511on.ca/map/Cctv/816', 'Eastbound', '']]],
    ]);
  });

  it('puts every Nova Scotia camera at its place, the two of a bridge together', () => {
    const got = places('ns-highways', lib.novaScotia());
    expect(got.length).toBe(51);
    expect(got.find((p) => p[0] === 'Seal Island')![8].map((q) => q[1])).toEqual(['West', 'East']);
    for (const p of got) expect(p[3] > 43.3 && p[3] < 47.1 && p[4] > -66.5 && p[4] < -59.6, p[2]).toBe(true);
  });

  it('reads Vancouver’s pictures from each crossing’s page', () => {
    const row = { mapid: 'TCM005', name: 'Cambie Bridge', url: 'https://trafficcams.vancouver.ca/cambiebridge.htm', geo_point_2d: { lon: -123.114909, lat: 49.270967 } };
    const page = '<div class="camera">\n <p><strong>North</strong></p>\n<img src="cameraimages/CambieBridgeNorth.jpg" alt="x" /></div> <p><strong>South</strong></p>\n<img src="cameraimages/CambieBridgeSouth.jpg" />';
    expect(places('vancouver', lib.vancouver([row, { ...row, url: 'https://trafficcams.vancouver.ca/gone.htm' }], new Map([[row.url, page]])))).toEqual([
      ['TCM005', 'vancouver', 'Cambie Bridge', 49.27097, -123.11491, null, '', row.url, [['https://trafficcams.vancouver.ca/cameraimages/CambieBridgeNorth.jpg', '', 'N'], ['https://trafficcams.vancouver.ca/cameraimages/CambieBridgeSouth.jpg', '', 'S']]],
    ]);
  });

  it('reads Kyrgyzstan’s running cameras from the page', () => {
    const a = (alive: number) => `<a href="/en/camera/Suusamyr" data-name="Suusamyr" class="video-grid-item" data-preview="/camera/Suusamyr/preview.jpg" data-lat="42.218770" data-lon="73.696887" data-alive="${alive}"><span><i>13</i></span><div class="video-title">Suusamyr</div></a>`;
    expect(places('kyrgyzstan', lib.kyrgyzstan(a(1)))).toEqual([['Suusamyr', 'kyrgyzstan', 'Suusamyr', 42.21877, 73.69689, null, '', 'https://kg.camera/en/camera/Suusamyr', [['https://kg.camera/camera/Suusamyr/preview.jpg', '', '']]]]);
    expect(lib.kyrgyzstan(a(0))).toEqual([]);
  });

  it('keeps the Open Data Hub’s free cameras, each feratel one once', () => {
    const cam = (Source: string, Id: string, ImageUrl: string, License = 'CC0') => ({
      Id, Source, Active: true, LicenseInfo: { License, ClosedData: false }, GpsInfo: [{ Latitude: 47.375, Longitude: 12.589, Altitude: 1984 }],
      'Detail.de.Title': 'Zwölferkogel', ImageGallery: [{ ImageUrl }], 'ContactInfos.de.Url': 'https://www.feratel.com/webcams/x-5278',
    });
    const thumb = 'http://wtvthmb.feratel.com/thumbnails/5278.jpeg?t=38&design=v5';
    const json = { Items: [cam('feratel', 'F1', thumb), cam('dss', 'D1', `${thumb}&dcsdesign=x`), cam('dss', 'D2', 'https://vrealcam.com/a/latest.jpg'), cam('idm', 'I1', 'https://a.example/1.jpg', '')] };
    expect(places('feratel', lib.feratel(json))).toEqual([['5278', 'feratel', 'Zwölferkogel', 47.375, 12.589, 1984, '', 'https://www.feratel.com/webcams/x-5278', [['https://wtvthmb.feratel.com/thumbnails/5278.jpeg?t=38&design=v5', '', '']]]]);
    expect(places('dolomites', lib.dolomites(json)).map((p) => [p[0], p[6]])).toEqual([['D2', 'Dolomiti Superski']]);
  });

  it('reads Japan’s highway and volcano cameras, with TIME where each picture’s time goes', () => {
    const cam = (file: string) => ({
      doro_gazo_joho_kanri_id: '811C200101', gis_point: ['140.364438390416', '42.4982926115278'], image_name: '長万部町大浜情報板', kokudo_no: 5,
      shozaichi_en: 'Ohama, Oshamanbe Town, Yamakoshi County, Hokkaido Prefecture', fileList: [{ kiki_jotai_cd: 1, file }],
    });
    expect(places('jp-highways', lib.japanRoads({ '30005&国道5号': [{ R_30005: cam('20261223075500/s_811C200101.jpeg') }, { R_30005: cam('s_no_data.jpeg') }] }))).toEqual([
      ['811C200101', 'jp-highways', 'Ohama, Oshamanbe Town', 42.49829, 140.36444, null, '', '', [['https://www.road-info-prvs.mlit.go.jp/roadinfo/img/doro_gazo/pc/TIME/811C200101.jpeg', 'Route 5 · Hokkaido · 長万部町大浜情報板', '']]],
    ]);
    const page = lib.VOLCANO_PAGES.find((p) => p.endsWith('=30601'))!;
    const got = places('jp-volcanoes', lib.japanVolcanoes(new Map([[page, 'file_array[0]="../camera/306_820078B4/20261223081200.jpg";']])));
    expect(got.map((p) => [p[2], p[5], p[8][0]![0]])).toEqual([['Asamayama from Onioshi', 1345, 'https://www.data.jma.go.jp/vois/data/obs/camera/306_820078B4/TIME.jpg']]);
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
