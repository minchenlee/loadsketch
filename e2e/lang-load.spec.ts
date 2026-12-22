// The Traditional Chinese catalog is fetched only when it is needed (src/i18n/page.ts).
import { expect, test, type Page } from '@playwright/test';

const CATALOG = /\/src\/i18n\/zh-TW\.ts/;
function catalogRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    if (CATALOG.test(r.url())) seen.push(r.url());
  });
  return seen;
}

const PAGES = [
  { name: 'intro site', path: '/', menu: null, item: 'site-lang', shown: 'site-open', zh: '打開模擬器' },
  { name: 'simulator', path: '/app/?example=three-tier', menu: 'more-menu', item: 'lang', shown: 'run', zh: '執行' },
  { name: 'course', path: '/learn/', menu: null, item: 'course-lang', shown: 'course-lang', zh: '繁體中文' },
];
for (const p of PAGES) {
  test(`${p.name}: an English reader does not download the Chinese catalog until they choose Chinese`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const seen = catalogRequests(page);
    await page.addInitScript(() => localStorage.setItem('loadsketch-lang', localStorage.getItem('loadsketch-lang') ?? 'en'));
    await page.goto(p.path);
    await expect(page.getByTestId(p.shown)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.waitForLoadState('networkidle');
    expect(seen).toEqual([]);
    await page.getByTestId(p.menu ?? p.item).click();
    await page.getByTestId(`${p.item}-zh-TW`).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
    await expect(page.getByTestId(p.shown)).toContainText(p.zh);
    expect(seen.length).toBeGreaterThan(0);
    // the next visit opens in Chinese: no English drawn first
    await page.addInitScript(() => {
      const w = window as unknown as { __english: string[] };
      w.__english = [];
      new MutationObserver(() => {
        const s = document.documentElement.lang === 'zh-Hant' && document.querySelector('[data-testid="run"],[data-testid="site-open"],[data-testid="course-lang"]')?.textContent;
        if (s && !/[一-鿿]/.test(s)) w.__english.push(s);
      }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await page.reload();
    await expect(page.getByTestId(p.shown)).toContainText(p.zh);
    expect(await page.evaluate(() => (window as unknown as { __english: string[] }).__english)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('when the Chinese catalog cannot be fetched, the simulator keeps its language and says so; it works after a reload', async ({ page }) => {
  await page.route(CATALOG, (r) => r.abort());
  await page.goto('/app/?example=three-tier&lang=en');
  const choose = async () => {
    await page.getByTestId('more-menu').click();
    await page.getByTestId('lang-zh-TW').click();
  };
  await choose();
  await expect(page.getByText('Cannot load the language.')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByTestId('run')).toContainText('Run');
  // a page that opens in Chinese still works, in English
  await page.goto('/app/?example=three-tier&lang=zh-TW');
  await expect(page.getByTestId('run')).toContainText('Run');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.unroute(CATALOG);
  // many browsers remember a failed import until the page is reloaded
  await page.goto('/app/?example=three-tier&lang=en');
  await choose();
  await expect(page.getByTestId('run')).toContainText('執行');
  await expect(page.locator('[data-node]').first()).toContainText(/[一-鿿]/);
});

test('a page that opens in Chinese has everything made at load in Chinese, the title too', async ({ page }) => {
  await page.route(CATALOG, async (r) => {
    await new Promise((done) => setTimeout(done, 800)); // a slow catalog
    await r.continue();
  });
  await page.goto('/app/?example=three-tier&lang=zh-TW');
  await expect(page.getByTestId('run')).toContainText('執行');
  await expect(page).toHaveTitle(/[一-鿿]/);
});

test('a guess made in English is in the log in Chinese too', async ({ page }) => {
  await page.goto('/app/?example=retry-storm&lang=en');
  await page.getByTestId('guess-amp-x3').click();
  await page.getByTestId('run').click();
  await page.getByRole('button', { name: 'Skip to end' }).click();
  await expect(page.getByTestId('answer-amp')).toBeVisible({ timeout: 30_000 });
  const texts = () => page.evaluate(() => JSON.parse(localStorage.getItem('loadsketch-guess-log') ?? '{"entries":[]}').entries.map((e: { measuredIn: Record<string, string> }) => e.measuredIn));
  await expect.poll(texts).toEqual([{ en: expect.stringMatching(/^[^一-鿿]+$/), 'zh-TW': expect.stringMatching(/[一-鿿]/) }]);
});
