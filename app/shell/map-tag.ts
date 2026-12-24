// A tag on the map (the always-3D mockup): a rounded pill with a value on its
// own colour, then the name of the place it belongs to. The pin wears one, and
// so does each peak named with its value (app/map/peaks.ts).
import { inkOn } from '../../core/color/ink';
import { el } from './dom';

export interface TagValue { text: string; color?: string | undefined }

/** The value on its colour, in the ink that reads on it; quiet for a value with no colour ("Dry"). */
export function valueChip(v: TagValue): HTMLElement {
  const chip = el('strong', 'value-chip', v.text);
  if (v.color) {
    chip.style.background = v.color;
    chip.style.color = `var(--on-${inkOn(v.color) === 'dark' ? 'data' : 'fill'})`;
  }
  return chip;
}
