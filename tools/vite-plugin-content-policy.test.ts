import { describe, expect, it } from 'vitest';
import { POLICY, contentPolicy, policyText } from './vite-plugin-content-policy';

const transform = contentPolicy().transformIndexHtml as unknown as (html: string) => string;

describe('the content policy', () => {
  it('lets only the app\u2019s own scripts run', () => {
    expect(POLICY['script-src']).not.toMatch(/unsafe-inline|'unsafe-eval'|https:|blob:|\*/);
    expect(policyText()).toContain("object-src 'none'");
  });
  it('comes before anything a page loads, and a page it cannot be put in fails the build', () => {
    const page = transform('<head><meta charset="UTF-8" /><script src="/a.js"></script></head>');
    expect(page.indexOf('Content-Security-Policy')).toBeGreaterThan(0);
    expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf('<script'));
    expect(() => transform('<head></head>')).toThrow();
  });
});
