// The language menu on the three pages (simulator, intro site, course): every language is listed by
// its own name, the current one checked; a choice is saved and kept after a reload.
// The shared e2e server loads only the built-in languages (playwright.config.ts), so these tests run
// their own Vite server with every file in src/i18n/locales/, Spanish included.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { createServer } from 'vite';

test.describe.configure({ mode: 'serial' });

let server: Awaited<ReturnType<typeof createServer>> | undefined;
let cacheDir = '';
let base = '';

test.beforeAll(async () => {
  test.setTimeout(120_000);
  delete process.env.LOADSKETCH_E2E_LOCALES;
  cacheDir = mkdtempSync(join(tmpdir(), 'loadsketch-vite-lang-'));
  server = await createServer({
    configFile: join(import.meta.dirname, '..', 'vite.config.ts'),
    cacheDir,
    server: { host: '127.0.0.1', port: 0, strictPort: false },
  });
  await server.listen();
  base = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await server?.close();
  if (cacheDir) rmSync(cacheDir, { recursive: true, force: true });
});

/** A page's language menu: the button that opens it, and the test id prefix of its items. */
type LangMenu = { button: string; items: string };

/** Open the menu and choose `code`. */
const choose = async (page: Page, { button, items: menu }: LangMenu, code: string) => {
  await page.getByTestId(button).click();
  await page.getByTestId(`${menu}-${code}`).click();
};

/** The menu lists every language (at least en, es, zh-TW) by its own name, with `code` checked. */
const listed = async (page: Page, { button, items: menu }: LangMenu, code: string) => {
  await page.getByTestId(button).click();
  const items = page.locator(`[data-testid^="${menu}-"][role="menuitemradio"]`);
  expect(await items.count()).toBeGreaterThanOrEqual(3);
  await expect(page.getByTestId(`${menu}-es`)).toHaveText('Español');
  await expect(page.getByTestId(`${menu}-en`)).toHaveText('English');
  await expect(page.getByTestId(`${menu}-zh-TW`)).toHaveText('繁體中文');
  await expect(page.locator(`[data-testid^="${menu}-"][aria-checked="true"]`)).toHaveCount(1);
  await expect(page.getByTestId(`${menu}-${code}`)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(items).toHaveCount(0);
};

/** Spanish, then Traditional Chinese, then English; each kept after a reload. */
async function roundTrip(page: Page, url: string, menu: LangMenu, ready: () => Promise<void>) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + url);
  await page.evaluate(() => localStorage.removeItem('loadsketch-lang'));
  // no ?lang= and nothing saved: the browser's language (zh-TW in playwright.config.ts)
  await page.goto(base + url);
  await ready();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
  await listed(page, menu, 'zh-TW');
  for (const [code, html] of [
    ['es', 'es'],
    ['zh-TW', 'zh-Hant'],
    ['en', 'en'],
  ]) {
    await choose(page, menu, code);
    await expect(page.locator('html')).toHaveAttribute('lang', html);
    expect(await page.evaluate(() => localStorage.getItem('loadsketch-lang'))).toBe(code);
    await page.reload();
    await ready();
    await expect(page.locator('html')).toHaveAttribute('lang', html);
    await listed(page, menu, code);
  }
  expect(errors).toEqual([]);
}

test('language menu: the simulator lists every language in the more menu and keeps the choice', async ({ page }) => {
  await roundTrip(page, '/app/?example=three-tier', { button: 'more-menu', items: 'lang' }, async () => {
    await expect(page.getByTestId('more-menu')).toBeVisible({ timeout: 30_000 });
  });
  // the languages are items of the "more" menu, which keeps its other actions
  await page.getByTestId('more-menu').click();
  await expect(page.getByTestId('theme')).toBeVisible();
  await page.getByTestId('lang-es').click();
  await expect(page.getByTestId('run')).toContainText('Ejecutar');
});

test('language menu: the intro site switches to Spanish and back, and keeps the choice', async ({ page }) => {
  await roundTrip(page, '/?theme=light', { button: 'site-lang', items: 'site-lang' }, async () => {
    await expect(page.getByTestId('site-lang')).toBeVisible({ timeout: 30_000 });
  });
  // the button names the current language
  await expect(page.getByTestId('site-lang')).toContainText('English');
});

test('language menu: the course page switches to Spanish and back with the keyboard, and keeps the choice', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await roundTrip(page, '/learn/?theme=light&lesson=2.1', { button: 'course-lang', items: 'course-lang' }, async () => {
    await expect(page.getByTestId('course-lang')).toBeVisible({ timeout: 30_000 });
  });
  await expect(page.getByTestId('course-lang')).toContainText('English');
  // keyboard: Enter opens on the current language, the arrows move, Enter chooses, Esc closes
  const button = page.getByTestId('course-lang');
  await expect(button).toHaveAttribute('aria-haspopup', 'menu');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('course-lang-en')).toBeFocused();
  let guard = 0;
  while (!(await page.getByTestId('course-lang-es').evaluate((el) => el === document.activeElement)) && guard++ < 10) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toContainText('Español');
  // the simulator in the frame follows the page's language
  const frameLang = () =>
    page.frameLocator('[data-testid="course-frame"]').locator('body').evaluate(() => (window as unknown as { __loadsketch: { getState(): { lang: string } } }).__loadsketch.getState().lang);
  await expect.poll(frameLang, { timeout: 30_000 }).toBe('es');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('course-lang-es')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
});

test('language menu: choosing the language a ?lang= link opened saves it for the next visit', async ({ page }) => {
  await page.goto(base + '/app/?example=three-tier');
  await page.evaluate(() => localStorage.setItem('loadsketch-lang', 'zh-TW'));
  await page.goto(base + '/app/?example=three-tier&lang=es');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await page.getByTestId('more-menu').click();
  await expect(page.getByTestId('lang-es')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('lang-es').click();
  expect(await page.evaluate(() => localStorage.getItem('loadsketch-lang'))).toBe('es');
  await page.goto(base + '/app/?example=three-tier');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
});

test('language menu: on a short phone screen the menu scrolls, so every language can be chosen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto(base + '/app/?example=three-tier&lang=en');
  await page.getByTestId('more-menu').click();
  const menu = page.getByRole('menu');
  const box = (await menu.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(240);
  await page.getByTestId('lang-es').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
});
