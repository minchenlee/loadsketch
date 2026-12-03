// The course as search engines see it (src/seo/pages.ts SeoData): English titles, the first page of
// each lesson and what it teaches. Uses import.meta.glob, so it runs inside Vite (the plugin loads it
// with ssrLoadModule) or Vitest, not plain node.
import { ALL_LESSONS, UNITS } from '../course/catalog.ts';
import { setLang, t } from '../i18n/index.ts';
import { COURSE_SLUG } from '../learn/course.ts';
import { stepsOf } from '../learn/lesson.ts';
import type { SeoData } from './pages.ts';

const paragraphs = (s: string) =>
  s
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

export function seoData(): SeoData {
  setLang('en');
  const lessons = ALL_LESSONS.filter((e) => e.lesson).map((e) => {
    const l = e.lesson!;
    const first = stepsOf(l)[0];
    const text = first?.kind === 'read' && first.text ? first.text : l.intro;
    const slug = COURSE_SLUG[e.id];
    if (!slug) throw new Error(`seo: lesson ${e.id} has no file`);
    return {
      id: e.id,
      slug,
      title: t(e.title),
      unit: Number(e.id.split('.')[0]),
      unitTitle: t(UNITS.find((u) => u.id === Number(e.id.split('.')[0]))?.title ?? ''),
      minutes: e.minutes,
      intro: paragraphs(t(text)),
      learn: (l.learn ?? []).map((s) => t(s)),
    };
  });
  return { units: UNITS.map((u) => ({ id: u.id, title: t(u.title) })), lessons };
}
