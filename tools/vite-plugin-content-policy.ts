// Writes the app's content policy into every built page: the browser's own list
// of what the page may run and load (a Content-Security-Policy). The app shows
// text from many outside sources; it cleans that text itself (app/avalanche/
// html.ts), and this is the second lock: should something slip through, the
// browser refuses to run it. GitHub Pages cannot send headers, so it is a tag
// in the page. Built pages only: the dev server puts its own scripts in pages.
import type { Plugin } from 'vite';

export const POLICY: Record<string, string> = {
  'default-src': "'self'",
  // Only the app's own files run. WebAssembly: the weather file reader.
  'script-src': "'self' 'wasm-unsafe-eval'",
  // blob: the map library starts its helpers from memory.
  'worker-src': "'self' blob:",
  // Positions and colours are set on elements directly, and by the typeset equations.
  'style-src': "'self' 'unsafe-inline'",
  // Weather, maps and pictures come from many servers, and more are added often: any, but only over an encrypted connection.
  'connect-src': "'self' https: data: blob:",
  'img-src': "'self' https: data: blob:",
  'font-src': "'self' data:",
  'object-src': "'none'",
  'frame-src': "'none'",
  'base-uri': "'none'",
  'form-action': "'none'",
};

export const policyText = (): string => Object.entries(POLICY).map(([k, v]) => `${k} ${v}`).join('; ');

export function contentPolicy(): Plugin {
  return {
    name: 'tempest-content-policy',
    apply: 'build',
    // Right after the character set, before anything the page loads.
    transformIndexHtml(html) {
      const out = html.replace(/<meta charset="[^"]*"\s*\/?>/i, (m) => `${m}\n    <meta http-equiv="Content-Security-Policy" content="${policyText()}" />`);
      if (out === html) throw new Error('No <meta charset> to put the content policy after');
      return out;
    },
  };
}
