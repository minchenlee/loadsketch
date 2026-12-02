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

describe('entry pages', () => {
  const pages = [
    { file: 'index.html', path: '/', types: ['WebSite', 'SoftwareApplication'] },
    { file: 'app/index.html', path: '/app/', types: ['WebApplication'] },
    { file: 'learn/index.html', path: '/learn/', types: ['Course'] },
  ];
  for (const p of pages) {
    it(`${p.file}: canonical, English, and JSON-LD that parses`, () => {
      const html = readFileSync(join(ROOT, p.file), 'utf8');
      expect(html).toMatch(/<html lang="en"/);
      const canon = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map((m) => m[1]);
      expect(canon).toEqual([ORIGIN + p.path]);
      const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
      expect(blocks).toHaveLength(1);
      expect(blocks[0]['@context']).toBe('https://schema.org');
      const nodes = blocks[0]['@graph'] ?? [blocks[0]];
      expect(nodes.map((n: { '@type': string }) => n['@type'])).toEqual(p.types);
      const desc = html.match(/<meta name="description" content="([^"]*)"/)?.[1];
      for (const n of nodes) if (n.description) expect(n.description).toBe(desc);
    });
  }
});
