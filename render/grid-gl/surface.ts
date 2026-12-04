// Where a grid layer draws its boxes: the flat map (one box, the camera's
// matrix, as before the globe), a terrain tile (one box, the tile's matrix),
// or MapLibre's globe (a grid of small cells over the box, placed by the globe
// code MapLibre hands the layer; render/globe.ts). The layer's fragment shader
// is the same for all three, so its colours are worked out the same way.
import type { CustomRenderMethodInput } from 'maplibre-gl';
import { GlobeGrid, VariantPrograms, isGlobe, setGlobeUniforms } from '../globe';
import { buildGlobeProgram, buildProgram, drawBox, type Uniforms } from '../webgl';

/** A camera or tile matrix (flat), or the frame's options when MapLibre draws the globe. */
export type DrawTarget = { matrix: Float32Array } | { globe: CustomRenderMethodInput };

/** The target for a frame from render(): the globe when MapLibre draws it, else its flat matrix. */
export function frameTarget(options: CustomRenderMethodInput): DrawTarget {
  return isGlobe(options) ? { globe: options } : { matrix: options.defaultProjectionData.mainMatrix as unknown as Float32Array };
}

interface Program { program: WebGLProgram; loc: Uniforms }

export class GridSurface {
  private flat: Program | null = null;
  private buffer: WebGLBuffer | null = null;
  private globe: VariantPrograms<Program> | null = null;
  private readonly grid = new GlobeGrid();
  private current: Program | null = null;
  private onGlobe = false;
  private g: WebGL2RenderingContext | null = null;

  constructor(private readonly fragment: string, private readonly uniforms: readonly string[]) {}

  onAdd(g: WebGL2RenderingContext): void {
    this.g = g;
    this.flat = buildProgram(g, this.fragment, this.uniforms);
    this.buffer = g.createBuffer();
    this.globe = new VariantPrograms((sd) => buildGlobeProgram(g, sd, this.fragment, this.uniforms), (p) => g.deleteProgram(p.program));
  }

  get ready(): boolean { return !!this.flat; }

  /** Use the program for this target and set its projection; returns its uniforms for the layer to set. */
  begin(g: WebGL2RenderingContext, target: DrawTarget): Uniforms {
    if ('globe' in target) {
      const p = this.globe!.get(target.globe.shaderData);
      g.useProgram(p.program);
      setGlobeUniforms(g, p.loc, target.globe.defaultProjectionData);
      this.current = p;
      this.onGlobe = true;
    } else {
      const p = this.flat!;
      g.useProgram(p.program);
      // Projects 0..1 web-mercator coordinates (MapLibre 6: defaultProjectionData.mainMatrix).
      g.uniformMatrix4fv(p.loc.u_matrix!, false, target.matrix);
      this.current = p;
      this.onGlobe = false;
    }
    return this.current.loc;
  }

  /** Draw one Web Mercator box (x0, y0 north-west; x1, y1 south-east) with the program begin() chose. */
  box(g: WebGL2RenderingContext, x0: number, y0: number, x1: number, y1: number): void {
    const p = this.current!;
    if (this.onGlobe) {
      g.uniform4f(p.loc.u_box!, x0, y0, x1, y1);
      this.grid.draw(g);
    } else {
      drawBox(g, p.program, this.buffer, x0, y0, x1, y1);
    }
  }

  dispose(): void {
    const g = this.g;
    if (!g) return;
    if (this.flat) g.deleteProgram(this.flat.program);
    if (this.buffer) g.deleteBuffer(this.buffer);
    this.globe?.dispose();
    this.grid.dispose(g);
    this.flat = this.current = null;
    this.buffer = null;
    this.g = null;
  }
}
