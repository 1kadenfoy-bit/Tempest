// Writes manifest.webmanifest and the theme-colour meta from design/tokens.json,
// so the installed app's colours come from the tokens like everything else.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { stampServiceWorker } from './stamp-sw.ts';

interface Tokens { color: Record<string, { dark?: string }> }

export function appManifest(): Plugin {
  let outDir = '';
  const tokens = JSON.parse(readFileSync(new URL('../design/tokens.json', import.meta.url), 'utf8')) as Tokens;
  const ground = tokens.color['map-ground']?.dark ?? '#000000';
  const surface = tokens.color['surface']?.dark ?? '#000000';
  // A chat's preview installed beside the app says which one it is.
  const preview = process.env.VITE_PREVIEW;
  const name = preview ? `Tempest preview ${preview}` : 'Tempest';
  const manifest = JSON.stringify({
    // What the phone knows the app by: the address it had before it was named here, so installed copies stay the same app.
    id: `${process.env.BASE_PATH ?? '/'}`,
    name,
    short_name: name,
    description: 'Map-first mountain weather for BC',
    start_url: './',
    scope: './',
    display: 'standalone',
    orientation: 'portrait',
    background_color: ground,
    theme_color: surface,
    icons: [
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      // Android cuts icons to the phone's own shape: this one's picture keeps inside the part that is never cut.
      { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  }, null, 2);
  return {
    name: 'tempest-app-manifest',
    transformIndexHtml(html) {
      return html.replace('<meta name="theme-color" content="" />', `<meta name="theme-color" content="${surface}" />`);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.endsWith('/manifest.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json');
          res.end(manifest);
        } else next();
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest });
    },
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    // The service worker names its copy after this build's files, so a new
    // version installs as a new worker (tools/stamp-sw.ts, public/sw.js).
    closeBundle() {
      if (!outDir || !existsSync(join(outDir, 'asset-manifest.json'))) return;
      if (!stampServiceWorker(outDir)) throw new Error('public/sw.js has no "const VERSION = …;" line to stamp');
    },
  };
}
