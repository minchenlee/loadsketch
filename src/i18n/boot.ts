// The first import of each page: the modules after it wait until the catalog of the page's language is
// here, so nothing is made or drawn in English first. Without the catalog (offline) the page is in English.
import { loadLang } from './index.ts';
import { initialLang } from './page.ts';

try {
  await loadLang(initialLang());
} catch (e) {
  console.warn('[i18n] cannot load the page language:', e);
}
