// The card a cornice's label opens (Kaden, Dec 25 2026, from the mockup on the
// Snow whiteboard): why one is likely there, a cut through the ridge, and what
// it cannot say.
import type { CorniceFacts } from '../../core/snow/cornice-load';
import { compass } from '../../core/wind/wind';
import { formatCm, formatDateTime, formatElevation, formatSpeed } from '../../core/units/format';
import { el } from '../shell/dom';

export interface CorniceAbout {
  growing: boolean;
  /** Towards the steep side. */
  east: number; north: number;
  height: number;
  /** Metres down for each metre out on that side. */
  drop: number;
  facts: CorniceFacts;
  /** Days of wind looked back over. */
  days: number;
}

const WORDS: Record<string, string> = { N: 'north', NE: 'northeast', E: 'east', SE: 'southeast', S: 'south', SW: 'southwest', W: 'west', NW: 'northwest' };

/** A cut through the ridge, the wind from the left; its colours are in cornice.css. */
const CUT = `<svg class="cornice-cut" viewBox="0 0 334 108" role="img" aria-label="Wind carries snow over the ridge, and it hangs out over the steep side">
<path class="rock" d="M0 88 L70 70 L150 46 L166 44 L176 58 L196 88 L212 108 H0Z"/>
<path class="snow" d="M176 58 L196 88 L212 108 H296 C250 101 214 86 196 66Z"/>
<path class="snow" d="M0 76 C60 62 110 44 150 30 C176 22 206 22 214 34 C218 44 208 52 198 48 C186 44 178 48 176 58 L166 44 L150 46 L70 70 L0 88Z"/>
<path class="wind" d="M14 34 H86 M78 28 L86 34 L78 40 M52 18 H124 M116 12 L124 18 L116 24"/>
<text x="14" y="16">Wind</text><text x="226" y="34">Overhang</text><text class="soft" x="226" y="50">size not known</text></svg>`;

export function corniceCard(a: CorniceAbout): { title: string; caption: string; body: HTMLElement } {
  const side = WORDS[compass(((Math.atan2(a.east, a.north) * 180) / Math.PI + 360) % 360)]!;
  const w = a.facts.wind, from = w ? `${formatSpeed(w.speed)} from the ${WORDS[compass(w.dir)]}` : 'Light';
  const rows: [string, string][] = [
    [a.growing ? 'Strongest wind, last 24 h' : `Strongest wind, last ${a.days} days`, w && !a.growing ? `${from}, ${formatDateTime(w.at)}` : from],
    ['New snow, last 24 h', formatCm(a.facts.newSnow)],
    ['Steep side', `${side[0]!.toUpperCase()}${side.slice(1)}, ${Math.round((Math.atan(a.drop) * 180) / Math.PI)}°`],
  ];
  const cut = el('div', 'row-card'), list = el('dl', 'row-card cornice-facts');
  cut.innerHTML = CUT;
  for (const [k, v] of rows) { const row = el('div', ''); row.append(el('dt', '', k), el('dd', '', v)); list.append(row); }
  const body = el('div', 'panel-groups cornice-panel');
  body.append(
    cut, list,
    el('p', 'panel-note', `Stay well back from the edge: a cornice can break further back than you expect. This is the app’s own estimate from the wind, the snow and the shape of the ground, drawn larger than life. It does not know the size, and a ridge without a mark can have one too.`),
  );
  return { title: a.growing ? 'Cornice likely growing' : 'Cornice likely', caption: `Ridge at ${formatElevation(a.height)}`, body };
}
