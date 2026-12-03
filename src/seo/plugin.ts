// The Vite plugin that writes what search engines read without running JavaScript (src/seo/pages.ts):
// sitemap.xml, the text inside <div id="root"> of the intro page and the course page, and one page
// per lesson (/learn/<slug>/index.html). It runs in `vite build` and in the dev server, which e2e
// uses. The course text comes from src/seo/data.ts, loaded with ssrLoadModule because the course
// list uses import.meta.glob.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer, type Plugin, type ViteDevServer } from 'vite';
import { ENTRY_PATHS, fillRoot, homeBody, learnBody, lessonPage, lessonPath, sitemapXml, type SeoData } from './pages.ts';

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
  const sitemap = (d: SeoData) => sitemapXml([...ENTRY_PATHS, ...d.lessons.map(lessonPath)]);
  const lessonAt = (d: SeoData, path: string) => d.lessons.find((l) => lessonPath(l) === path);
  return {
    name: 'loadsketch-seo',
    configResolved(c) {
      root = c.root;
    },
    configureServer(server) {
      dev = server;
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? '';
        if (path === '/sitemap.xml') {
          data().then((d) => {
            res.setHeader('Content-Type', 'application/xml; charset=utf-8');
            res.end(sitemap(d));
          }, next);
          return;
        }
        const m = path.match(/^\/learn\/([a-z0-9-]+)\/?$/);
        if (!m) return next();
        // A lesson page: the course page's HTML with the lesson's head and text (transformIndexHtml below).
        data()
          .then(async (d) => {
            const l = lessonAt(d, `/learn/${m[1]}/`);
            if (!l) return next();
            if (!path.endsWith('/')) {
              res.statusCode = 301;
              res.setHeader('Location', path + '/' + (req.url!.slice(path.length) || ''));
              return res.end();
            }
            const raw = await readFile(join(root, 'learn/index.html'), 'utf8');
            // the path without parameters: transformIndexHtml below finds the lesson by ctx.path
            const html = await server.transformIndexHtml(path, raw, req.originalUrl);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.end(html);
          })
          .catch(next);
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
      const d = await data();
      if (path === '/') return fillRoot(html, homeBody(d, (l) => `.${lessonPath(l)}`));
      if (path === '/learn/') return fillRoot(html, learnBody(d, (l) => `./${l.slug}/`));
      const l = lessonAt(d, path);
      if (l) return lessonPage(html, d, l, false); // dev server only: the build writes lesson pages in writeBundle
      return html;
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap(built!) });
    },
    async writeBundle(options, bundle) {
      // The built course page, with its asset paths, becomes one page per lesson one folder down.
      const page = bundle['learn/index.html'];
      if (!page || page.type !== 'asset' || !options.dir) throw new Error('seo: no learn/index.html in the build');
      const learn = String(page.source);
      for (const l of built!.lessons) {
        const dir = join(options.dir, 'learn', l.slug);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, 'index.html'), lessonPage(learn, built!, l, true));
      }
    },
  };
}
