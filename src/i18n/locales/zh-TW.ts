// Traditional Chinese locale definition.
import type { LocaleDefinition } from '../locale.ts';

export const zhTW: LocaleDefinition = {
  code: 'zh-TW',
  label: '繁體中文',
  intlLocale: 'zh-TW',
  htmlLang: 'zh-Hant',
  wordSeparator: '',
  messages: () => import('../zh-TW.ts').then((m) => m.ZH),
};

export default zhTW;
