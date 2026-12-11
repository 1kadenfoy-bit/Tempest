// A fix to maplibre-contour's cache, applied as the app is built (Performance
// task 16, Dec 11). The library (BSD-3-Clause, 0.1.1; 0.2.0 has the same code)
// draws the contour lines in a worker and keeps the terrain pictures it
// downloads and decodes in a cache of `cacheSize` entries. But each time a
// cached picture is asked for, it hangs a "cancel" hook on the asker's abort
// signal and never takes it off. A contour tile's own signal lives as long as
// the tile stays in the cache, and it holds such hooks for the nine terrain
// pictures around it, so decoded pictures (about 1 MB each) stayed alive long
// after the cache had let them go: 100 to 200 MB in that worker on the phone
// tour. Here the hook is taken off once the picture has come; asking for it,
// cancelling a request still on its way and the cache's own limit work as
// before. Nothing drawn changes.
//
// The worker runs a copy of the library's own source text, so changing the
// text here changes the worker too. If an update changes the text, the build
// stops with a message instead of quietly dropping the fix.
import type { Plugin } from 'vite';

const FILE = /maplibre-contour[\\/]dist[\\/]index\.mjs$/;

const BEFORE = `            let canceled = false;
            onAbort(abortController, () => {
                var _a;
                if (result && result.abortController && !canceled) {
                    canceled = true;
                    if (--result.waiting <= 0) {
                        (_a = result.abortController) === null || _a === void 0 ? void 0 : _a.abort();
                        items.delete(key);
                    }
                }
            });
            return value;`;

const AFTER = `            let canceled = false;
            const cancel = () => {
                var _a;
                if (result && result.abortController && !canceled) {
                    canceled = true;
                    if (--result.waiting <= 0) {
                        (_a = result.abortController) === null || _a === void 0 ? void 0 : _a.abort();
                        items.delete(key);
                    }
                }
            };
            onAbort(abortController, cancel);
            /* Tempest: once the item has come (or failed), let go of the asker's signal (tools/vite-plugin-contour-fix.ts). */
            const release = () => { abortController === null || abortController === void 0 ? void 0 : abortController.signal.removeEventListener("abort", cancel); };
            value.then(release, release);
            return value;`;

/** The library's source with the fix; throws if the text it fixes is not there exactly once. */
export function fixContourCache(code: string): string {
  const at = code.indexOf(BEFORE);
  if (at < 0 || code.indexOf(BEFORE, at + 1) >= 0) {
    throw new Error('maplibre-contour changed: the cache fix in tools/vite-plugin-contour-fix.ts no longer applies. Check whether the new version still holds decoded terrain pictures, then update or remove the fix.');
  }
  return code.slice(0, at) + AFTER + code.slice(at + BEFORE.length);
}

export function contourCacheFix(): Plugin {
  return {
    name: 'tempest-contour-cache-fix',
    enforce: 'pre',
    transform(code, id) {
      if (!FILE.test(id.split('?')[0]!)) return null;
      return { code: fixContourCache(code), map: null };
    },
  };
}
