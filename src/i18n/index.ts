// Translation. The English text in the code is the message id (gettext style).
// Other languages look up the message id in their catalog and fall back to the English text.
// Disambiguated keys carry a context suffix ("Off@@not-used") stripped before display; only a
// catalog id has one, so a user's own text with "@@" is shown as written.
// Legacy Chinese message ids are mapped back to English so old design files still translate.
// Placeholders are written {name}: t('{s} s@@at', { s: 20 }).
// The Traditional Chinese catalog is large, so in a browser it is a file of its own that loadLang()
// fetches (src/i18n/page.ts does it before a page draws and before a language change). Do not import
// zh-TW.ts from src/: every page and worker would carry it. In Node and Vitest every catalog is loaded
// before this module is ready.
import { CONTEXT_IDS, SCENARIO_NAMES_FROM_ZH } from './built-in.ts';
import { canonicalLocaleTag, isLocaleFile, parseLocaleModule, type LocaleDefinition, type LocaleInfo } from './locale.ts';

export type Lang = string;
export type { LocaleInfo, LocaleDefinition };

const EN_LOCALE: LocaleDefinition = {
  code: 'en',
  label: 'English',
  intlLocale: 'en-US',
  htmlLang: 'en',
  wordSeparator: ' ',
  messages: {},
};

const ZH_FALLBACK_LOCALE: LocaleDefinition = {
  code: 'zh-TW',
  label: '繁體中文',
  intlLocale: 'zh-TW',
  htmlLang: 'zh-Hant',
  wordSeparator: '',
  messages: () => import('./zh-TW.ts').then((m) => m.ZH),
};

const LOCALES = new Map<string, LocaleDefinition>([['en', EN_LOCALE]]);
/** The catalogs at hand, by language code. */
const catalogs = new Map<string, Record<string, string>>();

function registerLocaleModule(file: string, mod: unknown, target: Map<string, LocaleDefinition>, seenLower: Set<string>): void {
  const res = parseLocaleModule(mod, file);
  if (!res.ok) {
    console.warn(`[i18n] skipping invalid locale: ${res.error}`);
    return;
  }
  const lower = res.locale.code.toLowerCase();
  const canon = canonicalLocaleTag(res.locale.code).toLowerCase();
  if (seenLower.has(lower) || seenLower.has(canon)) {
    console.warn(`[i18n] skipping duplicate locale code ${JSON.stringify(res.locale.code)} (canonical ${JSON.stringify(canonicalLocaleTag(res.locale.code))}) in ${file}`);
    return;
  }
  seenLower.add(lower);
  seenLower.add(canon);
  target.set(res.locale.code, res.locale);
}

async function scanNodeLocalesDir(dir: string, target: Map<string, LocaleDefinition>, seenLower: Set<string>): Promise<void> {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const url = await import('node:url');
  if (!fs.existsSync(dir)) return;
  for (const file of fs.readdirSync(dir).sort()) {
    if (!isLocaleFile(file)) continue;
    try {
      const mod = await import(/* @vite-ignore */ url.pathToFileURL(path.join(dir, file)).href);
      registerLocaleModule(file, mod, target, seenLower);
    } catch (err) {
      console.warn(`[i18n] failed to load locale ${file}:`, err);
    }
  }
}

// Vite / Vitest environments define import.meta.env.MODE (folded statically at build time, so
// browser/worker bundles tree-shake the Node branch and emit no node:fs import or top-level await).
if (typeof import.meta.env !== 'undefined' && import.meta.env.MODE) {
  const seenLower = new Set<string>(['en']);
  const modules = import.meta.glob('./locales/*.ts', { eager: true });
  for (const [path, mod] of Object.entries(modules).sort(([a], [b]) => a.localeCompare(b))) {
    if (!isLocaleFile(path)) continue;
    registerLocaleModule(path, mod, LOCALES, seenLower);
  }
} else {
  // Native Node.js (CLI and scripts): always scan this package's src/i18n/locales directory.
  try {
    const path = await import('node:path');
    const url = await import('node:url');
    const currentDir = path.dirname(url.fileURLToPath(import.meta.url));
    const seenLower = new Set<string>(['en']);
    await scanNodeLocalesDir(path.join(currentDir, 'locales'), LOCALES, seenLower);
  } catch (err) {
    console.warn('[i18n] failed to scan locales directory:', err);
  }
}

if (!LOCALES.has('zh-TW')) {
  LOCALES.set('zh-TW', ZH_FALLBACK_LOCALE);
}

// Order: zh-TW, en, then others sorted by code
export const LANGS: Lang[] = [];
function syncLangs(): void {
  const sorted = [...LOCALES.keys()].sort((a, b) => {
    if (a === 'zh-TW') return -1;
    if (b === 'zh-TW') return 1;
    if (a === 'en') return -1;
    if (b === 'en') return 1;
    return a.localeCompare(b);
  });
  LANGS.splice(0, LANGS.length, ...sorted);
}
syncLangs();

/** @internal Test-only helper (Vitest mode) to exercise the Node directory loader against an isolated fixture dir. */
export async function loadLocalesFromDirForTest(dir: string, opts?: { isolated?: boolean }): Promise<() => void> {
  if (typeof import.meta.env === 'undefined' || !import.meta.env.VITEST) {
    throw new Error('loadLocalesFromDirForTest is only available in Vitest test runs');
  }
  const snapshot = new Map(LOCALES);
  if (opts?.isolated) {
    LOCALES.clear();
    LOCALES.set('en', EN_LOCALE);
    LOCALES.set('zh-TW', snapshot.get('zh-TW') ?? ZH_FALLBACK_LOCALE);
  }
  const seenLower = new Set<string>();
  for (const k of LOCALES.keys()) {
    seenLower.add(k.toLowerCase());
    seenLower.add(canonicalLocaleTag(k).toLowerCase());
  }
  await scanNodeLocalesDir(dir, LOCALES, seenLower);
  syncLangs();
  const added = LANGS.filter((l) => LOCALES.get(l) !== snapshot.get(l));
  await loadAllLangs();
  return () => {
    LOCALES.clear();
    for (const [k, v] of snapshot) LOCALES.set(k, v);
    for (const l of added) catalogs.delete(l);
    syncLangs();
  };
}

export function getLocaleInfo(code = lang): LocaleInfo {
  return LOCALES.get(code) ?? LOCALES.get(pickLang(code)) ?? EN_LOCALE;
}

export function getAllLocales(): LocaleInfo[] {
  return LANGS.map((code) => LOCALES.get(code)!);
}

export function stripContext(msg: string): string {
  const i = msg.indexOf('@@');
  return i < 0 ? msg : msg.slice(0, i);
}

/** Chinese text → English: the names of the built-in scenarios, and every message once zh-TW is loaded. */
const ZH_TO_EN = new Map<string, string>(Object.entries(SCENARIO_NAMES_FROM_ZH));

/** The English name of a built-in scenario from its Traditional Chinese one (old links and saved versions have it). */
export const scenarioNameFromZh = (name: string): string | undefined => (Object.hasOwn(SCENARIO_NAMES_FROM_ZH, name) ? SCENARIO_NAMES_FROM_ZH[name] : undefined);

/** Whether t() can speak this language now. English always can. */
export const langLoaded = (l: Lang): boolean => catalogs.has(l) || typeof LOCALES.get(l)?.messages !== 'function';

const loading = new Map<Lang, Promise<void>>();
/** Fetches the catalog of a language. Rejects when it cannot. A later call tries again, but many browsers remember a failed import until the page is reloaded. */
export function loadLang(l: Lang): Promise<void> {
  const messages = LOCALES.get(l)?.messages;
  if (typeof messages !== 'function' || catalogs.has(l)) return Promise.resolve();
  let p = loading.get(l);
  if (!p) {
    p = messages()
      .then((cat) => {
        catalogs.set(l, cat);
        if (l !== 'zh-TW') return;
        for (const [en, zh] of Object.entries(cat)) if (zh && !ZH_TO_EN.has(zh)) ZH_TO_EN.set(zh, stripContext(en));
      })
      .finally(() => loading.delete(l));
    loading.set(l, p);
  }
  return p;
}
export const loadAllLangs = async (): Promise<void> => void (await Promise.all(LANGS.map(loadLang)));

const catalogOf = (l: Lang): Record<string, string> | undefined => {
  const messages = LOCALES.get(l)?.messages;
  return typeof messages === 'function' ? catalogs.get(l) : messages;
};

let lang: Lang = 'zh-TW';

export function setLang(l: Lang): void {
  lang = l;
}
export function getLang(): Lang {
  return lang;
}

function maximizeLocale(tag: string): { language: string; script?: string; region?: string } | null {
  try {
    const loc = new Intl.Locale(canonicalLocaleTag(tag)).maximize();
    return { language: loc.language, script: loc.script, region: loc.region };
  } catch {
    return null;
  }
}

/** Pick the closest registered language, or 'en'. Preserves zh* -> zh-TW, other -> en if not found. */
export function pickLang(code: string | null | undefined): Lang {
  if (!code) return 'en';
  const raw = code.trim();
  if (!raw) return 'en';
  if (LOCALES.has(raw)) return raw;

  const replacedLower = raw.replace(/_/g, '-').toLowerCase();
  const inputCanon = canonicalLocaleTag(raw).toLowerCase();
  const registered = LANGS.map((key) => ({
    key,
    lower: key.toLowerCase(),
    canon: canonicalLocaleTag(key).toLowerCase(),
    max: maximizeLocale(key),
  }));

  for (const r of registered) {
    if (r.lower === replacedLower || r.canon === inputCanon) return r.key;
  }

  // Strip trailing BCP 47 subtags progressively (e.g. zh-Hant-TW -> zh-Hant -> zh; he-IL -> he matches iw)
  const parts = inputCanon.split('-').filter(Boolean);
  for (let i = parts.length - 1; i >= 1; i--) {
    const sub = parts.slice(0, i).join('-');
    for (const r of registered) {
      if (r.lower === sub || r.canon === sub) return r.key;
    }
  }

  // Match equivalent likely subtags via Intl.Locale.maximize() (e.g. zh-Hans-CN -> zh-CN, zh-SG -> zh-CN)
  const inputMax = maximizeLocale(raw);
  if (inputMax) {
    for (const r of registered) {
      if (r.max && r.max.language === inputMax.language && r.max.script === inputMax.script && r.max.region === inputMax.region) {
        return r.key;
      }
    }
    if (inputMax.script) {
      for (const r of registered) {
        if (r.max && r.max.language === inputMax.language && r.max.script === inputMax.script) {
          return r.key;
        }
      }
    }
  }

  if (/^zh/i.test(raw) && LOCALES.has('zh-TW')) return 'zh-TW';

  const prefix = parts[0];
  if (prefix) {
    for (const r of registered) {
      if (r.canon.split('-')[0] === prefix || r.lower.split('-')[0] === prefix) return r.key;
    }
  }
  return 'en';
}

const has = (o: object, k: string) => Object.hasOwn(o, k);
/** The text of a message id with no translation: a catalog id loses its @@context, other text stays. */
const plain = (msg: string) => (CONTEXT_IDS.has(msg) ? stripContext(msg) : msg);

export function t(msg: string, vars?: Record<string, string | number>): string {
  const cat = catalogOf(lang);
  let s: string;
  if (cat && has(cat, msg) && cat[msg]) {
    s = cat[msg];
  } else if (lang === 'zh-TW') {
    s = plain(msg);
  } else {
    // English mode, or another language falling back to English (legacy Chinese ids also map to English).
    s = ZH_TO_EN.get(msg) ?? plain(msg);
  }
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (has(vars, k) ? String(vars[k]) : m)) : s;
}

/** Whether the message has a translation in the current language (English always has). */
export function translated(msg: string): boolean {
  if (lang === 'en') return true;
  const cat = catalogOf(lang);
  return !!(cat && has(cat, msg) && cat[msg]);
}

/** Marks a message for extraction without translating it here (translate it where it is shown). */
export const tx = (msg: string): string => msg;

// Node and Vitest have every language at hand from the start. MODE is folded at build time, so a
// browser or worker bundle has no top-level await here.
if (typeof import.meta.env === 'undefined' || !import.meta.env.MODE || import.meta.env.MODE === 'test') await loadAllLangs();
