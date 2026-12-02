// Search engines: robots.txt points at the sitemap, and the sitemap lists every page.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { seoData } from '../src/seo/data.ts';
import { ENTRY_PATHS, ORIGIN, esc, fillRoot, homeBody, learnBody, sitemapXml } from '../src/seo/pages.ts';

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
      // short enough that search results show them whole (about 70 and 160 characters)
      const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
      expect(title).toMatch(/loadsketch/);
      expect(title.length, title).toBeLessThanOrEqual(75);
      expect(desc!.length, desc).toBeLessThanOrEqual(165);
    });
  }
});

// The lesson addresses (/learn/<slug>/). A renamed lesson file changes its address and breaks old
// links: change this list only on purpose.
const SLUGS = '0-0-how-a-website-works 0-1-read-a-run 1-1-littles-law 1-2-ceiling 1-3-bounded-queues 1-4-periodic-traffic 1-5-autoscaling 2-1-hit-ratio 2-2-cache-stampede 2-3-cold-cache-restart 2-4-replication-lag 2-5-sharding 2-6-scatter-gather-quorum 3-1-retry-storm 3-2-retry-budgets 3-3-rate-limiting 3-4-load-shedding 3-5-serverless-connections 4-1-slow-dependency 4-2-gray-failure 4-3-split-brain 4-4-region-cutover 4-5-control-plane-deps 4-6-bad-deploys 5-1-queues-absorb-bursts 5-2-at-least-once 5-3-fifo-hol-blocking 5-4-dual-writes-outbox 5-5-fanout-on-write 6-1-capstone-shortener 6-2-metastable-slack 6-3-incident-stripe 6-4-oncall-drills 6-5-architect-track'.split(' ');

describe('seoData', () => {
  const data = seoData();
  it('has every lesson, with its file name as the slug', () => {
    expect(data.lessons.map((l) => l.slug)).toEqual(SLUGS);
    for (const l of data.lessons) expect(l.slug.startsWith(l.id.replace('.', '-') + '-'), l.slug).toBe(true);
  });
  it('gives every lesson English text: title, unit, first page, what it teaches', () => {
    for (const l of data.lessons) {
      expect(l.title.trim(), l.id).toBeTruthy();
      expect(l.unitTitle.trim(), l.id).toBeTruthy();
      expect(l.minutes, l.id).toBeGreaterThan(0);
      expect(l.intro.length, l.id).toBeGreaterThan(0);
      expect(l.learn.length, l.id).toBeGreaterThan(0);
      // English, not the Chinese translation
      expect([l.title, ...l.intro, ...l.learn].join(' '), l.id).not.toMatch(/[\u4e00-\u9fff]/);
    }
    expect(data.lessons.find((l) => l.id === '3.1')?.title).toBe('Retry storm');
  });
});

describe('static page text', () => {
  const data = seoData();
  const href = (l: { id: string }) => `./?lesson=${l.id}`;
  it('the course page links every lesson and has one h1', () => {
    const body = learnBody(data, href);
    expect(body.match(/<h1>/g)).toHaveLength(1);
    expect(body).toContain('<h1>Learn system design by running it</h1>');
    for (const l of data.lessons) expect(body).toContain(`href="./?lesson=${l.id}"`);
  });
  it('the intro page has the headline, one h1 and every lesson', () => {
    const body = homeBody(data, href);
    expect(body.match(/<h1>/g)).toHaveLength(1);
    expect(body).toContain('Sketch a system. Send traffic. See what breaks first.');
    expect(body.match(/<li>/g)).toHaveLength(data.lessons.length);
  });
  it('fillRoot fills the one empty root and refuses anything else', () => {
    expect(fillRoot('<body><div id="root"></div></body>', '<p>x</p>')).toBe('<body><div id="root"><p>x</p></div></body>');
    expect(() => fillRoot('<body></body>', 'x')).toThrow();
  });
});
