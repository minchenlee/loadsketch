// The language a page opens in, with its catalog fetched: a module that imports pageLang waits for it,
// so nothing is made or drawn in English first. Only importers wait, not their siblings: a module that
// makes text while it loads (src/app/store.ts) must import this file itself.
import { loadLang, type Lang } from './index.ts';
import { initialLang } from './page.ts';

async function load(): Promise<Lang> {
  const l = initialLang();
  try {
    await loadLang(l);
    return l;
  } catch (e) {
    console.warn('[i18n] cannot load the page language:', e);
    return 'en'; // the page works in English, and the menu can still choose `l`
  }
}
export const pageLang: Lang = await load();
