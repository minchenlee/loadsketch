// Search engines: robots.txt points at the sitemap, and the sitemap lists every page.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ENTRY_PATHS, ORIGIN, esc, sitemapXml } from '../src/seo/pages.ts';

const ROOT = join(import.meta.dirname, '..');

describe('robots.txt', () => {
  it('allows everything and names the sitemap', () => {
    const txt = readFileSync(join(ROOT, 'public/robots.txt'), 'utf8');
    expect(txt).toMatch(/^User-agent: \*$/m);
    expect(txt).toMatch(/^Allow: \/$/m);
    expect(txt).toMatch(new RegExp(`^Sitemap: ${ORIGIN}/sitemap\\.xml$`, 'm'));
  });
});

describe('sitemapXml', () => {
  it('lists the entry pages as absolute URLs', () => {
    const xml = sitemapXml([...ENTRY_PATHS]);
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([`${ORIGIN}/`, `${ORIGIN}/app/`, `${ORIGIN}/learn/`]);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });
  it('escapes', () => {
    expect(esc(`a<b>&"'`)).toBe('a&lt;b&gt;&amp;&quot;&#39;');
  });
});
