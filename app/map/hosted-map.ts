// Protomaps' hosted map (task 5, docs/tasks/globe.md): where it is and its key.
// The key comes from the repository variable ProtomapsAPIKey, put into the build
// as VITE_PROTOMAPS_KEY by the publish (.github/workflows/pages.yml); it is
// never typed into the code. Protomaps locks it to the app's addresses.

/**
 * Protomaps' hosted map: the same Basemap layers, version 4, as our own files
 * (docs/05-data-sources.md). Its key is locked to the app's addresses.
 */
export const HOSTED_TILES = 'https://api.protomaps.com/tiles/v4/';

/**
 * The hosted map's key, or null to read our own files only: no key in this
 * build, or an automated browser (the tests). `?basemap=own` asks for our own
 * files, to compare; `?basemap=hosted` lets an automated browser use the key.
 */
export function hostedKey(search: string = typeof location === 'undefined' ? '' : location.search, key = import.meta.env.VITE_PROTOMAPS_KEY as string | undefined): string | null {
  if (!key) return null;
  const ask = new URLSearchParams(search).get('basemap');
  if (ask === 'own') return null;
  if (ask !== 'hosted' && typeof navigator !== 'undefined' && navigator.webdriver) return null;
  return key;
}
