// The camera panel: the newest picture from each camera at a site, as issued,
// with which way it looks. Built from the grow panel; no v8 design.
import { freshUrl, looking, type CameraSite, type CameraView } from '../../core/cameras/cameras';
import { distanceKm } from '../../core/stations/stations';
import { formatDistance } from '../../core/units/format';
import { el } from '../shell/dom';

export interface CameraPanelInput {
  site: CameraSite;
  pin: { lat: number; lon: number } | null;
  now: Date;
  attribution: string;
}

function outLink(text: string, href: string): HTMLAnchorElement {
  const a = el('a', undefined, text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function viewBlock(v: CameraView, name: string, now: Date): HTMLElement {
  const block = el('figure', 'camera-view');
  block.dataset.view = v.id;
  block.dataset.picture = 'loading';
  const frame = el('div', 'camera-frame');
  const note = el('span', 'camera-status', 'Loading the picture…');
  const img = el('img');
  const way = looking(v.orientation);
  img.alt = [name, way.toLowerCase()].filter(Boolean).join(', ');
  img.decoding = 'async';
  img.addEventListener('load', () => { block.dataset.picture = 'ready'; note.remove(); });
  img.addEventListener('error', () => { block.dataset.picture = 'failed'; img.remove(); note.textContent = 'No picture from this camera just now.'; });
  img.src = freshUrl(v.imageUrl, now);
  frame.append(img, note);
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
  body.append(el('p', 'panel-note', `Newest pictures, each stamped with when it was taken. A black one with a red bar has no current picture${away}`));
  for (const v of p.site.views) body.append(viewBlock(v, p.site.name, p.now));
  const src = el('p', 'panel-note camera-source');
  src.append(document.createTextNode(`${p.attribution}. `), outLink('Open at the source', p.site.views[0]!.link));
  body.append(src);
  return body;
}
