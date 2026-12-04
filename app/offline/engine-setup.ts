// Hands the saving engine (app/offline/engine.ts) what it needs from the app,
// once at start-up: the current runs, the model chain, the layers' needs, the
// model cells over a box, Maps' tiles for a shape, and the base map's sizes.
// Written when combining the offline-save work (Nov 26); the engine itself is
// Data's.
import { MODELS, type ModelId } from '../../adapters/openmeteo-maps/models';
import { tilesForShape } from '../../core/geo/shape-tiles';
import { coveringRanges } from '../../render/openmeteo-starter';
import { S } from '../state';
import { saveChain, WEATHER_BOX, worldModel } from '../data/catalogue';
import { tooOld } from '../data/forecast';
import { configureSaveEngine } from './engine';
import { afterSavedChange, tidyAfterClose } from './wiring';

/**
 * The chain "auto" saves for an area: its own region's first two models
 * (task 6; HRDPS, then RDPS past its end, over BC). GDPS waits: its saved
 * steps do not match ("step size mismatch", Nov 26); Data to add it. Before
 * an area is drawn, the screen's.
 */
const chain = (bbox?: [number, number, number, number]): ModelId[] => saveChain(bbox ?? S.viewBox ?? WEATHER_BOX, (m) => !!S.runs[m] && !tooOld(m));

export function setupSaveEngine(): void {
  configureSaveEngine({
    // Regional models only: world models are not saved (see `chain`).
    runs: () => Object.fromEntries((Object.keys(S.runs) as ModelId[]).filter((m) => !worldModel(m)).map((m) => [m, S.runs[m]])),
    chain,
    layers: () => S.layers.filter((l) => !l.mapOnly).map((l) => ({ id: l.id, needs: l.saveNeeds })),
    cells: (m, bbox) => coveringRanges(MODELS[m as ModelId].mapModel, bbox).reduce((n, r) => n * (r.end - r.start), 1),
    tilesForShape: (shape, lo, hi) => tilesForShape(shape, lo, hi).map((t) => [t.z, t.x, t.y] as [number, number, number]),
    storedBytes: (tiles) => S.basemap.storedBytes(tiles),
    basemap: S.basemap,
    style: () => S.map.getStyle(),
    afterChange: () => afterSavedChange(),
  });
  // What a save cut short by the app closing left behind (in the background).
  void tidyAfterClose();
}
