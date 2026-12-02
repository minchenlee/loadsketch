// The course's addresses. Each lesson has its own path, /learn/3-1-retry-storm/ (the lesson's file
// name, COURSE_SLUG in src/learn/course.ts); the table of contents is /learn/. An old link with
// ?lesson=3.1 still opens the lesson, and the page then shows the lesson's own path.
// Paths are worked out from the address the page opened at, so the course also works under another
// folder (vite.config.ts base './'). Pure: no DOM.

/** The lesson ids by slug ("3-1-retry-storm" → "3.1"). */
export function idsBySlug(slugs: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(slugs).map(([id, slug]) => [slug, id]));
}

/** The course's own folder ("/learn/"), from the path of the page: the table of contents or a lesson page. */
export function courseRoot(pathname: string, bySlug: Record<string, string>): string {
  const m = pathname.match(/^(.*\/)([^/]+)\/?$/);
  if (m && bySlug[m[2]]) return m[1];
  return pathname.replace(/[^/]*$/, '');
}

/** The lesson the address names: ?lesson= first (old links), then a lesson path under the root. */
export function lessonOf(pathname: string, search: string, root: string, bySlug: Record<string, string>): string | null {
  const q = new URLSearchParams(search).get('lesson');
  if (q) return q;
  if (!pathname.startsWith(root)) return null;
  const rest = pathname.slice(root.length).replace(/\/$/, '');
  return bySlug[rest] ?? null;
}

/** The address of a lesson (or of the table of contents, for null), keeping the other parameters (lang, theme…). */
export function lessonHref(root: string, id: string | null, search: string, slugs: Record<string, string>): string {
  const q = new URLSearchParams(search);
  q.delete('lesson');
  const slug = id ? slugs[id] : undefined;
  if (id && !slug) q.set('lesson', id); // a lesson with no file (none today): the old form
  const s = q.toString();
  return (slug ? `${root}${slug}/` : root) + (s ? `?${s}` : '');
}
