// The Vite plugin that writes what search engines read without running JavaScript: sitemap.xml
// in `vite build`, and the same file from the dev server (e2e runs on it).
import type { Plugin } from 'vite';
import { ENTRY_PATHS, sitemapXml } from './pages.ts';

export function seo(): Plugin {
  const sitemap = () => sitemapXml([...ENTRY_PATHS]);
  return {
    name: 'loadsketch-seo',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/sitemap.xml') return next();
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.end(sitemap());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap() });
    },
  };
}
