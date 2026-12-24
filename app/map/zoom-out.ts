// The zoom-out button (Maps section): one tap from the mountain to the whole
// region around it, the next tap back to exactly where the map was. Coming
// closer by hand forgets that view, and the button offers the region again.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { icons } from '../shell/icons';

/** The region's zoom: a relief map a few hours' drive across, close enough for its mountains to stand up. */
const REGION = 8.2;
/** This much closer than the region, the map has been brought closer by hand. */
const CLOSER = 1;
/** Already this far out, the button has nothing further to show and offers to come closer. */
const FAR_OUT = REGION + 0.3;

export interface ZoomOutOptions {
  /** The region's middle: the pin, or where the map is. */
  middle(): [number, number];
  /** The zoom a place is shown at, for coming closer with no view to go back to. */
  close(): number;
}

export function setupZoomOut(map: MapLibreMap, button: HTMLElement, opts: ZoomOutOptions) {
  let back: { center: [number, number]; zoom: number; bearing: number } | null = null;
  let flying = false;

  const out = () => map.getZoom() <= FAR_OUT;
  const sync = () => {
    if (back && !flying && map.getZoom() > REGION + CLOSER) back = null;
    const closer = out();
    if (button.dataset.closer === String(closer) && button.childElementCount) return;
    button.dataset.closer = String(closer);
    button.innerHTML = closer ? icons.zoomIn : icons.zoomOut;
    button.setAttribute('aria-label', closer ? 'Come back closer' : 'See the whole region');
  };

  button.addEventListener('click', () => {
    if (out()) {
      const to = back ?? { center: opts.middle(), zoom: opts.close(), bearing: 0 };
      back = null;
      flying = true;
      map.flyTo({ ...to, duration: 1400 });
    } else {
      const c = map.getCenter();
      back = { center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing() };
      flying = true;
      map.flyTo({ center: opts.middle(), zoom: REGION, bearing: 0, duration: 1400 });
    }
  });
  map.on('moveend', () => { flying = false; sync(); });
  map.on('zoom', sync);
  sync();
}
