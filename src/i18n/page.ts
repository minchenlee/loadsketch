// The language of a page: which one it opens in, and changing it once its catalog is here.
import { langLoaded, loadLang, pickLang, type Lang } from './index.ts';

/** ?lang= first, then the saved choice, then the browser language. */
export function initialLang(): Lang {
  const q = new URLSearchParams(location.search).get('lang');
  if (q) return pickLang(q);
  try {
    const saved = localStorage.getItem('loadsketch-lang');
    if (saved) return pickLang(saved);
  } catch {
    /* private mode */
  }
  return pickLang(navigator.language);
}

let asked = 0;
/**
 * Calls `use` when the catalog of `l` is here: at once if it already is. Only the last language asked
 * for counts, so a quick second choice is not undone by a slow first one. When the catalog cannot be
 * fetched the page keeps its language and `failed` is called.
 */
export function whenLoaded(l: Lang, use: () => void, failed?: () => void): void {
  const n = ++asked;
  if (langLoaded(l)) return use();
  loadLang(l).then(
    () => {
      if (n === asked) use();
    },
    (e: unknown) => {
      console.warn(`[i18n] cannot load ${l}:`, e);
      if (n === asked) failed?.();
    },
  );
}
