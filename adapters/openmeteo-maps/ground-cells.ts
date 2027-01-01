// A model's values near its own ground over a box, with that ground's height,
// for a model without pressure levels (HRDPS West): app/weather/near-ground.ts
// works its temperature and wind by height out from them. Its files' names were
// read from latest.json on Jan 1, 2027: temperature_2m and temperature_40m,
// relative_humidity_2m, and wind_speed_ and wind_direction_ at 10, 40, 80 and 120 m. The ground is
// Open-Meteo's own file for it (HSURF, there for HRDPS West).
import { MEAN_FROM, type GridRequest } from '../../core/geo/grid-request';
import { coveringRanges, type NativeBox } from '../../render/openmeteo-starter';
import { GROUND, readBoxFast, readGround } from '../../render/openmeteo-starter/om-reader';
import { regridAsync } from '../../render/openmeteo-starter/regrid';
import { groundFileUrl, stepFileUrl, type RunMetadata } from './run-metadata';

/** Values over a grid's cells, rows south to north; not a number outside the model. */
export interface GroundBox { bbox: GridRequest['bbox']; nx: number; ny: number; ground: Float32Array; values: Record<string, Float32Array> }

/** `vars`: the files' own names. A wind comes back as its east and north parts ("u_80m", "v_80m", km/h), which can be blended. */
export async function fetchGroundBox(run: RunMetadata, step: Date, vars: readonly string[], req: GridRequest): Promise<GroundBox> {
  const ranges = coveringRanges(run.model, req.bbox), mean = req.spacing >= MEAN_FROM;
  const read = async () => {
    const box = await readBoxFast(run.model, stepFileUrl(run.model, run.referenceTime, step), [...vars], ranges);
    const cells: Record<string, Float32Array> = {};
    for (const v of vars) {
      const at = /^wind_speed_(\d+m)$/.exec(v)?.[1], dir = at ? box.values[`wind_direction_${at}`] : undefined;
      if (v.startsWith('wind_direction_')) continue;
      const own = box.values[v];
      if (!own?.length) continue;
      if (!at || !dir) { cells[v] = own; continue; }
      cells[`u_${at}`] = Float32Array.from(own, (s, i) => -s * Math.sin((dir[i]! * Math.PI) / 180));
      cells[`v_${at}`] = Float32Array.from(own, (s, i) => -s * Math.cos((dir[i]! * Math.PI) / 180));
    }
    return regridAsync({ ...box, values: cells } satisfies NativeBox, Object.keys(cells), req.bbox, req.nx, req.ny, mean, NaN, true);
  };
  const [values, ground] = await Promise.all([read(),
    readGround(run.model, groundFileUrl(run.model), ranges, mean).then((box) => regridAsync(box, [GROUND], req.bbox, req.nx, req.ny, mean, NaN, true))]);
  return { bbox: req.bbox, nx: req.nx, ny: req.ny, ground: ground[GROUND]!, values };
}
