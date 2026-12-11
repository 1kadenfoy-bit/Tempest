import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// The app never imports from a test page (the effects lab, the phone test
// page, the data viewer): tidying a test page must not break the app (Dec 11,
// 2026; the wind's shaping lived in the lab until then). Added to every block
// below that sets no-restricted-imports: a later block replaces an earlier
// block's rule for the same files, so each block carries the whole list.
const NO_TEST_PAGES = { group: ['**/effects-lab/**', '**/spike/**', '**/data-viewer/**'], message: 'The app never imports from a test page (effects lab, phone test page, data viewer).' };

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'design', 'docs', 'test-results', 'playwright-report', '.claude'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['**/*.ts'],
    languageOptions: { globals: { ...globals.browser } },
    // noUncheckedIndexedAccess already forces a decision at every lookup; a
    // deliberate `!` after it is allowed.
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  {
    files: ['public/*.js'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    files: ['tools/**/*.{mjs,ts}', '*.config.{js,ts}'],
    languageOptions: { globals: { ...globals.node } },
  },
  // Core logic has no UI code and never sees a provider or the renderer.
  {
    files: ['core/**/*.ts'],
    languageOptions: { globals: { ...globals.es2022 } },
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          NO_TEST_PAGES,
          { group: ['**/app/**', '**/layers/**', '**/render/**', '**/adapters/**'], message: 'core must not import UI, layers, renderer or adapters.' },
          { group: ['maplibre-gl', 'pmtiles', '@openmeteo/*'], message: 'core must not import map or provider libraries.' },
        ],
      }],
      'no-restricted-globals': ['error', 'window', 'document', 'navigator', 'localStorage'],
    },
  },
  // The PMTiles writer (saved areas) borrows the file format's tile numbering
  // (zxyToTileId, pure arithmetic) from the pmtiles package: allowed there only.
  {
    files: ['core/pmtiles/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          NO_TEST_PAGES,
          { group: ['**/app/**', '**/layers/**', '**/render/**', '**/adapters/**'], message: 'core must not import UI, layers, renderer or adapters.' },
          { group: ['maplibre-gl', '@openmeteo/*'], message: 'core must not import map or provider libraries.' },
        ],
      }],
    },
  },
  // The GPL-2.0 starter library is only reachable through render/. (Core's own
  // block above already forbids it; listing core here too replaced that block's
  // rule, so core's import rules went unchecked until Dec 3, 2026.)
  {
    files: ['app/**/*.ts', 'layers/**/*.ts', 'adapters/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          NO_TEST_PAGES,
          { group: ['@openmeteo/weather-map-layer', '@openmeteo/file-reader'], message: 'Only render/ may import the starter weather library and its file reader (rendering seam, GPL-2.0).' },
        ],
      }],
    },
  },
  {
    files: ['render/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [NO_TEST_PAGES] }] },
  },
  // The test pages themselves may share their own files.
  {
    files: ['app/effects-lab/**/*.ts', 'app/spike/**/*.ts', 'app/data-viewer/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['@openmeteo/weather-map-layer', '@openmeteo/file-reader'], message: 'Only render/ may import the starter weather library and its file reader (rendering seam, GPL-2.0).' }] }] },
  },
  // Layers never import each other.
  {
    files: ['layers/**/*.ts'],
    ignores: ['layers/contract.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          NO_TEST_PAGES,
          // The one shared file is the template every layer fills (layers/contract.ts).
          { regex: '^\\.\\./(?!\\.\\.|contract$)|/layers/(?!contract$)', message: 'Layers never import each other; go through core.' },
          { group: ['@openmeteo/weather-map-layer', '@openmeteo/file-reader'], message: 'Only render/ may import the starter weather library and its file reader.' },
        ],
      }],
    },
  },
);
