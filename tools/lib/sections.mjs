// Which area owns a file, and which browser tests belong to an area: the one
// reader of docs/sections/sections.json, shared by tools/check-section.mjs,
// tools/test-plan.mjs and the unit test that every file has an owner
// (tools/sections.test.ts).
//
// A browser test file names its own area(s) on its first line:
//
//   // Area: weather
//   // Area: weather, effects
//   // Area: shared            (the whole app: runs with no area first)
//
// so a new test file needs no edit to sections.json, the file every chat used
// to change (Dec 11, 2026: three chats at once, docs/working.md).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;

export const SECTIONS_FILE = 'docs/sections/sections.json';

/** sections.json, read once. */
export function loadSections(root = ROOT) {
  return JSON.parse(readFileSync(join(root, SECTIONS_FILE), 'utf8'));
}

/** A path pattern: * is any characters but /, ** is any depth. */
export const toRegex = (glob) => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '@@').replace(/\*/g, '[^/]*').replace(/@@/g, '.*')}$`);
export const matches = (file, globs) => (globs ?? []).some((g) => toRegex(g).test(file));

export const isSpec = (f) => /^e2e\/[^/]+\.spec\.ts$/.test(f);

/** Every browser test file, sorted. */
export function specFiles(root = ROOT) {
  return readdirSync(join(root, 'e2e')).filter((f) => f.endsWith('.spec.ts')).map((f) => `e2e/${f}`).sort();
}

/** The areas a test file names on its first line (`// Area: a, b`), or null when it names none. */
export function specAreas(file, root = ROOT) {
  let first;
  try { first = readFileSync(join(root, file), 'utf8').split('\n', 1)[0]; } catch { return null; }
  const m = first.match(/^\/\/ Area: ([a-z, -]+)$/);
  return m ? m[1].split(',').map((s) => s.trim()).filter(Boolean) : null;
}

/** The area keys that own a file (a test file: the areas on its first line; any other: sections.json). */
export function ownersOf(file, cfg, root = ROOT) {
  if (isSpec(file)) return (specAreas(file, root) ?? []).filter((a) => a !== 'shared');
  return Object.entries(cfg.sections).filter(([, s]) => matches(file, s.paths) && !matches(file, s.except)).map(([k]) => k);
}

/** A file no area owns but that is listed as shared (or a test file marked `shared`). */
export function isShared(file, cfg, root = ROOT) {
  if (isSpec(file)) return (specAreas(file, root) ?? []).includes('shared');
  return matches(file, cfg.shared.paths);
}

/** Kaden's design files: nobody edits them. */
export const isNobodys = (file, cfg) => matches(file, cfg.nobody);

/** The browser test files of an area. */
export function specsOf(area, root = ROOT) {
  return specFiles(root).filter((f) => (specAreas(f, root) ?? []).includes(area));
}
