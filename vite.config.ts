import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { appManifest } from './tools/vite-plugin-app-manifest.ts';
import { contentPolicy } from './tools/vite-plugin-content-policy.ts';
import { contourCacheFix } from './tools/vite-plugin-contour-fix.ts';
import { hazeFix } from './tools/vite-plugin-haze-fix.ts';

// Cross-origin isolation lets the starter weather library share decoded data with
// its workers (SharedArrayBuffer). The same headers are sent by the preview host
// through public/_headers.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

// Who may reach the dev and preview servers. In a cloud chat, any address: the
// Claude app's live view reaches the dev server under its own (docs/sections/
// README.md, "Showing your work"). On a computer, that computer only, so other
// devices on the same Wi-Fi and pages open in its browser cannot read the
// working copy; `npm run dev -- --host` opens it to a phone when wanted.
const reach = process.env.CLAUDE_CODE_REMOTE === 'true' || process.env.CI ? { host: true, allowedHosts: true as const } : { host: 'localhost' };

// Which build this is, shown at the bottom of Settings: the commit's short
// id and when the build was made. "unknown" when git is not available.
function commit(): string {
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'unknown';
  }
}

export default defineConfig({
  define: {
    'import.meta.env.VITE_BUILD_COMMIT': JSON.stringify(commit()),
    'import.meta.env.VITE_BUILD_TIME': JSON.stringify(new Date().toISOString()),
  },
  // GitHub Pages serves the app under /Tempest/; local runs use the root.
  base: process.env.BASE_PATH ?? '/',
  plugins: [appManifest(), contentPolicy(), contourCacheFix(), hazeFix()],
  server: { headers: isolation, ...reach },
  preview: { headers: isolation, host: reach.host, port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    // A list of every built file, which the service worker keeps on install.
    manifest: 'asset-manifest.json',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        spike: resolve(import.meta.dirname, 'spike.html'),
        dataViewer: resolve(import.meta.dirname, 'data-viewer.html'),
        effects: resolve(import.meta.dirname, 'effects.html'),
      },
    },
  },
  worker: { format: 'es' },
  // maplibre-contour and maplibre-gl are left out so the two fixes above apply on the dev server too (pre-bundled files skip the app's plugins).
  optimizeDeps: { exclude: ['@openmeteo/weather-map-layer', 'maplibre-contour', 'maplibre-gl'] },
  test: {
    include: ['{core,adapters,layers,render,app,tools}/**/*.test.ts'],
    environment: 'node',
    // Kaden's phone is in BC, and so are the browser tests' pages (playwright.config.ts): the phone's zone decides when a time is named ("CET").
    env: { TZ: 'America/Vancouver' },
  },
});
