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

/** A lesson as search engines see it: English text, already translated. */
export interface SeoLesson {
  id: string; // "3.1"
  slug: string; // "3-1-retry-storm": the file name, and the lesson's path under /learn/
  title: string;
  unit: number;
  unitTitle: string;
  minutes: number;
  /** The first page of the lesson, in paragraphs. */
  intro: string[];
  /** What the lesson teaches, one line each. */
  learn: string[];
}

export interface SeoData {
  units: { id: number; title: string }[];
  lessons: SeoLesson[];
}

/** The text of the static course list: one heading per unit, one link per lesson. `href` gives a lesson's link. */
function lessonList(data: SeoData, href: (l: SeoLesson) => string, h = 'h2'): string {
  return data.units
    .map((u) => {
      const items = data.lessons
        .filter((l) => l.unit === u.id)
        .map((l) => `<li><a href="${esc(href(l))}">${esc(l.id)} ${esc(l.title)}</a> · ${l.minutes} min</li>`)
        .join('');
      return items ? `<${h}>${esc(u.title)}</${h}><ul>${items}</ul>` : '';
    })
    .join('');
}

/** Puts `body` inside the page's empty <div id="root">; React replaces it when the script runs. */
export function fillRoot(html: string, body: string): string {
  const empty = '<div id="root"></div>';
  if (html.split(empty).length !== 2) throw new Error('seo: expected one empty <div id="root"></div>');
  return html.replace(empty, `<div id="root">${body}</div>`);
}

/** The intro page (/) before its script runs: the headline, the lead, and links to the simulator and every lesson. */
export function homeBody(data: SeoData, lessonHref: (l: SeoLesson) => string): string {
  return (
    '<main class="seo-static">' +
    '<h1>Sketch a system. Send traffic. See what breaks first.</h1>' +
    '<p>A system design simulator. Every request runs for real.</p>' +
    '<p><a href="./app/">Open the simulator</a> · <a href="./learn/">Course</a></p>' +
    '<h2>Learn system design by running it</h2>' +
    lessonList(data, lessonHref, 'h3') +
    '</main>'
  );
}

/** The course page (/learn/) before its script runs: the headline, what the course is, and every lesson. */
export function learnBody(data: SeoData, lessonHref: (l: SeoLesson) => string): string {
  return (
    '<main class="seo-static">' +
    '<h1>Learn system design by running it</h1>' +
    '<p>Each lesson opens a design in the simulator. Guess what happens, run it, read why, then change the design and run it again. Every number comes from the simulation, not from the text.</p>' +
    '<p><a href="../app/">Open the simulator</a> · <a href="../">loadsketch</a></p>' +
    lessonList(data, lessonHref) +
    '</main>'
  );
}
