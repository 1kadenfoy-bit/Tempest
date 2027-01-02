// Area: interface
import { describe, expect, it } from 'vitest';
import type { LayerSlots, MenuGroup } from '../../layers/contract';
import { groupedLayers, menuOrder } from './layer-groups';

const layer = (id: string, menu?: { group: MenuGroup; place: number }, ownCard?: boolean) => ({ id, title: id, menu, ownCard }) as unknown as LayerSlots;

describe('the Layers window', () => {
  const layers = [
    layer('routes', undefined, true),
    layer('temperature', { group: 'weather', place: 3 }),
    layer('map', { group: 'overview', place: 1 }),
    layer('precipitation', { group: 'weather', place: 1 }),
    layer('rivers', { group: 'water', place: 1 }),
  ];

  it('puts each layer in its group, in its place, and leaves out a group with none', () => {
    expect(groupedLayers(layers).map((g) => [g.title, g.layers.map((l) => l.id)])).toEqual([
      ['Overview', ['map']], ['Weather', ['precipitation', 'temperature']], ['Water', ['rivers']],
    ]);
  });

  it('a swipe follows the same order', () => {
    expect(menuOrder(layers).map((l) => l.id)).toEqual(['map', 'precipitation', 'temperature', 'rivers']);
  });
});
