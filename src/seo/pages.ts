// What search engines read without running JavaScript: the sitemap, the text of the intro and
// course pages, and one page per lesson (/learn/<slug>/). Pure string builders, no DOM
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

/** A lesson's own path: /learn/3-1-retry-storm/. */
export const lessonPath = (l: SeoLesson) => `/learn/${l.slug}/`;

/** The page title of a lesson; the course page sets the same one at run time (src/course/main.tsx). */
export const lessonTitle = (l: SeoLesson) => `${l.title}: system design lesson ${l.id} | loadsketch`;

/** A lesson's description: its first paragraph, cut at a word to at most `max` characters. */
export function lessonDescription(l: SeoLesson, max = 160): string {
  const p = l.intro[0] ?? '';
  if (p.length <= max) return p;
  const cut = p.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:—-]+$/, '')}…`;
}

/** A lesson page (/learn/<slug>/) before its script runs: links are relative to that page. */
export function lessonBody(data: SeoData, l: SeoLesson): string {
  const i = data.lessons.indexOf(l);
  const prev = data.lessons[i - 1];
  const next = data.lessons[i + 1];
  const link = (x: SeoLesson, label: string) => `<a href="../${esc(x.slug)}/">${label}: ${esc(x.id)} ${esc(x.title)}</a>`;
  return (
    '<main class="seo-static">' +
    `<p><a href="../">Learn system design by running it</a> · ${esc(l.unitTitle)}</p>` +
    `<h1>${esc(l.title)}</h1>` +
    `<p>Lesson ${esc(l.id)} · ${l.minutes} min · interactive: the simulator runs every step.</p>` +
    l.intro.map((p) => `<p>${esc(p)}</p>`).join('') +
    (l.learn.length ? `<h2>What you will learn</h2><ul>${l.learn.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : '') +
    '<p>' +
    [prev && link(prev, 'Previous'), next && link(next, 'Next'), '<a href="../../app/">Open the simulator</a>'].filter(Boolean).join(' · ') +
    '</p></main>'
  );
}

/** JSON-LD in a script tag; "<" is escaped so the text cannot end the tag. */
export function jsonLdTag(obj: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
}

const ROOT_RE = /<div id="root">(?:<main class="seo-static">[\s\S]*?<\/main>)?<\/div>/;

/**
 * A lesson page, made from the course page's HTML (empty root, or filled by learnBody): the head
 * names the lesson (title, description, canonical, og, JSON-LD) and the root holds lessonBody.
 * `deeper`: the HTML is the built /learn/index.html, whose relative asset paths ("../assets/…")
 * need one more "../" one folder down.
 */
export function lessonPage(learnHtml: string, data: SeoData, l: SeoLesson, deeper: boolean): string {
  let html = learnHtml;
  if (html.match(new RegExp(ROOT_RE, 'g'))?.length !== 1) throw new Error('seo: expected one root in the course page');
  html = html.replace(ROOT_RE, '<div id="root"></div>');
  if (deeper) html = html.replace(/(\s(?:src|href)=")\.\.\//g, '$1../../');
  const url = ORIGIN + lessonPath(l);
  const title = esc(lessonTitle(l));
  const desc = esc(lessonDescription(l));
  const one = (re: RegExp, to: string) => {
    if (html.match(new RegExp(re, 'g'))?.length !== 1) throw new Error(`seo: expected one ${re} in the course page`);
    html = html.replace(re, to);
  };
  one(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
  one(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${desc}" />`);
  one(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${title}" />`);
  one(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${desc}" />`);
  one(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${esc(url)}" />`);
  one(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${esc(url)}" />`);
  one(
    /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
    jsonLdTag({
      '@context': 'https://schema.org',
      '@type': 'LearningResource',
      name: l.title,
      description: lessonDescription(l),
      url,
      inLanguage: 'en',
      isAccessibleForFree: true,
      learningResourceType: 'Interactive lesson',
      educationalLevel: 'Beginner',
      timeRequired: `PT${l.minutes}M`,
      teaches: l.learn,
      isPartOf: { '@type': 'Course', name: 'loadsketch course: learn system design by running it', url: `${ORIGIN}/learn/` },
    }),
  );
  return fillRoot(html, lessonBody(data, l));
}
