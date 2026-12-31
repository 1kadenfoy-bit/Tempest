// Area: data
import { expect, it } from 'vitest';
import { siteBase } from './site-files';

const PAGE = 'https://a.example/Tempest/preview/x/';
it('reads a big folder beside the page, and a preview’s shared ones from the main site', () => {
  expect(siteBase('rivers', undefined, undefined, PAGE)).toBe(PAGE);
  expect(siteBase('rivers', 'trees,rivers', '/Tempest/', PAGE)).toBe('https://a.example/Tempest/');
  expect(siteBase('ski', 'trees,rivers', '/Tempest/', PAGE)).toBe(PAGE);
  expect(siteBase('ski', '', '/Tempest/', `${PAGE}?insets=47,34`)).toBe(PAGE);
});
