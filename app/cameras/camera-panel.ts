// The camera panel: the newest picture from each camera at a site, as issued,
// with which way it looks. Built from the grow panel; no v8 design.
import { looking, pictureUrls, type CameraSite, type CameraView } from '../../core/cameras/cameras';
import { distanceKm } from '../../core/stations/stations';
import { formatDistance } from '../../core/units/format';
import { el } from '../shell/dom';

export interface CameraPanelInput {
  site: CameraSite;
  pin: { lat: number; lon: number } | null;
  now: Date;
}

/** Wider than this many times its height, a picture is a panorama. */
const WIDE = 3;
/** Narrower than this many pixels, an answer is a stand-in for a picture that is not there (Japan's volcano cameras send 10 by 10). */
const LEAST = 32;

function outLink(text: string, href: string): HTMLAnchorElement {
  const a = el('a', undefined, text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function viewBlock(v: CameraView, name: string, now: Date, linked: boolean): HTMLElement {
  const block = el('figure', 'camera-view');
  block.dataset.view = v.id;
  block.dataset.picture = 'loading';
  const frame = el('div', 'camera-frame');
  const note = el('span', 'camera-status', 'Loading the picture…');
  const img = el('img');
  const way = looking(v.orientation);
  img.alt = [name, way.toLowerCase()].filter(Boolean).join(', ');
  img.decoding = 'async';
  const urls = pictureUrls(v.imageUrl, now);
  const tryNext = () => {
    const next = urls.shift();
    if (next) { img.src = next; return; }
    block.dataset.picture = 'failed';
    img.remove();
    note.textContent = 'No picture from this camera just now.';
  };
  img.addEventListener('load', () => {
    if (img.naturalWidth < LEAST) { tryNext(); return; }
    block.dataset.picture = 'ready';
    note.remove();
    // A panorama keeps its height and slides sideways, from its middle.
    if (img.naturalWidth > WIDE * img.naturalHeight) {
      block.dataset.shape = 'wide';
      frame.tabIndex = 0;
      frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) / 2;
    }
  });
  img.addEventListener('error', tryNext);
  img.src = urls.shift() ?? '';
  if (linked) {
    const a = outLink('', v.link);
    a.append(img);
    frame.append(a, note);
  } else frame.append(img, note);
  const words = el('figcaption', 'panel-note');
  if (way) words.append(el('strong', undefined, way));
  if (v.caption) words.append(document.createTextNode(`${way ? ' · ' : ''}${v.caption}`));
  if (v.credit) words.append(document.createTextNode(` ${v.credit}`));
  block.append(frame);
  if (words.childNodes.length) block.append(words);
  return block;
}

export function cameraPanelBody(p: CameraPanelInput): HTMLElement {
  const body = el('div', 'panel-groups camera-panel');
  const away = p.pin ? ` · ${formatDistance(distanceKm(p.pin, p.site))} from the pin` : '';
  body.append(el('p', 'panel-note', `${p.site.note}${away}`));
  for (const v of p.site.views) body.append(viewBlock(v, p.site.name, p.now, p.site.pictureOpensSource === true));
  const src = el('p', 'panel-note camera-source');
  src.append(document.createTextNode(`${p.site.attribution}. `), outLink('Open at the source', p.site.views[0]!.link));
  body.append(src);
  return body;
}
