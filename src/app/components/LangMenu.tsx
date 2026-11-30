// The language choice, the same on the three pages: every registered language by its own name, the
// current one checked. The simulator lists the items in its "more" menu; the intro site and the
// course page put them in a menu of their own (LangMenu).
import { Check, Languages } from 'lucide-react';
import { getAllLocales, getLocaleInfo, t, type Lang } from '../../i18n/index.ts';
import { Menu, type MenuItem } from './Menu.tsx';

/** One item per language; `testid` prefixes each item's test id (`<testid>-<code>`). */
export function langItems(lang: Lang, pick: (code: Lang) => void, testid: string): MenuItem[] {
  return getAllLocales().map((loc) => ({
    label: loc.label,
    lang: loc.htmlLang,
    checked: loc.code === lang,
    // the check mark, or the same width of space, so the names line up
    icon: loc.code === lang ? <Check size={14} className="shrink-0" /> : <span aria-hidden className="inline-block w-[14px] shrink-0" />,
    onSelect: () => pick(loc.code),
    'data-testid': `${testid}-${loc.code}`,
  }));
}

/**
 * A button with the language icon and, where `labelClass` shows it, the current language's name; it
 * opens the list of languages.
 */
export function LangMenu({ lang, pick, testid, className = 'btn shrink-0', labelClass }: { lang: Lang; pick: (code: Lang) => void; testid: string; className?: string; labelClass: string }) {
  const current = getLocaleInfo(lang);
  return (
    <Menu items={langItems(lang, pick, testid)} className={className} align="end" aria-label={t('Language')} title={t('Language')} data-testid={testid}>
      <Languages size={16} className="shrink-0" />
      <span className={labelClass} lang={current.htmlLang}>
        {current.label}
      </span>
    </Menu>
  );
}
