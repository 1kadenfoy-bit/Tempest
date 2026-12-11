// Types for tools/lib/sections.mjs, for the TypeScript that reads it (tools/sections.test.ts).
export interface Section { title: string; brief: string; paths: string[]; except?: string[] }
export interface Sections { sections: Record<string, Section>; shared: { paths: string[] }; nobody: string[] }
export const SECTIONS_FILE: string;
export function loadSections(root?: string): Sections;
export function toRegex(glob: string): RegExp;
export function matches(file: string, globs: string[] | undefined): boolean;
export function isSpec(file: string): boolean;
export function specFiles(root?: string): string[];
export function specAreas(file: string, root?: string): string[] | null;
export function ownersOf(file: string, cfg: Sections, root?: string): string[];
export function isShared(file: string, cfg: Sections, root?: string): boolean;
export function isNobodys(file: string, cfg: Sections): boolean;
export function specsOf(area: string, root?: string): string[];
