// The landscapes' colours (Maps section): each plant's and each kind of
// ground's, in summer, fall and winter, from the seven scenes Kaden picked
// (Dec 24 2026). The forest's own greens are the map's (terrain-colours.ts).
import type { Theme } from '../theme/tokens';
import { FIRST_SMALL, KINDS, CANOLA, COVER, HAY, WHEAT, type Kind } from '../../core/landscape/plants';
import { ARCTIC, COAST, DRY, LEAFY, MOUNTAINS, NORTH, PRAIRIE, REGIONS, type Look, type Season } from '../../core/landscape/regions';
import type { KindLook } from '../../render/effects/tree-layer';
import { mapWater } from './style';
import { mix } from './style-mix';
import { terrainColour } from './terrain-colours';

type Four = readonly [string, string, string, string];
type RGB = [number, number, number];
export const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as RGB;

/** Leaves in summer and at the height of fall (the same where there is no other), and bark or stems. */
const PLANTS: Record<Kind, { leaves: Four; fall?: Four; bark: string; twigs?: string }> = {
  fir: { leaves: ['#396745', '#396745', '#396745', '#396745'], bark: '#45362B' },
  cedar: { leaves: ['#2F5A36', '#386640', '#41704A', '#34603A'], bark: '#7A4F38' },
  spruce: { leaves: ['#2B4A3B', '#345545', '#3B5444', '#2F5040'], bark: '#5A4C40' },
  pine: { leaves: ['#5C7C3C', '#6B8A45', '#63823F', '#557338'], bark: '#B8713F' },
  larch: { leaves: ['#8DB254', '#93B55C', '#86A94F', '#9ABB62'], fall: ['#F0B323', '#E6B13A', '#F2BE3C', '#DFA326'], bark: '#6E5A49', twigs: '#A18F72' },
  leafy: { leaves: ['#5F8F3C', '#6F9D42', '#7BA848', '#568539'], fall: ['#D2401F', '#EE8A1D', '#F3BD2B', '#A92A22'], bark: '#6B5644', twigs: '#7F736A' },
  birch: { leaves: ['#93BB52', '#8FB850', '#9DC25C', '#86AE49'], fall: ['#F6CD3F', '#F4C22D', '#EDB92F', '#F7D658'], bark: '#DCD8CC', twigs: '#A9A29A' },
  windswept: { leaves: ['#46683F', '#3F5F3B', '#4D6E44', '#42623E'], bark: '#7B6A58' },
  shrub: { leaves: ['#6F8A45', '#7D9048', '#66803F', '#879A52'], fall: ['#C4432A', '#B0482F', '#D0702F', '#A83A2A'], bark: '#6A5A4A', twigs: '#7D6449' },
  sage: { leaves: ['#9DA982', '#A8B28D', '#929F78', '#B0B896'], bark: '#7A6E5E' },
  grass: { leaves: ['#90B85A', '#A5B863', '#86A951', '#B3BF6C'], fall: ['#D8A854', '#CF9A4A', '#E0B765', '#C48E42'], bark: '#7A7A40' },
  flower: { leaves: ['#E2483D', '#7E5BD0', '#FFFFFF', '#F4CF2A'], bark: '#5F8A3C' },
  fern: { leaves: ['#5B8A38', '#6D9C3F', '#4F7C33', '#649240'], fall: ['#A58A3A', '#8E8238', '#B4933F', '#7E7A36'], bark: '#24451F' },
  rock: { leaves: ['#94918D', '#8B8A86', '#A5A19B', '#85837F'], bark: '#85837F' },
  bale: { leaves: ['#D9B45F', '#D2AB55', '#E0BE6E', '#CFA850'], bark: '#D9B45F' },
  wheat: { leaves: ['#EEC65A', '#E6BA4C', '#F0CF6A', '#DDB045'], bark: '#C79A3A' },
  canola: { leaves: ['#F1DD3A', '#EAD233', '#F6E651', '#DCCB3A'], bark: '#6F9040' },
  cotton: { leaves: ['#FFFFFF', '#FBFAF4', '#FFFFFF', '#F4F2EA'], bark: '#8A8648' },
};
/** Grass that is dry even in summer. */
const DRY_GRASS: Four = ['#ECD38C', '#DCC07A', '#D0B06A', '#E4C880'];
/** Rocks in dry country are warmer. */
const DRY_ROCK: Four = ['#A08C74', '#AA967E', '#94816B', '#B0A08A'];
/** Leaves lie lighter on the light map, as the ground does. */
const LIGHTER = 0.1;

const blend = (a: Four, b: Four, t: number) => a.map((c, i) => mix(c, b[i]!, t)) as unknown as Four;

/** How each kind looks where the map is: by theme, landscape and season. */
export function kindLooks(theme: Theme, region: number, look: Look): KindLook[] {
  return KINDS.map((kind, k) => {
    const p = PLANTS[kind], winter = look.season === 'winter', down = winter && Boolean(p.twigs) && k < FIRST_SMALL;
    let leaves: Four = kind === 'fir' ? (Array(4).fill(terrainColour('forest', theme)) as unknown as Four)
      : region === DRY && kind === 'grass' ? DRY_GRASS : region === DRY && kind === 'rock' ? DRY_ROCK
        : p.fall ? blend(p.leaves, p.fall, look.turn) : p.leaves;
    // The leafy trees of the west turn yellow, not red.
    if (kind === 'leafy' && region !== LEAFY && p.fall) leaves = blend(p.leaves, [p.fall[2], p.fall[1], p.fall[2], '#D9A92C'], look.turn);
    if (winter && p.twigs) leaves = Array(4).fill(p.twigs) as unknown as Four;
    if (theme === 'light' && kind !== 'fir') leaves = leaves.map((c) => mix(c, '#FFFFFF', LIGHTER)) as unknown as Four;
    return { leaves: leaves.map(rgb) as unknown as KindLook['leaves'], bark: rgb(p.bark), bare: down, greens: kind === 'fir' };
  });
}

/** Ground colours by class: summer, fall, winter. */
type Ground = readonly [summer: string, fall: string, winter: string];
const FOREST: Partial<Record<number, Ground>> = {
  [COAST]: ['#3F6A41', '#446A3F', '#41643F'],
  [DRY]: ['#A79A5C', '#A8925A', '#A08C5C'],
  [NORTH]: ['#5A7345', '#7C6B3C', '#66693F'],
};
const LEAVES: Partial<Record<number, Ground>> = {
  [LEAFY]: ['#5F8A43', '#96683F', '#85735E'],
};
const GRASS: Partial<Record<number, Ground>> = {
  [DRY]: ['#CDB06C', '#C4A566', '#BFA268'],
  [PRAIRIE]: ['#A9B563', '#BFA25A', '#B39B66'],
  [MOUNTAINS]: ['#83A455', '#B07E3E', '#99925F'],
  [COAST]: ['#83A455', '#A78A48', '#99925F'],
};
const COMMON: Record<number, Ground> = {
  [COVER.leaf]: ['#6A9049', '#C9A03A', '#8A7D66'],
  [COVER.shrub]: ['#7D9150', '#A97A3C', '#8C8058'],
  [COVER.grass]: ['#97A864', '#B99E5A', '#A8966A'],
  [COVER.shrubTundra]: ['#7F8748', '#A8482C', '#857855'],
  [COVER.grassTundra]: ['#939A50', '#C07A35', '#94885F'],
  [COVER.bareTundra]: ['#97925F', '#9E7B52', '#918868'],
  [COVER.wetland]: ['#6B7F4B', '#96733C', '#7D7550'],
  [COVER.crops]: ['#D7B455', '#C79F45', '#B99A5B'],
  [COVER.bare]: ['#948C83', '#948C83', '#948C83'],
};
/** Streets, yards and roofs from above. The worker mixes it with the grass around by how built up a place is. */
const PAVED: Ground = ['#A39F93', '#A19A8D', '#9C968A'];
const SHRUB_DRY: Ground = ['#B7A66C', '#B49A62', '#AB9868'];
const CROPS: Record<number, Ground> = { [WHEAT]: ['#C9A64C', '#C79F45', '#B99A5B'], [CANOLA]: ['#B9BA47', '#A88A4C', '#A58D5E'], [HAY]: ['#8FAE4C', '#B79C50', '#A99260'] };
/** Fields lie side by side in the prairies; elsewhere they are pasture. */
export const CROP_SLOT = 20;
/** Classes to a landscape in the list below. */
export const SLOTS = 32;
const SEASONS: Season[] = ['summer', 'fall', 'winter'];

/** The needle trees that make up a landscape's forest, whose green it has from far off; the map's own forest green elsewhere. */
const CONIFERS: Partial<Record<number, Kind>> = { [DRY]: 'pine', [NORTH]: 'spruce', [ARCTIC]: 'spruce' };

/** How the treetops look from far off, in the ground's own list: the trees' green, not the needles and moss under them. */
export function woodsPalette(theme: Theme, ground: Uint8Array): Uint8Array {
  const out = ground.slice(), forest = terrainColour('forest', 'dark');
  for (let region = 1; region < REGIONS; region++) {
    const kind = CONIFERS[region], tops = kind ? mix(PLANTS[kind].leaves[0], PLANTS[kind].leaves[2], 0.5) : forest;
    const green = rgb(theme === 'light' ? mix(tops, '#FFFFFF', 0.12) : tops).map((v) => v * 255), at = (cover: number) => (region * SLOTS + cover) * 3;
    for (let q = 0; q < 3; q++) {
      out[at(COVER.needle) + q] = out[at(COVER.taiga) + q] = green[q]!;
      out[at(COVER.mixed) + q] = (green[q]! + ground[at(COVER.leaf) + q]!) / 2;
    }
  }
  return out;
}

/** The colour of every class in every landscape, three bytes each (`region * SLOTS + class`; crops by field from CROP_SLOT). */
export function groundPalette(theme: Theme, look: (region: number) => Look): Uint8Array {
  const out = new Uint8Array(REGIONS * SLOTS * 3);
  for (let region = 1; region < REGIONS; region++) {
    const l = look(region), at = SEASONS.indexOf(l.season);
    const forest = terrainColour('forest', 'dark');
    const needles = FOREST[region] ?? [forest, forest, forest], leaves = LEAVES[region] ?? COMMON[COVER.leaf]!;
    const of = (cover: number): Ground | null => {
      switch (cover) {
        case COVER.needle: return region === ARCTIC ? FOREST[NORTH]! : needles;
        case COVER.taiga: return FOREST[NORTH]!;
        case COVER.leaf: return leaves;
        case COVER.mixed: return [0, 1, 2].map((i) => mix(needles[i]!, leaves[i]!, 0.5)) as unknown as Ground;
        case COVER.shrub: return region === DRY ? SHRUB_DRY : COMMON[cover]!;
        case COVER.town: return PAVED;
        case COVER.grass: return GRASS[region] ?? COMMON[COVER.grass]!;
        case COVER.crops: return region === PRAIRIE ? CROPS[WHEAT]! : CROPS[HAY]!;
        case CROP_SLOT: case CROP_SLOT + 1: case CROP_SLOT + 2: return CROPS[cover - CROP_SLOT]!;
        default: return COMMON[cover] ?? null;
      }
    };
    // Under the base map's own water and glaciers, which leave out the smallest ponds.
    for (const [cover, colour] of [[COVER.water, mapWater(theme)], [COVER.ice, terrainColour('ice', theme)]] as const) out.set(rgb(colour).map((v) => Math.round(v * 255)), (region * SLOTS + cover) * 3);
    for (let cover = 1; cover < SLOTS; cover++) {
      const g = of(cover);
      if (!g) continue;
      let c = l.season === 'fall' ? mix(g[0], g[1], l.turn) : g[at]!;
      if (theme === 'light') c = mix(c, '#FFFFFF', 0.12);
      out.set(rgb(c).map((v) => Math.round(v * 255)), (region * SLOTS + cover) * 3);
    }
  }
  return out;
}
