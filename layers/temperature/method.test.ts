// "How it's calculated" for temperature: every named term appears in its
// equations, and the constants shown are the ones the code uses.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { method } from './method';
import { MIN_LEVELS } from '../../core/temperature/profile';
import { PROFILE_LEVELS } from '../../core/vocabulary';

describe('temperature method', () => {
  it('names only symbols its equations use', () => {
    for (const part of method) {
      expect(part.equations.length, part.title).toBeGreaterThan(0);
      const eq = part.equations.join(' ');
      for (const term of part.terms) {
        // Kaden, Dec 15 2026 (Round 9): equations are LaTeX now, so a range of symbols may read \ldots.
        for (const s of term.symbol.split(/,\s*|\s*…\s*|\s*\\ldots\s*/)) expect(eq, `${part.title}: ${s}`).toContain(s);
      }
    }
  });

  it('shows the constants the code uses', () => {
    const feels = readFileSync(new URL('../../core/temperature/feels-like.ts', import.meta.url), 'utf8');
    const shader = readFileSync(new URL('../../render/grid-gl/terrain-temperature-layer.ts', import.meta.url), 'utf8');
    const text = method.flatMap((p) => p.equations).join(' ');
    for (const c of ['13.12', '0.6215', '11.37', '0.3965', '0.16', '6.11', '5417.753', '273.16', '273.15', '0.5555', '17.625', '243.04']) {
      expect(text).toContain(c);
      expect(feels).toContain(c);
    }
    for (const c of ['13.12', '0.6215', '11.37', '0.3965', '5417.753', '0.5555']) expect(shader).toContain(c);
    const notes = method.map((p) => `${p.when ?? ''} ${p.note ?? ''} ${p.terms.map((t) => t.meaning).join(' ')}`).join(' ');
    expect(notes).toContain(`fewer than ${MIN_LEVELS} levels`);
    expect(notes).toContain(`${PROFILE_LEVELS.length}, from ${PROFILE_LEVELS[0]} to ${PROFILE_LEVELS[PROFILE_LEVELS.length - 1]} hPa`);
  });

  // Kaden, Dec 20 2026: four feels-like models; their shown constants are the code's.
  it('shows the feels-like models’ constants the code uses', () => {
    const read = (f: string) => readFileSync(new URL(`../../core/temperature/feels/${f}`, import.meta.url), 'utf8');
    const text = method.flatMap((p) => [...p.equations, p.note ?? '', ...p.terms.map((t) => t.meaning)]).join(' ');
    for (const c of ['36.75', '0.004', '0.0025', '0.0011', '0.8', '0.0047']) { expect(text).toContain(c); expect(read('hsda.ts')).toContain(c); }
    for (const c of ['35.7', '0.0285']) { expect(text).toContain(c); expect(read('ireq.ts')).toContain(c); }
    for (const c of ['0.308', '0.998', '50000']) { expect(text).toContain(c); expect(read('radiant.ts')).toContain(c); }
    for (const c of ['0.7', '0.97', '0.5']) expect(read('radiant.ts')).toContain(c);
  });
});
