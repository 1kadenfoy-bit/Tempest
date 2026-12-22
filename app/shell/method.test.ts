// Area: interface
// Every "How it's calculated" page typesets without a KaTeX error (Kaden, Dec 15 2026, Round 9:
// equations should look like typeset maths), and every page names its sources.
import katex from 'katex';
import { describe, expect, it } from 'vitest';
import * as temperature from '../../layers/temperature/method';
import * as precipitation from '../../layers/precipitation/method';
import * as wind from '../../layers/wind/method';
import * as radar from '../../layers/radar/method';
import * as avalanche from '../../layers/avalanche/method';
import * as airQuality from '../../layers/air-quality/method';
import * as clouds from '../../layers/clouds/method';
import * as sun from '../../layers/sun/method';
import * as routes from '../../layers/routes/method';

const pages = { temperature, precipitation, wind, radar, avalanche, airQuality, clouds, sun, routes };

describe('How it’s calculated pages', () => {
  for (const [name, page] of Object.entries(pages)) {
    it(`${name}: every equation and symbol is valid LaTeX`, () => {
      for (const p of page.method) {
        for (const tex of [...p.equations, ...p.terms.map((t) => t.symbol)]) {
          expect(() => katex.renderToString(tex, { throwOnError: true, strict: 'error' }), `${p.title}: ${tex}`).not.toThrow();
        }
      }
    });
    it(`${name}: names its sources`, () => {
      expect(page.sources.length).toBeGreaterThan(0);
    });
  }
});
