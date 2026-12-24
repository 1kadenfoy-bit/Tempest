// Which ink reads on a data colour: dark or white, whichever stands out more
// (WCAG's contrast ratio). Data colours run from near white to near black, so
// no single ink works on all of them.

/** The red, green and blue (0 to 255) of a "#rrggbb" or "rgb(r,g,b)" colour; null for anything else. */
function rgbOf(color: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex) { const n = parseInt(hex[1]!, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(color.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** WCAG's relative luminance, 0 (black) to 1 (white). */
export function luminance([r, g, b]: readonly [number, number, number]): number {
  const part = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b);
}

/** The near-black the app writes on pale data colours has this luminance (tokens' on-data, #0E1B24). */
const DARK = 0.0102;

/** "dark" or "light": the ink with the better contrast on this colour. A colour it cannot read takes dark. */
export function inkOn(color: string): 'dark' | 'light' {
  const c = rgbOf(color);
  if (!c) return 'dark';
  const l = luminance(c);
  return (l + 0.05) / (DARK + 0.05) >= 1.05 / (l + 0.05) ? 'dark' : 'light';
}
