// What search engines read without running JavaScript: the sitemap. Pure string builders, no DOM
// and no Vite, so tests run them directly; src/seo/plugin.ts calls them in `vite` and `vite build`.

/** The site's address. Absolute URLs (sitemap, canonical, og:url) start with it. */
export const ORIGIN = 'https://loadsketch.mclee.dev';

/** The entry pages, by path. */
export const ENTRY_PATHS = ['/', '/app/', '/learn/'] as const;

/** Escapes text for HTML text and attribute values. */
export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** sitemap.xml: one <url> per path, in the order given. */
export function sitemapXml(paths: readonly string[]): string {
  const urls = paths.map((p) => `  <url><loc>${esc(ORIGIN + p)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
