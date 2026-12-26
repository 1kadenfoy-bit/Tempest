// Ready-made pictures on the map (radar): each covers a box of Web Mercator, is
// held on the graphics chip, and is shown by name. Showing another one only
// changes which is drawn, so a row of them plays as a movie.
//
// It is painted onto the raised ground like the weather's fills. A new picture
// repaints that one painting of the ground, not the roads, woods and water
// under it: a picture in a map layer of the library's own makes it paint all of
// the ground again at every change.
import type { CustomLayerInterface, CustomRenderMethodInput, CustomTerrainRenderInput, Map as MapLibreMap } from 'maplibre-gl';
import { DrapeRevision, tileMatrix } from './terrain-drape';
import { GridSurface, frameTarget, type DrawTarget } from './surface';
import { bindTexture, blendOver } from '../webgl';

/** West x, north y, east x, south y, 0 to 1 across the world. */
export type MercBox = [number, number, number, number];

/** Rows north to south; colours not multiplied by their alpha. */
export interface Picture { box: MercBox; pixels: ImageData }
export interface ShownPicture { id: string; opacity: number }

const FRAG = `#version 300 es
precision highp float;
in vec2 v_merc;
uniform sampler2D u_picture;
uniform vec4 u_place;
uniform float u_opacity;
out vec4 fragColor;
void main() {
  vec2 uv = (v_merc - u_place.xy) / (u_place.zw - u_place.xy);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) discard;
  fragColor = texture(u_picture, uv) * u_opacity;
}`;

interface Held { box: MercBox; tex: WebGLTexture }

export class PictureLayer implements CustomLayerInterface {
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;
  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private surface = new GridSurface(FRAG, ['u_picture', 'u_place', 'u_opacity']);
  private held = new Map<string, Held>();
  private shown: ShownPicture[] = [];
  private drape = new DrapeRevision();

  constructor(readonly id: string) {}

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.gl = gl as WebGL2RenderingContext;
    // Added again after the phone took the drawing surface back: its pictures went with it, and are given again.
    this.held.clear();
    this.surface.onAdd(this.gl);
  }

  onRemove(): void {
    for (const h of this.held.values()) this.gl?.deleteTexture(h.tex);
    this.held.clear();
    this.surface.dispose();
    this.gl = null;
  }

  has(id: string): boolean { return this.held.has(id); }

  /** Hold a picture on the graphics chip, in place of the one of that name. False while there is no map to hold it. */
  put(id: string, p: Picture): boolean {
    const g = this.gl;
    if (!g) return false;
    const was = this.held.get(id);
    const tex = was?.tex ?? g.createTexture()!;
    g.bindTexture(g.TEXTURE_2D, tex);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
    // Blended edges keep their colour.
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, p.pixels);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const f of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, f, g.LINEAR);
    for (const w of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, w, g.CLAMP_TO_EDGE);
    this.held.set(id, { box: p.box, tex });
    if (this.shown.some((s) => s.id === id)) this.changed();
    return true;
  }

  drop(id: string): void {
    const h = this.held.get(id);
    if (!h) return;
    this.gl?.deleteTexture(h.tex);
    this.held.delete(id);
    if (this.shown.some((s) => s.id === id)) this.changed();
  }

  /** Draw these, the first at the bottom; a name that is not held draws nothing. */
  show(list: ShownPicture[]): void {
    if (list.length === this.shown.length && list.every((s, i) => s.id === this.shown[i]!.id && s.opacity === this.shown[i]!.opacity)) return;
    this.shown = list;
    this.offWhenEmpty();
    this.changed();
  }

  /**
   * Off the map's list while it shows nothing. A layer painted onto the raised ground that stands apart from the other
   * ones (over the buildings) costs a texture of its own for every piece of ground, also with nothing in it: 12 of
   * them, 67 MB, low over Whistler.
   */
  offWhenEmpty(): void {
    if (this.map?.getLayer(this.id)) this.map.setLayoutProperty(this.id, 'visibility', this.shown.length ? 'visible' : 'none');
  }

  private changed(): void { this.drape.changed(this.map, this.shown.some((s) => this.held.has(s.id))); }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    this.draw(gl as WebGL2RenderingContext, frameTarget(options));
  }

  /** With raised ground: the same picture into one piece of it. */
  renderToTerrainTile(gl: WebGL2RenderingContext, input: CustomTerrainRenderInput): void {
    this.draw(gl, { matrix: tileMatrix(input.tileID) });
  }

  get terrainTileRevision(): number { return this.drape.value; }

  private draw(g: WebGL2RenderingContext, target: DrawTarget): void {
    if (!this.surface.ready || !this.shown.length) return;
    const loc = this.surface.begin(g, target);
    blendOver(g);
    for (const { id, opacity } of this.shown) {
      const h = this.held.get(id);
      if (!h) continue;
      bindTexture(g, 0, h.tex, loc.u_picture);
      g.uniform4f(loc.u_place!, ...h.box);
      g.uniform1f(loc.u_opacity!, opacity);
      this.surface.box(g, ...h.box);
    }
  }
}
