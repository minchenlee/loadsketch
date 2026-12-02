// The Vite plugin that writes what search engines read without running JavaScript (src/seo/pages.ts):
// sitemap.xml, and the text inside <div id="root"> of the intro page and the course page. It runs in
// `vite build` and in the dev server, which e2e uses. The course text comes from src/seo/data.ts,
// loaded with ssrLoadModule because the course list uses import.meta.glob.
import { createServer, type Plugin, type ViteDevServer } from 'vite';
import { ENTRY_PATHS, fillRoot, homeBody, learnBody, sitemapXml, type SeoData, type SeoLesson } from './pages.ts';

const DATA = '/src/seo/data.ts';

async function load(server: ViteDevServer): Promise<SeoData> {
  const mod = (await server.ssrLoadModule(DATA)) as { seoData: () => SeoData };
  return mod.seoData();
}

export function seo(): Plugin {
  let root = process.cwd();
  let built: SeoData | null = null; // vite build: loaded once in buildStart
  let dev: ViteDevServer | null = null;
  const data = async () => built ?? load(dev!);
  const sitemap = () => sitemapXml([...ENTRY_PATHS]);
  const lessonHref = (prefix: string) => (l: SeoLesson) => `${prefix}?lesson=${l.id}`;
  return {
    name: 'loadsketch-seo',
    configResolved(c) {
      root = c.root;
    },
    configureServer(server) {
      dev = server;
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/sitemap.xml') return next();
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.end(sitemap());
      });
    },
    async buildStart() {
      if (this.meta.watchMode || dev) return;
      // A second, bare Vite server only to run the course modules; no plugins, no config file.
      const s = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
      try {
        built = await load(s);
      } finally {
        await s.close();
      }
    },
    async transformIndexHtml(html, ctx) {
      const path = ctx.path.replace(/index\.html$/, '');
      if (path === '/') return fillRoot(html, homeBody(await data(), lessonHref('./learn/')));
      if (path === '/learn/') return fillRoot(html, learnBody(await data(), lessonHref('./')));
      return html;
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap() });
    },
  };
}
