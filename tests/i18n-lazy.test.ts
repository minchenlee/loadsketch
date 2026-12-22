// The Traditional Chinese catalog is not in the first download: what t() says before it is here, and
// that nothing in src/ brings it back in.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addEntries, withTexts, type GuessEntry } from '../src/learn/guessLog.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** src/i18n as a browser starts it: no catalog loaded. */
async function fresh() {
  vi.resetModules();
  vi.stubEnv('MODE', 'production');
  return import('../src/i18n/index.ts');
}

describe('translations on demand', () => {
  it('no file in src/ imports the catalog at the start', () => {
    const src = join(import.meta.dirname, '../src');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((f) => /^(?:import|export)\b[^;]*from\s+['"][^'"]*zh-TW\.ts['"]/m.test(readFileSync(join(src, f), 'utf8')) && !/locales/.test(f))).toEqual([]);
    expect(readFileSync(join(src, 'i18n/locales/zh-TW.ts'), 'utf8')).not.toMatch(/^import\b(?!\s+type)/m);
  });

  it('before the catalog is here: English, without contexts; the menu knows the language', async () => {
    const i = await fresh();
    i.setLang('en');
    expect(i.langLoaded('zh-TW')).toBe(false);
    expect(i.langLoaded('en')).toBe(true);
    expect(i.getLocaleInfo('zh-TW').label).toBe('繁體中文');
    expect(i.t('Off@@not-used')).toBe('Off');
    expect(i.t('Queue@@kind')).toBe('Queue');
    expect(i.t('my@@text')).toBe('my@@text');
    // a scenario saved with its old Chinese name still reads in English
    const [zh, en] = Object.entries((await import('../src/i18n/built-in.ts')).SCENARIO_NAMES_FROM_ZH)[0];
    expect(i.t(zh)).toBe(en);
    await i.loadLang('zh-TW');
    expect(i.langLoaded('zh-TW')).toBe(true);
    i.setLang('zh-TW');
    expect(i.t('Run')).toBe('執行');
    i.setLang('en');
    expect(i.t('主庫')).toBe('Primary');
  });

  it('a change of language waits for the catalog, and the last choice wins', async () => {
    const i = await fresh();
    const { whenLoaded } = await import('../src/i18n/page.ts');
    const used: string[] = [];
    whenLoaded('zh-TW', () => used.push('zh-TW'));
    expect(used).toEqual([]);
    whenLoaded('en', () => used.push('en'));
    expect(used).toEqual(['en']);
    await i.loadLang('zh-TW');
    await Promise.resolve();
    expect(used).toEqual(['en']);
    whenLoaded('zh-TW', () => used.push('zh-TW'));
    expect(used).toEqual(['en', 'zh-TW']);
  });

  it('a guess logged before a catalog came gets its text; a removed one stays removed', () => {
    const e = (id: string, measuredIn: GuessEntry['measuredIn']) => ({ id, at: '2026-12-22T00:00:00.000Z', measured: 'a', measuredIn }) as GuessEntry;
    const log = addEntries([], [e('1', { en: 'a' })]);
    const full = [e('1', { en: 'a', 'zh-TW': '甲' }), e('2', { en: 'b', 'zh-TW': '乙' })];
    expect(withTexts(log, full).map((x) => [x.id, x.measuredIn])).toEqual([['1', { en: 'a', 'zh-TW': '甲' }]]);
  });
});
