// Where the app's own big files are. The live app and the tests read them beside
// the page. A chat preview reads the folders that are the same as the main
// site's from there instead of carrying a copy each (the site may hold 1 GB):
// .github/workflows/pages.yml names them in VITE_SHARED_FILES ("rivers,trees")
// and the main site's address in VITE_MAIN_BASE.

/** The address a folder stands at: the page's own, or the main site's. */
export function siteBase(folder: string, shared = import.meta.env.VITE_SHARED_FILES as string | undefined, main = import.meta.env.VITE_MAIN_BASE as string | undefined, page = document.baseURI): string {
  return main && shared?.split(',').includes(folder) ? new URL(main, page).href : new URL('.', page).href;
}
export const siteFile = (name: string): string => new URL(name, siteBase(name.split('/')[0]!)).href;
