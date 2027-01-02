// The groups of the Layers window, and the order of the layers in it (Kaden, Jan 1
// 2027). Each layer says its group and place itself (`menu` in layers/contract.ts).
import type { LayerSlots, MenuGroup } from '../../layers/contract';

export const MENU_GROUPS: { id: MenuGroup; title: string }[] = [
  { id: 'overview', title: 'Overview' },
  { id: 'snow', title: 'Snow' },
  { id: 'weather', title: 'Weather' },
  { id: 'water', title: 'Water' },
];

/** The window's layers, group by group. Layers with a page of their own (Find and Trips) are not in it. */
export function groupedLayers(layers: LayerSlots[]): { id: MenuGroup; title: string; layers: LayerSlots[] }[] {
  return MENU_GROUPS
    .map((g) => ({ ...g, layers: layers.filter((l) => !l.ownCard && l.menu?.group === g.id).sort((a, b) => a.menu!.place - b.menu!.place) }))
    .filter((g) => g.layers.length);
}

/** The same layers as one row: what a sideways swipe on the layer pill goes through. */
export const menuOrder = (layers: LayerSlots[]): LayerSlots[] => groupedLayers(layers).flatMap((g) => g.layers);
