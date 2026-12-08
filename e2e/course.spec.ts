// The course page (/learn/): the table of contents, one lesson step by step with the simulator in
// an iframe (?embed=1&course=1), progress kept in localStorage, and phone widths.
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const SHOTS = join(import.meta.dirname, '..', 'test-results', 'shots');
mkdirSync(SHOTS, { recursive: true });

/** Open a page's language menu (`menu` is its test id) and choose `code`. */
const pickLang = async (page: Page, menu: string, code: string) => {
  await page.getByTestId(menu).click();
  await page.getByTestId(`${menu}-${code}`).click();
};
const noSideways = async (page: Page) => {
  const [sw, w] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(sw).toBeLessThanOrEqual(w);
};

test('course: the table of contents lists 7 units and 34 lessons, unwritten ones as coming soon', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/learn/?lang=en');
  await expect(page.getByTestId('course-unit')).toHaveCount(7);
  await expect(page.locator('[data-testid^="course-lesson-"]')).toHaveCount(34);
  // with every lesson written, the count does not say "0 more are coming soon"
  await expect(page.getByTestId('course-count')).toHaveText('0 of 34 lessons done.');
  // lessons with a course file are links
  await expect(page.getByTestId('course-lesson-2.1')).toHaveAttribute('data-state', 'ready');
  // 3.1, 1.4, 4.3, and 6.5 are all written: links, no lessons remain coming soon
  await expect(page.getByTestId('course-lesson-3.1')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('course-lesson-3.1').locator('a')).toHaveCount(1);
  await expect(page.getByTestId('course-lesson-1.4')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('course-lesson-1.4').locator('a')).toHaveCount(1);
  await expect(page.getByTestId('course-lesson-4.3')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByTestId('course-lesson-4.3').locator('a')).toHaveCount(1);
  await expect(page.getByTestId('course-lesson-6.5')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('[data-testid^="course-lesson-"][data-state="soon"]')).toHaveCount(0);
  // the Chinese page translates the titles
  await pickLang(page, 'course-lang', 'zh-TW');
  await expect(page.getByTestId('course-lesson-3.1')).toContainText('重試風暴');
  expect(errors).toEqual([]);
});

test('the text for search engines stays hidden in a browser that runs scripts, and shows without them', async ({ browser }) => {
  for (const path of ['/', '/learn/', '/learn/3-1-retry-storm/']) {
    // scripts on, the page's own script not loaded yet (blocked here): nothing flashes
    const js = await browser.newContext();
    const page = await js.newPage();
    await page.route(/\/src\/(site|course)\/main\.tsx/, (r) => r.abort());
    await page.goto(path);
    await expect(page.locator('.seo-static'), path).toHaveCount(1);
    await expect(page.locator('.seo-static'), path).toBeHidden();
    await js.close();
    // scripts off: the text is there to read
    const off = await browser.newContext({ javaScriptEnabled: false });
    const p2 = await off.newPage();
    await p2.goto(path);
    await expect(p2.locator('.seo-static h1'), path).toBeVisible();
    await off.close();
  }
});

test('course: each lesson has its own address; old ?lesson= links still open it', async ({ page, request }) => {
  // without JavaScript: the lesson page carries its own title, heading, intro and canonical address
  const raw = await (await request.get('/learn/3-1-retry-storm/')).text();
  expect(raw).toContain('<title>Retry storm: system design lesson 3.1 | loadsketch</title>');
  expect(raw).toContain('<h1>Retry storm</h1>');
  expect(raw).toContain('When a network call fails or times out');
  expect(raw).toContain('<link rel="canonical" href="https://loadsketch.mclee.dev/learn/3-1-retry-storm/" />');
  // the same with parameters in the address
  const withQuery = await (await request.get('/learn/3-1-retry-storm/?lang=en&theme=dark')).text();
  expect(withQuery).toContain('<h1>Retry storm</h1>');
  expect(withQuery).toContain('<link rel="canonical" href="https://loadsketch.mclee.dev/learn/3-1-retry-storm/" />');
  // the table of contents and the intro page link every lesson without JavaScript
  const toc = await (await request.get('/learn/')).text();
  expect(toc).toContain('<h1>Learn system design by running it</h1>');
  expect(toc).toContain('href="./3-1-retry-storm/"');
  expect(await (await request.get('/')).text()).toContain('href="./learn/2-2-cache-stampede/"');
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap.match(/<loc>/g)).toHaveLength(37);
  expect(sitemap).toContain('<loc>https://loadsketch.mclee.dev/learn/6-5-architect-track/</loc>');
  // no slash: sent to the page with one
  const bare = await request.get('/learn/3-1-retry-storm?lang=en', { maxRedirects: 0 });
  expect(bare.status()).toBe(301);
  expect(bare.headers()['location']).toBe('/learn/3-1-retry-storm/?lang=en');

  const frameAt = async () => new URL((await page.getByTestId('course-frame').getAttribute('src'))!, page.url()).pathname;
  // the new address opens the lesson; the frame and the links still find the simulator and the intro page
  await page.goto('/learn/3-1-retry-storm/?lang=en');
  await expect(page.getByTestId('course-lesson')).toBeVisible();
  await expect(page.locator('h1')).toHaveText('Retry storm');
  await expect(page).toHaveTitle('Retry storm: system design lesson 3.1 | loadsketch');
  expect(await frameAt()).toBe('/app/');
  await expect(page.locator('a[aria-label="loadsketch"]')).toHaveAttribute('href', '/');
  // an old link opens the same lesson and then shows its own address, keeping the other parameters
  await page.goto('/learn/?lang=en&lesson=3.1');
  await expect(page.getByTestId('course-lesson')).toBeVisible();
  await expect(page.locator('h1')).toHaveText('Retry storm');
  await expect(page).toHaveURL(/\/learn\/3-1-retry-storm\/\?lang=en$/);
  expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toBe('https://loadsketch.mclee.dev/learn/3-1-retry-storm/');
  expect(await frameAt()).toBe('/app/');
  // from the table of contents, into a lesson and back
  await page.goto('/learn/?lang=en');
  await page.getByTestId('course-lesson-2.2').locator('a').click();
  await expect(page).toHaveURL(/\/learn\/2-2-cache-stampede\/\?lang=en$/);
  await expect(page.locator('h1')).toHaveText('Cache stampede');
  expect(await frameAt()).toBe('/app/');
  await page.goBack();
  await expect(page.getByTestId('course-catalog')).toBeVisible();
  await expect(page).toHaveURL(/\/learn\/\?lang=en$/);
  // a lesson page opened directly goes back to the table of contents with the home button
  await page.goto('/learn/2-2-cache-stampede/?lang=en');
  await page.getByTestId('course-home').click();
  await expect(page.getByTestId('course-catalog')).toBeVisible();
  await expect(page).toHaveURL(/\/learn\/\?lang=en$/);
});

test('course: a lesson step by step — guess, run in the simulator, see the answers, pass a challenge, keep the progress', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // speed=300: the run in the frame ends in a few seconds
  await page.goto('/learn/?lang=en&theme=light&speed=300');
  await page.getByTestId('course-lesson-3.1').locator('a').click();
  await expect(page.getByTestId('course-lesson')).toBeVisible();
  await expect(page).toHaveURL(/\/learn\/3-1-retry-storm\//);
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '0:read');

  // the guesses
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '1:guess');
  await expect(page.getByTestId('course-next')).toHaveText(/Skip/);
  await page.getByTestId('course-option-recover-never').click();
  await expect(page.getByTestId('course-option-recover-never')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('course-option-amp-x3').click();
  await expect(page.getByTestId('course-next')).toHaveText(/Next/);
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '2:run');
  await page.screenshot({ path: join(SHOTS, 'course-lesson-run.png') });

  // the run happens in the frame; the answers are read from that run
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-answers')).toBeVisible({ timeout: 60_000 });
  const recoverMeasured = page.getByTestId('course-answer-recover').locator('[data-answer-field="measured"]');
  await expect(recoverMeasured.locator('dt')).toHaveText('Measured');
  await expect(recoverMeasured.locator('dd')).toContainText('No recovery before the end');
  await expect(page.getByTestId('course-answer-recover')).toHaveAttribute('data-right', 'true');
  const ampMeasured = page.getByTestId('course-answer-amp').locator('[data-answer-field="measured"]');
  await expect(ampMeasured.locator('dt')).toHaveText('Measured');
  await expect(ampMeasured.locator('dd')).toContainText(/At most \d/);
  // the frame got the guesses too, as in the simulator (its guess log records them)
  const guesses = await frame.locator('body').evaluate(() => (window as unknown as { __loadsketch: { getState: () => { guesses: Record<string, string> } } }).__loadsketch.getState().guesses);
  expect(guesses).toEqual({ recover: 'never', amp: 'x3' });
  await page.screenshot({ path: join(SHOTS, 'course-lesson-answers.png') });
  const right = await page.locator('[data-testid^="course-answer-"][data-right]').count();
  expect(right).toBeGreaterThanOrEqual(1);

  // the try step sends its change to the frame
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '3:try');
  await page.getByTestId('course-patch').click();
  await expect
    .poll(() => frame.locator('body').evaluate(() => (window as unknown as { __loadsketch: { getState: () => { edges: { id: string; data?: { edge: { retries?: number } } }[] } } }).__loadsketch.getState().edges.find((e) => e.id === 'lb->api')?.data?.edge.retries))
    .toBe(0);

  // the challenges: no verdict until a run on this page. A step before may have changed the design
  // (no retries into the API recovers on its own), but nothing passes keeping the retries yet
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '4:challenge');
  await expect(page.getByTestId('course-verdict')).toHaveCount(0);
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-challenge-retry-storm/recover').getByTestId('course-verdict')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('course-challenge-retry-storm/keep-retries').getByTestId('course-verdict')).toBeVisible();
  await expect(page.getByTestId('course-challenge-retry-storm/keep-retries').getByTestId('course-passed')).toHaveCount(0);

  // change the design in the frame (a retry budget on every connection), run again: passed
  await frame.locator('body').evaluate(() => {
    type E = { id: string; data?: { edge: { retries?: number } } };
    const s = (window as unknown as { __loadsketch: { getState: () => { edges: E[]; updateEdge: (id: string, p: Record<string, number>) => void } } }).__loadsketch.getState();
    for (const e of s.edges) if (e.data?.edge.retries) s.updateEdge(e.id, { retryBudget: 0.1 });
  });
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-challenge-retry-storm/recover').getByTestId('course-passed')).toBeVisible({ timeout: 60_000 });

  // the progress is kept: after a reload the lesson opens on the same step, guesses locked
  await page.reload();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '4:challenge');
  await expect(page.getByTestId('course-challenge-retry-storm/recover').getByTestId('course-passed')).toBeVisible();
  for (let k = 0; k < 3; k++) await page.getByTestId('course-back').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '1:guess');
  await expect(page.getByTestId('course-option-amp-x6')).toBeDisabled();

  // the last page; the table of contents shows the lesson as done
  for (let k = 0; k < 5; k++) await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-finish')).toBeVisible();
  // the score of the guesses is kept with the progress: no run in this visit, still counted
  await expect(page.getByTestId('course-score')).toHaveAttribute('data-right', String(right));
  await page.getByTestId('course-home').click();
  await expect(page.getByTestId('course-lesson-3.1')).toHaveAttribute('data-state', 'done');
  expect(errors).toEqual([]);
});

test('course: lesson 2.1 from its course file — guess, run, answers from the run', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/learn/?lang=en&speed=300&lesson=2.1');
  await expect(page.getByRole('heading', { name: 'Hit ratio decides the database' })).toBeVisible();
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-hit-most').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-answer-hit')).toContainText('Hit ratio', { timeout: 60_000 });
  const dbMeasured = page.getByTestId('course-answer-db-share').locator('[data-answer-field="measured"]');
  await expect(dbMeasured.locator('dt')).toHaveText('Measured');
  await expect(dbMeasured.locator('dd')).toContainText(/\d+ of every 100 requests reach the database/);
  expect(errors).toEqual([]);
});

test('course: broken saved progress or no storage still opens the course', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('loadsketch-course', '{not json'));
  await page.goto('/learn/?lang=en&lesson=3.1');
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '0:read');
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '1:guess');

  const page2 = await page.context().newPage();
  await page2.addInitScript(() => {
    const no = () => {
      throw new Error('storage is off');
    };
    Object.defineProperty(window, 'localStorage', { get: no });
  });
  await page2.goto('/learn/?lang=en');
  await expect(page2.locator('[data-testid^="course-lesson-"]')).toHaveCount(34);
});

for (const theme of ['light', 'dark'] as const) {
  test(`course: no sideways scroll at phone width (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/learn/?lang=en&theme=${theme}`);
    await expect(page.locator('[data-testid^="course-lesson-"]')).toHaveCount(34);
    await noSideways(page);
    await page.screenshot({ path: join(SHOTS, `course-catalog-phone-${theme}.png`) });
    await page.getByTestId('course-lesson-3.1').locator('a').click();
    await expect(page.frameLocator('[data-testid="course-frame"]').locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
    await noSideways(page);
    await page.getByTestId('course-next').click();
    await noSideways(page);
    await page.screenshot({ path: join(SHOTS, `course-lesson-phone-${theme}.png`) });
    // Chinese text is wider in places
    await pickLang(page, 'course-lang', 'zh-TW');
    await noSideways(page);
  });
}

test('course: changing the theme or the language keeps the design in the simulator', async ({ page }) => {
  await page.goto('/learn/?lang=en&theme=light&lesson=3.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
  type S = { getState: () => { lang: string; edges: { id: string; data?: { edge: { retryBudget?: number } } }[]; updateEdge: (id: string, p: Record<string, number>) => void } };
  await frame.locator('body').evaluate(() => {
    (window as unknown as { __same: boolean }).__same = true;
    (window as unknown as { __loadsketch: S }).__loadsketch.getState().updateEdge('lb->api', { retryBudget: 0.1 });
  });
  const look = () =>
    frame.locator('body').evaluate(() => {
      const s = (window as unknown as { __loadsketch: S }).__loadsketch.getState();
      return { same: (window as unknown as { __same?: boolean }).__same === true, dark: document.documentElement.classList.contains('dark'), lang: s.lang, budget: s.edges.find((e) => e.id === 'lb->api')?.data?.edge.retryBudget };
    });
  await page.getByTestId('course-theme').click();
  await expect.poll(look).toEqual({ same: true, dark: true, lang: 'en', budget: 0.1 });
  await pickLang(page, 'course-lang', 'zh-TW');
  await expect.poll(look).toEqual({ same: true, dark: true, lang: 'zh-TW', budget: 0.1 });
});

for (const width of [470, 500, 512, 560]) {
  test(`course: the simulator's settings can be reached at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/learn/?lang=en&lesson=3.1');
    const frame = page.frameLocator('[data-testid="course-frame"]');
    await expect(frame.locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
    // the phone layout's tabs, or the desktop's settings panel: one of them is there
    await expect(frame.getByTestId('phone-tab-inspector').or(frame.getByRole('tab', { name: 'Results', exact: true }))).toBeVisible();
  });
}

test('course: the guesses lock as soon as a run starts', async ({ page }) => {
  // normal speed: the run is still going when the learner goes back
  await page.goto('/learn/?lang=en&lesson=3.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-recover-never').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'running');
  await page.getByTestId('course-back').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '1:guess');
  await expect(page.getByTestId('course-option-recover-fast')).toBeDisabled();
  await expect(page.getByTestId('course-option-amp-x6')).toBeDisabled();
});

test('course: a run the simulator refuses does not lock the guesses', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=3.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-recover-never').click();
  await page.getByTestId('course-next').click();
  // a design the simulator does not run: the users have no connection out
  type S = { getState: () => { edges: { id: string; source: string }[]; onEdgesChange: (c: { type: 'remove'; id: string }[]) => void } };
  const out = await frame.locator('body').evaluate(() => {
    const s = (window as unknown as { __loadsketch: S }).__loadsketch.getState();
    const e = s.edges.filter((x) => x.source === 'users');
    s.onEdgesChange(e.map((x) => ({ type: 'remove', id: x.id })));
    return e.length;
  });
  expect(out).toBeGreaterThan(0);
  await page.getByTestId('course-run').click();
  await page.waitForTimeout(1000);
  await expect(page.getByTestId('course-status')).not.toHaveAttribute('data-status', 'running');
  await page.getByTestId('course-back').click();
  await expect(page.getByTestId('course-option-recover-fast')).toBeEnabled();
  await page.getByTestId('course-option-amp-x6').click();
  await expect(page.getByTestId('course-option-amp-x6')).toHaveAttribute('aria-checked', 'true');
});

test('course: runs still reach the page after the design is replaced in the simulator (open or paste)', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=3.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
  // what the file menu's open and paste do: load() a design, which drops the example
  type S = { getState: () => { doc: unknown; example: string | null; load: (d: unknown) => void } };
  const ex = await frame.locator('body').evaluate(() => {
    const s = (window as unknown as { __loadsketch: S }).__loadsketch.getState();
    s.load(JSON.parse(JSON.stringify(s.doc)));
    return (window as unknown as { __loadsketch: S }).__loadsketch.getState().example;
  });
  expect(ex).toBeNull();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-recover-never').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-answers')).toBeVisible({ timeout: 60_000 });
});

test('course: reopening an answered lesson does not log its guesses again', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=3.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-recover-never').click();
  await page.getByTestId('course-option-amp-x3').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-answers')).toBeVisible({ timeout: 60_000 });
  type S = { getState: () => { guessLog: unknown[] } };
  const logged = () => frame.locator('body').evaluate(() => (window as unknown as { __loadsketch: S }).__loadsketch.getState().guessLog.length);
  await expect.poll(logged).toBeGreaterThan(0);
  const n = await logged();
  // reopen the lesson: a new simulator; run again
  await page.reload();
  await expect(frame.locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'idle');
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await page.waitForTimeout(500);
  expect(await logged()).toBe(n);
});

test('course: two tabs do not erase each other\'s progress', async ({ page }) => {
  const b = await page.context().newPage();
  await page.goto('/learn/?lang=en&lesson=2.1');
  await b.goto('/learn/?lang=en&lesson=3.1');
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', /^0:/);
  await expect(b.getByTestId('course-step')).toHaveAttribute('data-step', /^0:/);
  await page.getByTestId('course-next').click();
  await b.getByTestId('course-next').click();
  const saved = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('loadsketch-course') ?? '{}').lessons ?? {}).sort());
  expect(saved).toEqual(['2.1', '3.1']);
  // and the other tab shows it
  await page.getByTestId('course-home').click();
  await expect(page.getByTestId('course-lesson-3.1')).toHaveAttribute('data-state', 'started');
});

test('course: the guess log records course guesses once, with the lesson', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-hit-most').click();
  await page.getByTestId('course-option-db-share-quarter').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-answer-hit')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(500);
  const log = () => page.evaluate(() => (JSON.parse(localStorage.getItem('loadsketch-guess-log') ?? '{"entries":[]}').entries as { lesson?: string; question: string }[]).map((e) => `${e.lesson}:${e.question}`).sort());
  expect(await log()).toEqual(['2.1:db-share', '2.1:hit']);
  // a second run does not log them again
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await page.waitForTimeout(500);
  expect(await log()).toEqual(['2.1:db-share', '2.1:hit']);
});

test('course: a second guess on the same example waits for its own run (2.4)', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300');
  test.skip((await page.getByTestId('course-lesson-2.4').getAttribute('data-state')) === 'soon', 'lesson 2.4 is not written on this branch');
  await page.goto('/learn/?lang=en&speed=300&lesson=2.4');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-stale-share-some').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-answer-stale-share')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('course-answer-primary-busy')).toHaveCount(0);
  // the second guess is still open after the first run
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '3:guess');
  await expect(page.getByTestId('course-option-primary-busy-high')).toBeEnabled();
  await page.getByTestId('course-option-primary-busy-high').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '4:try');
  // the first run did not answer this guess: no answer until a run of this step
  await expect(page.getByTestId('course-answers')).toHaveCount(0);
  await expect(page.getByTestId('course-answer-primary-busy')).toHaveCount(0);
  await expect(page.getByTestId('course-patch')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('course-patch').click();
  await page.getByTestId('course-run').click();
  // the try step shows the answer to the second guess, from the run with the change
  await expect(page.getByTestId('course-answer-primary-busy')).toBeVisible({ timeout: 60_000 });
  // with the 200 ms limit every read goes to the primary: 10% to 30% busy (without the change, under 10%)
  const primaryAnswer = page.getByTestId('course-answer-primary-busy').locator('[data-answer-field="answer"]');
  await expect(primaryAnswer.locator('dt')).toHaveText('Answer');
  await expect(primaryAnswer.locator('dd')).toHaveText('10% to 30%');
});

test('course: a run again shows the answer of that run; the score keeps the first', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=3.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-recover-never').click();
  await page.getByTestId('course-option-amp-x3').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  const recover = page.getByTestId('course-answer-recover');
  const recoverAnswer = recover.locator('[data-answer-field="answer"]');
  await expect(recoverAnswer.locator('dt')).toHaveText('Answer', { timeout: 60_000 });
  await expect(recoverAnswer.locator('dd')).toHaveText('It stays broken');
  // fix the storm (a retry budget on every connection that retries) and run again on this page
  await frame.locator('body').evaluate(() => {
    type E = { id: string; data?: { edge: { retries?: number } } };
    const s = (window as unknown as { __loadsketch: { getState: () => { edges: E[]; updateEdge: (id: string, p: Record<string, number>) => void } } }).__loadsketch.getState();
    for (const e of s.edges) if (e.data?.edge.retries) s.updateEdge(e.id, { retryBudget: 0.1 });
  });
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'running', { timeout: 30_000 });
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  // the answer and its explanation follow the run shown; a note says what the score counted
  await expect(recoverAnswer.locator('dd')).not.toHaveText('It stays broken');
  await expect(page.getByTestId('course-scored-recover')).toContainText('It stays broken');
  while (!(await page.getByTestId('course-finish').isVisible())) await page.getByTestId('course-next').click();
  // never was right on the first run: the score keeps it
  await expect(page.getByTestId('course-score')).toHaveAttribute('data-right', /^[12]$/);
});

test('course: pause, go back, resume: the run still answers the guesses it started with', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=100&lesson=3.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]')).toHaveCount(5, { timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-recover-never').click();
  await page.getByTestId('course-option-amp-x3').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'running', { timeout: 30_000 });
  type S = { getState: () => { pause: (p: boolean) => void; status: string } };
  const app = () => frame.locator('body');
  const pause = (p: boolean) => app().evaluate((_, v) => (window as unknown as { __loadsketch: S }).__loadsketch.getState().pause(v), p);
  const status = () => app().evaluate(() => (window as unknown as { __loadsketch: S }).__loadsketch.getState().status);
  await pause(true);
  await expect.poll(status).toBe('paused');
  await page.getByTestId('course-back').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '1:guess');
  await pause(false);
  await expect.poll(status, { timeout: 120_000 }).toBe('done');
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '2:run');
  await expect(page.getByTestId('course-answer-recover')).toBeVisible({ timeout: 120_000 });
});

test('course: a run paused before the next example does not keep the new simulator from answering (3.3)', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=100');
  test.skip((await page.getByTestId('course-lesson-3.3').getAttribute('data-state')) === 'soon', 'lesson 3.3 is not written on this branch');
  await page.goto('/learn/?lang=en&speed=100&lesson=3.3');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-sale-limited-some').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  type S = { getState: () => { pause: (p: boolean) => void; status: string } };
  const app = () => frame.locator('body');
  await expect.poll(() => app().evaluate(() => (window as unknown as { __loadsketch: S }).__loadsketch.getState().status)).toBe('running');
  await app().evaluate(() => (window as unknown as { __loadsketch: S }).__loadsketch.getState().pause(true));
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'paused');
  // on to the second experiment: another example, so a new simulator
  while ((await page.getByTestId('course-step').getAttribute('data-step')) !== '5:guess') await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-tenant-small-some').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'idle', { timeout: 30_000 });
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-answer-tenant-small')).toBeVisible({ timeout: 60_000 });
});

test('course: on a phone, Find limit runs and shows its result (1.2)', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/?lang=en');
  // 1.2 needs Find limit; on a branch without it, any written lesson's simulator has the same run bar
  const id = (await page.getByTestId('course-lesson-1.2').getAttribute('data-state')) === 'soon' ? '2.1' : '1.2';
  await page.goto(`/learn/?lang=en&lesson=${id}`);
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
  await frame.getByTestId('find-limit-open').click();
  const panel = frame.getByTestId('find-limit');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('find-limit-result')).toBeVisible({ timeout: 200_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await frame.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // the panel is inside the simulator's width
  const box = await panel.boundingBox();
  const frameBox = await page.getByTestId('course-frame').boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(frameBox!.x + frameBox!.width + 1);
});

type LS = { getState: () => { limitOpen: boolean; limit: unknown; status: string; guessLog: { lesson?: string; question: string }[] } };

test('phone: closing the drawer ends the find-limit search', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/?lang=en&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
  await frame.getByTestId('find-limit-open').click();
  await expect(frame.getByTestId('find-limit-steps').locator('li').first()).toBeVisible({ timeout: 60_000 });
  await frame.getByTestId('phone-drawer-close').click();
  // the panel is gone at once, and the search stops: no more steps mark the canvas
  await expect(frame.getByTestId('find-limit')).toHaveCount(0);
  const app = () => frame.locator('body').evaluate(() => { const s = (window as unknown as { __loadsketch: LS }).__loadsketch.getState(); return { open: s.limitOpen, limit: JSON.stringify(s.limit) }; });
  // as the panel's own close: an unfinished search leaves no marks, now or later
  await expect.poll(async () => (await app()).limit).toBe('null');
  expect((await app()).open).toBe(false);
  await page.waitForTimeout(3000);
  expect((await app()).limit).toBe('null');
  // a tab ends it the same way
  await frame.getByTestId('find-limit-open').click();
  await expect(frame.getByTestId('find-limit-steps').locator('li').first()).toBeVisible({ timeout: 60_000 });
  await frame.getByTestId('phone-tab-inspector').click();
  await expect(frame.getByTestId('find-limit')).toHaveCount(0);
  await expect.poll(async () => (await app()).limit).toBe('null');
  await page.waitForTimeout(3000);
  expect((await app()).limit).toBe('null');
});

test('phone: a find-limit panel opened on a wide window shows in the drawer when the window gets narrow', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/learn/?lang=en&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
  await frame.getByTestId('find-limit-open').click();
  await expect(frame.getByTestId('find-limit')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(frame.getByTestId('phone-drawer').getByTestId('find-limit')).toBeVisible();
  // and it closes and opens again
  await frame.getByTestId('phone-drawer-close').click();
  await expect(frame.getByTestId('find-limit')).toHaveCount(0);
  await frame.getByTestId('find-limit-open').click();
  await expect(frame.getByTestId('phone-drawer').getByTestId('find-limit')).toBeVisible();
});

test('course: a guess made while a run goes reaches the simulator when it ends (2.4)', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=100');
  test.skip((await page.getByTestId('course-lesson-2.4').getAttribute('data-state')) === 'soon', 'lesson 2.4 is not written on this branch');
  await page.goto('/learn/?lang=en&speed=100&lesson=2.4');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-stale-share-some').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  const app = () => frame.locator('body').evaluate(() => { const s = (window as unknown as { __loadsketch: LS }).__loadsketch.getState(); return { status: s.status, log: s.guessLog.map((e) => `${e.lesson}:${e.question}`) }; });
  await expect.poll(async () => (await app()).status).toBe('running');
  // the second guess and its try page while the first run goes
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-primary-busy-mid').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '4:try');
  await expect.poll(async () => (await app()).status, { timeout: 60_000 }).toBe('done');
  // the simulator's own Run button: the run logs the second guess
  await page.getByTestId('course-patch').click();
  await frame.getByTestId('run').click();
  await expect.poll(async () => (await app()).status, { timeout: 60_000 }).toBe('done');
  await expect.poll(async () => (await app()).log, { timeout: 10_000 }).toContain('2.4:primary-busy');
  await expect(page.getByTestId('course-answer-primary-busy')).toBeVisible();
});

test('course: guesses reach the simulator again after it loads another design', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-hit-most').click();
  await page.getByTestId('course-option-db-share-quarter').click();
  await page.getByTestId('course-next').click();
  // the learner loads a design in the frame (it drops the guesses), then runs it there
  await frame.locator('body').evaluate(() => { const s = (window as unknown as { __loadsketch: { getState: () => { doc: unknown; load: (d: unknown) => void } } }).__loadsketch.getState(); s.load(structuredClone(s.doc)); });
  await page.waitForTimeout(300);
  await frame.getByTestId('run').click();
  await expect(page.getByTestId('course-answer-hit')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(500);
  const log = () => page.evaluate(() => (JSON.parse(localStorage.getItem('loadsketch-guess-log') ?? '{"entries":[]}').entries as { lesson?: string; question: string }[]).map((e) => `${e.lesson}:${e.question}`).sort());
  expect(await log()).toEqual(['2.1:db-share', '2.1:hit']);
});

test('course: a run from the simulator on the guess page, before Next, logs and scores the guesses', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-hit-most').click();
  await page.getByTestId('course-option-db-share-quarter').click();
  await frame.getByTestId('run').click();
  const status = () => frame.locator('body').evaluate(() => (window as unknown as { __loadsketch: { getState: () => { status: string } } }).__loadsketch.getState().status);
  await expect.poll(status, { timeout: 60_000 }).toBe('done');
  await page.waitForTimeout(500);
  const log = () => page.evaluate(() => (JSON.parse(localStorage.getItem('loadsketch-guess-log') ?? '{"entries":[]}').entries as { lesson?: string; question: string }[]).map((e) => `${e.lesson}:${e.question}`).sort());
  expect(await log()).toEqual(['2.1:db-share', '2.1:hit']);
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-answer-hit')).toBeVisible();
  await expect(page.getByTestId('course-answer-db-share')).toBeVisible();
});

test('the simulator links to the course: the top bar on a wide window', async ({ page }) => {
  await page.goto('/app/?lang=en');
  const link = page.getByTestId('open-course');
  await expect(link).toHaveText('Course');
  await link.click();
  await expect(page).toHaveURL(/\/learn\/$/);
  await expect(page.getByTestId('course-lesson-2.1')).toBeVisible();
});

test('the simulator links to the course: the More menu on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/?lang=zh-TW');
  await expect(page.getByTestId('open-course')).toBeHidden();
  await page.getByTestId('more-menu').click();
  await expect(page.getByTestId('course-item')).toHaveText('課程');
  await page.getByTestId('course-item').click();
  await expect(page).toHaveURL(/\/learn\/$/);
  await expect(page.getByTestId('course-lesson-2.1')).toBeVisible();
});

test('the simulator in the course frame has no course link', async ({ page }) => {
  await page.goto('/learn/?lang=en&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
  await expect(frame.getByTestId('open-course')).toHaveCount(0);
});

test('the intro site links to the course: the nav and next to the main button', async ({ page, request }) => {
  await page.goto('/?lang=en');
  for (const id of ['site-course', 'site-course-cta']) {
    const href = await page.getByTestId(id).getAttribute('href');
    expect(href).toBeTruthy();
    const res = await request.get(new URL(href!, page.url()).toString());
    expect(res.status(), id).toBe(200);
  }
  await expect(page.getByTestId('site-course-cta')).toContainText('Start the course');
  await page.getByTestId('site-course').click();
  await expect(page).toHaveURL(/\/learn\/$/);
  await expect(page.getByTestId('course-lesson-2.1')).toBeVisible();
});

test('course: a challenge judges only runs started on its page, not an earlier run of the same example', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-hit-most').click();
  await page.getByTestId('course-option-db-share-quarter').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-answer-hit')).toBeVisible({ timeout: 60_000 });
  const card = page.locator('[data-testid^="course-challenge-"]').first();
  for (let k = 0; k < 6 && !(await card.isVisible()); k++) await page.getByTestId('course-next').click();
  await expect(card).toBeVisible();
  // the run of the run page is not this challenge's
  await expect(page.getByTestId('course-verdict')).toHaveCount(0);
  await page.getByTestId('course-run').click();
  await expect(card.getByTestId('course-verdict')).toBeVisible({ timeout: 60_000 });
});

test('course: the Charts toggle opens the charts under the canvas, and stays after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/learn/?lang=en&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  const toggle = page.getByTestId('course-charts');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(frame.getByTestId('metrics-side')).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(frame.getByTestId('metrics-side')).toBeVisible();
  // the canvas and the lesson stay usable
  const box = await frame.locator('.react-flow').boundingBox();
  expect(box!.height).toBeGreaterThan(250);
  await expect(page.getByTestId('course-step')).toBeInViewport();
  await page.reload();
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('course-charts')).toHaveAttribute('aria-pressed', 'true');
  await expect(frame.getByTestId('metrics-side')).toBeVisible();
  await page.getByTestId('course-charts').click();
  await expect(frame.getByTestId('metrics-side')).toHaveCount(0);
});

test('course: on a phone the Charts toggle opens the charts drawer in the simulator', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/?lang=en&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-charts').click();
  await expect(frame.getByTestId('phone-drawer')).toHaveAttribute('data-open', '');
  await expect(frame.getByTestId('phone-drawer')).toHaveAttribute('aria-label', 'Charts');
  await expect(page.getByTestId('course-step')).toBeVisible();
  // no sideways scroll on the course page
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByTestId('course-charts').click();
  await expect(frame.getByTestId('phone-drawer')).not.toHaveAttribute('data-open', '');
});

test('course: after a run the step shows what it measured, next to the run before it', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-hit-most').click();
  await page.getByTestId('course-option-db-share-quarter').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-measured')).toHaveCount(0);
  await page.getByTestId('course-run').click();
  const box = page.getByTestId('course-measured');
  await expect(box).toBeVisible({ timeout: 60_000 });
  // without a show: p99, failed requests and the busiest component
  await expect(box.locator('[data-measure]')).toHaveCount(3);
  await expect(box.locator('[data-measure="p99"]')).toContainText(/\d/);
  await expect(box.locator('[data-measure="busiest"]')).toContainText('Busiest component (average)');
  await expect(box.locator('[data-before]')).toHaveCount(0);
  // a second run is compared with the first
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'running', { timeout: 30_000 });
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await expect(box.locator('[data-measure="p99"][data-before]')).toBeVisible();
  await expect(box.locator('[data-measure="p99"]')).toContainText('→');
  // another step does not show this step's run
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-measured')).toHaveCount(0);
});

test('course: back on a step run before, its measurements are still there', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=3.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
  const step = page.getByTestId('course-step');
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-recover-never').click();
  await page.getByTestId('course-option-amp-x3').click();
  await page.getByTestId('course-next').click();
  await expect(step).toHaveAttribute('data-step', '2:run');
  await page.getByTestId('course-run').click();
  const box = page.getByTestId('course-measured');
  await expect(box).toBeVisible({ timeout: 60_000 });
  const first = (await box.locator('[data-measure]').first().textContent())!;
  // run on the next step (a try step, or the challenge in a lesson without one), then come back
  await page.getByTestId('course-next').click();
  await expect(step).toHaveAttribute('data-step', /^3:(try|challenge)$/);
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'running', { timeout: 30_000 });
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await page.getByTestId('course-back').click();
  await expect(step).toHaveAttribute('data-step', '2:run');
  await expect(box).toBeVisible();
  await expect(box.locator('[data-measure]').first()).toHaveText(first);
});

test('course: after a language switch, the measurements name components in the new language', async ({ page }) => {
  await page.goto('/learn/?lang=en&speed=300&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-hit-most').click();
  await page.getByTestId('course-option-db-share-quarter').click();
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-run').click();
  const busiest = page.getByTestId('course-measured').locator('[data-measure="busiest"]');
  await expect(busiest).toBeVisible({ timeout: 60_000 });
  await expect(busiest).toContainText(/Busiest component \(average\) · [A-Za-z]/);
  await pickLang(page, 'course-lang', 'zh-TW');
  // the label and the component's name are both Chinese now: no English word left in the row
  await expect(busiest).toContainText('最忙的元件（平均）');
  await expect(busiest).not.toContainText(/[A-Za-z]{3,}/);
});

test('course: a run shows its progress on the page, and Skip to end finishes it', async ({ page }) => {
  await page.goto('/learn/?lang=en&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-skip')).toHaveCount(0);
  await page.getByTestId('course-run').click();
  const st = page.getByTestId('course-status');
  // at normal speed the run takes about a minute: the page counts the simulated seconds
  await expect(st).toHaveText(/Running… [1-9]\d* \/ \d+ s/, { timeout: 30_000 });
  const at = (s: string | null) => Number(/(\d+) \//.exec(s ?? '')?.[1]);
  const first = at(await st.textContent());
  await expect.poll(async () => at(await st.textContent()), { timeout: 15_000 }).toBeGreaterThan(first);
  await page.getByTestId('course-skip').click();
  await expect(st).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await expect(page.getByTestId('course-skip')).toHaveCount(0);
  await expect(page.getByTestId('course-measured')).toBeVisible();
});

const toFrame = (page: Page, m: Record<string, unknown>) =>
  page.evaluate((msg) => (document.querySelector('[data-testid="course-frame"]') as HTMLIFrameElement).contentWindow!.postMessage({ source: 'loadsketch-course', ...msg }, location.origin), m);

test('course: the page can point at a component: selected, centred, its settings open', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/learn/?lang=en&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await toFrame(page, { kind: 'focus', tab: 'results' });
  await expect(frame.getByTestId('tab-learn')).toHaveAttribute('aria-selected', 'true');
  // the canvas's pan and zoom once it has settled after loading
  const vp = () => frame.locator('.react-flow__viewport').evaluate((e) => (e as HTMLElement).style.transform);
  let settled = await vp();
  await expect.poll(async () => { const now = await vp(); const same = now === settled; settled = now; return same; }, { intervals: [400] }).toBe(true);
  await toFrame(page, { kind: 'focus', node: 'db', tab: 'design' });
  await expect(frame.locator('.react-flow__node.selected [data-node="db"]')).toBeVisible();
  await expect(frame.getByTestId('tab-design')).toHaveAttribute('aria-selected', 'true');
  // already on screen: the canvas does not move, and no card is cut off
  const pane = (await frame.locator('.react-flow').boundingBox())!;
  const inPane = async (id: string) => {
    const b = await frame.locator(`[data-node="${id}"]`).boundingBox();
    return !!b && b.x >= pane.x - 1 && b.y >= pane.y - 1 && b.x + b.width <= pane.x + pane.width + 1 && b.y + b.height <= pane.y + pane.height + 1;
  };
  const ids = await frame.locator('[data-node]').evaluateAll((els) => els.map((e) => e.getAttribute('data-node')!));
  for (const id of ids) expect(await inPane(id), id).toBe(true);
  await page.waitForTimeout(500);
  expect(await vp()).toBe(settled);
  // zoomed in until it is off screen: pointing at it brings it back into view
  for (let k = 0; k < 6 && (await inPane('db')); k++) await frame.locator('.react-flow__controls-zoomin').click();
  expect(await inPane('db')).toBe(false);
  await toFrame(page, { kind: 'focus', node: 'db' });
  await expect.poll(() => inPane('db')).toBe(true);
  // an unknown component changes nothing
  await toFrame(page, { kind: 'focus', node: 'nope' });
  await expect(frame.locator('.react-flow__node.selected [data-node="db"]')).toBeVisible();
});

test('course: on a phone, pointing at a component opens its settings drawer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/?lang=en&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="db"]')).toBeAttached({ timeout: 30_000 });
  await toFrame(page, { kind: 'focus', node: 'db' });
  await expect(frame.getByTestId('phone-drawer')).toHaveAttribute('data-open', '');
  await expect(frame.getByTestId('phone-drawer')).toHaveAttribute('aria-label', 'Settings');
});

test('course: beginner CTA opens 0.0 with key terms, glossary filters terms and shows simulator guide, no sideways scroll on phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/learn/?lang=en');
  await expect(page.getByTestId('course-beginner-note')).toContainText('0.0');
  await page.getByTestId('course-start-beginner').click();
  await expect(page).toHaveURL(/\/learn\/0-0-how-a-website-works\//);
  await expect(page.getByTestId('course-lesson')).toBeVisible();

  // Key terms card exists and is collapsed by default
  const terms = page.getByTestId('course-terms');
  await expect(terms).toBeVisible();
  await expect(terms).not.toHaveAttribute('open', '');
  await terms.locator('summary').click();
  await expect(terms).toHaveAttribute('open', '');
  await expect(terms.locator('dt').first()).toBeVisible();

  // Course-wide glossary modal: filter terms, keyboard tabs + ARIA, jump to lesson, restore focus on close
  const glossaryBtn = page.getByTestId('course-glossary-open');
  await glossaryBtn.click();
  const dialog = page.getByTestId('course-glossary');
  await expect(dialog).toBeVisible();
  const termsTab = page.getByTestId('course-glossary-tab-terms');
  const guideTab = page.getByTestId('course-glossary-tab-guide');
  await expect(termsTab).toHaveAttribute('aria-controls', 'course-glossary-panel-terms');
  await expect(guideTab).toHaveAttribute('aria-controls', 'course-glossary-panel-guide');
  await expect(dialog.locator('#course-glossary-panel-terms')).toHaveAttribute('aria-labelledby', 'course-glossary-tab-terms');
  await expect(dialog.locator('#course-glossary-panel-guide')).toHaveAttribute('aria-labelledby', 'course-glossary-tab-guide');

  const total = await dialog.getByTestId('course-glossary-item').count();
  expect(total).toBeGreaterThan(5);
  await page.getByTestId('course-glossary-search').fill('Latency');
  const filtered = await dialog.getByTestId('course-glossary-item').count();
  expect(filtered).toBeGreaterThan(0);
  expect(filtered).toBeLessThan(total);

  // ArrowRight / ArrowLeft switch tabs when focus is on a tab
  await termsTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(guideTab).toHaveAttribute('aria-selected', 'true');
  await expect(guideTab).toBeFocused();
  await expect(dialog.getByTestId('course-glossary-guide')).toBeVisible();
  await expect(dialog.getByTestId('course-glossary-guide')).toContainText('Card status colors');
  await page.keyboard.press('ArrowLeft');
  await expect(termsTab).toHaveAttribute('aria-selected', 'true');
  await expect(termsTab).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(glossaryBtn).toBeFocused();

  // Clicking a lesson badge in Glossary jumps to that lesson and closes the modal
  await glossaryBtn.click();
  await expect(dialog).toBeVisible();
  await page.getByTestId('course-glossary-search').fill('Little’s Law');
  await dialog.locator('.course-glossary-badge', { hasText: '1.1' }).first().click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/learn\/1-1-littles-law\//);
  await page.goBack();
  await expect(page).toHaveURL(/\/learn\/0-0-how-a-website-works\//);

  // 390px phone width: zero sideways scroll in both EN and zh-TW with Glossary button in the bar
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('course-glossary-open')).toBeVisible();
  await noSideways(page);
  await page.getByTestId('course-glossary-open').click();
  await expect(dialog).toBeVisible();
  await noSideways(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await pickLang(page, 'course-lang', 'zh-TW');
  await noSideways(page);
  await page.getByTestId('course-glossary-open').click();
  await expect(dialog).toBeVisible();
  await noSideways(page);
  expect(errors).toEqual([]);
});

test('course: complexity shows in Results, 1.1 opens Settings for queueing theory, and challenge resets prior try patches', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/learn/?lang=en&speed=300&lesson=1.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="api"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('course-frame-skeleton')).toHaveCount(0);

  // Step 2 (Run): opens API Settings tab so the queueing theory row is right in view after running
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '2:run');
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await expect(frame.getByTestId('tab-design')).toHaveAttribute('aria-selected', 'true');
  await expect(frame.locator('body')).toContainText('Compared with queueing theory');

  // Results tab shows Complexity alongside Cost
  await frame.getByTestId('tab-learn').click();
  await expect(frame.getByTestId('complexity')).toBeVisible();
  await expect(frame.getByTestId('complexity-total')).toContainText(/\d+ pt/);

  // Step 3 -> Step 4 (sets cv: 2) -> Step 5 (Challenge): auto-resets cv back to 1 so slower-release is solvable
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '3:try');
  await page.getByTestId('course-patch').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '4:try');
  await page.getByTestId('course-patch').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '5:challenge');
  await expect(page.getByTestId('course-reset-note')).toBeVisible();

  type S = { getState: () => { nodes: { id: string; data: { node: { params?: { serviceMs?: { mean: number; cv?: number }; concurrency?: number } } } }[]; updateNode: (id: string, p: Record<string, unknown>) => void } };
  const apiParams = () =>
    frame.locator('body').evaluate(() => (window as unknown as { __loadsketch: S }).__loadsketch.getState().nodes.find((n) => n.id === 'api')?.data.node.params);
  await expect.poll(async () => (await apiParams())?.serviceMs?.cv).toBe(1);

  // Solving slower-release (4.5 ms, concurrency 8) now passes cleanly
  await frame.locator('body').evaluate(() => {
    const s = (window as unknown as { __loadsketch: S }).__loadsketch.getState();
    s.updateNode('api', { params: { serviceMs: { mean: 4.5, cv: 1 }, concurrency: 8 } });
  });
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-challenge-littles/slower-release').getByTestId('course-passed')).toBeVisible({ timeout: 60_000 });

  // Reset design button restores original concurrency (4) and serviceMs (2.5)
  await page.getByTestId('course-reset').click();
  await expect.poll(async () => (await apiParams())?.concurrency).toBe(4);
  expect(errors).toEqual([]);
});

test('course: 0.0 guides re-running after reload on restore step, then finishes into 0.1', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/learn/?lang=en&speed=300&lesson=0.0');
  await expect(page.getByTestId('course-frame-skeleton')).toHaveCount(0, { timeout: 30_000 });

  await page.getByTestId('course-next').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '2:guess');
  await page.getByTestId('course-option-db-quiet-quiet').click();
  await page.getByTestId('course-option-healthy-run-healthy').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '3:run');
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });

  // Step 4: drop to 1 API server and run
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '4:try');
  await page.getByTestId('course-patch').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await expect(page.getByTestId('course-measured').locator('[data-measure="failRate"]')).toHaveAttribute('data-change', 'worse');

  // Advance to step 5 (restore 3 API servers) and reload: missing baseline shows resume guidance back to step 4
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '5:try');
  await page.reload();
  await expect(page.getByTestId('course-frame-skeleton')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '5:try');
  await expect(page.getByTestId('course-resume-note')).toBeVisible();

  // Running directly on step 5 (even twice) must NOT dismiss the resume note or compare two 3-server runs
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await expect(page.getByTestId('course-resume-note')).toBeVisible();
  await expect(page.getByTestId('course-measured').locator('[data-before]')).toHaveCount(0);
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'running', { timeout: 30_000 });
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await expect(page.getByTestId('course-resume-note')).toBeVisible();
  await expect(page.getByTestId('course-measured').locator('[data-before]')).toHaveCount(0);

  await page.getByTestId('course-resume-back').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '4:try');

  // Re-run 1 server, advance to step 5 (no resume note), restore 3 servers, finish, and enter 0.1
  await page.getByTestId('course-patch').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '5:try');
  await expect(page.getByTestId('course-resume-note')).toHaveCount(0);
  await page.getByTestId('course-patch').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await expect(page.getByTestId('course-measured').locator('[data-measure="failRate"]')).toHaveAttribute('data-change', 'better');

  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-finish')).toBeVisible();
  await expect(page.getByTestId('course-recap')).toBeVisible();
  await expect(page.getByTestId('course-score')).toHaveAttribute('data-right', '2');
  await page.getByTestId('course-next-lesson').click();
  await expect(page).toHaveURL(/\/learn\/0-1-read-a-run\//);
  await expect(page.getByTestId('course-lesson')).toContainText('0.1');
  expect(errors).toEqual([]);
});

test('course: on a phone, 0.0 runs overload (1 server) and recovery (3 servers) with no sideways scroll', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/?lang=en&speed=300&lesson=0.0');
  await expect(page.getByTestId('course-frame-skeleton')).toHaveCount(0, { timeout: 30_000 });

  for (let k = 0; k < 4; k++) await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '4:try');
  await page.getByTestId('course-patch').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await expect(page.getByTestId('course-measured')).toBeVisible();
  await noSideways(page);

  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '5:try');
  await page.getByTestId('course-patch').click();
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await expect(page.getByTestId('course-measured').locator('[data-measure="failRate"]')).toHaveAttribute('data-change', 'better');
  await noSideways(page);
  expect(errors).toEqual([]);
});

test('course: Skip to end on a 30-minute simulation shows progress feedback and finishes cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Lesson 1.5 uses flash-crowd (durationS = 1800 = 30 min)
  await page.goto('/learn/?lang=en&lesson=1.5');
  await expect(page.getByTestId('course-frame-skeleton')).toHaveCount(0, { timeout: 30_000 });
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '2:run');

  await page.getByTestId('course-run').click();
  const skipBtn = page.getByTestId('course-skip');
  await expect(skipBtn).toBeVisible({ timeout: 15_000 });
  await skipBtn.click();

  // Immediately shows busy feedback instead of appearing frozen
  await expect(skipBtn).toBeDisabled();
  await expect(page.getByTestId('course-status')).toContainText(/Skipping to end…|The run ended\./);

  // Completes cleanly to done
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await expect(skipBtn).toHaveCount(0);
  await expect(page.getByTestId('course-measured')).toBeVisible();
  expect(errors).toEqual([]);
});

test('course: 1.1 queues challenge auto-reset if entering while previous run is still running', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Default 1x speed so the step-4 run stays running while we click Next into the challenge
  await page.goto('/learn/?lang=en&lesson=1.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(page.getByTestId('course-frame-skeleton')).toHaveCount(0, { timeout: 30_000 });

  for (let k = 0; k < 4; k++) await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '4:try');
  await page.getByTestId('course-patch').click();

  type S = { getState: () => { nodes: { id: string; data: { node: { params?: { serviceMs?: { mean: number; cv?: number } } } } }[] } };
  const apiCv = () =>
    frame.locator('body').evaluate(() => (window as unknown as { __loadsketch: S }).__loadsketch.getState().nodes.find((n) => n.id === 'api')?.data.node.params?.serviceMs?.cv);
  await expect.poll(apiCv).toBe(2);

  // Start run on step 4, then advance to step 5 (challenge) BEFORE the run finishes
  await page.getByTestId('course-run').click();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'running', { timeout: 15_000 });
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '5:challenge');

  // While still running, the iframe cannot reset yet, so "Restored..." must NOT falsely show
  await expect(page.getByTestId('course-reset-note')).toHaveCount(0);
  expect(await apiCv()).toBe(2);

  // Finish the in-flight run: the queued reset now applies and confirms
  await page.getByTestId('course-skip').click();
  await expect(page.getByTestId('course-reset-note')).toBeVisible({ timeout: 30_000 });
  await expect.poll(apiCv).toBe(1);
  expect(errors).toEqual([]);
});

const WAVE2_BATCH1 = ['1.4', '2.3', '2.6', '3.4', '3.5', '5.3', '5.4', '5.5'] as const;
const WAVE2_BATCH2 = ['4.3', '4.4', '4.5', '4.6', '6.3', '6.4', '6.5'] as const;

test('course: Wave 2 Batch 1 lessons each open and complete their first run', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const id of WAVE2_BATCH1) {
    await page.goto(`/learn/?lang=en&speed=300&lesson=${id}`);
    await expect(page.getByTestId('course-frame-skeleton')).toHaveCount(0, { timeout: 30_000 });
    const frame = page.frameLocator('[data-testid="course-frame"]');
    await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
    // Advance until the first run step, run it, and verify answers/measurements appear
    for (let k = 0; k < 10; k++) {
      const stepAttr = await page.getByTestId('course-step').getAttribute('data-step');
      if (stepAttr?.endsWith(':run')) break;
      await page.getByTestId('course-next').click();
    }
    await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', /:run$/);
    await page.getByTestId('course-run').click();
    await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 90_000 });
    await expect(page.getByTestId('course-measured')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('course: Wave 2 Batch 2 lessons and 6.5 guide each open and complete their first run', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const id of WAVE2_BATCH2) {
    await page.goto(`/learn/?lang=en&speed=300&lesson=${id}`);
    await expect(page.getByTestId('course-frame-skeleton')).toHaveCount(0, { timeout: 30_000 });
    const frame = page.frameLocator('[data-testid="course-frame"]');
    await expect(frame.locator('[data-node]').first()).toBeVisible({ timeout: 30_000 });
    for (let k = 0; k < 10; k++) {
      const stepAttr = await page.getByTestId('course-step').getAttribute('data-step');
      if (stepAttr?.endsWith(':run')) break;
      await page.getByTestId('course-next').click();
    }
    await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', /:run$/);
    await page.getByTestId('course-run').click();
    await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'done', { timeout: 90_000 });
    await expect(page.getByTestId('course-measured')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('course: 6.4 renders numbered triage loop and bullet symptom clues as semantic lists (4 li each)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const lang of ['en', 'zh-TW'] as const) {
    await page.goto(`/learn/?lang=${lang}&lesson=6.4`);
    await page.evaluate(() => localStorage.clear());
    await page.goto(`/learn/?lang=${lang}&lesson=6.4`);
    await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '0:read');
    const stepBody = page.locator('.course-steps-in');
    // Step 0: 4-step numbered triage loop
    await expect(stepBody.locator('ol.course-list > li')).toHaveCount(4);
    // Advance to Step 2: 4 bullet symptom clues
    await page.getByTestId('course-next').click();
    await page.getByTestId('course-next').click();
    await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '2:read');
    await expect(stepBody.locator('ul.course-list > li')).toHaveCount(4);
  }
  expect(errors).toEqual([]);
});

test('course: lesson panel collapses and expands, stays in fixed position, persists across reload, and supports keyboard', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/learn/?lang=en&theme=light&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });

  const toggle = page.getByTestId('course-panel-toggle');
  const steps = page.getByTestId('course-steps');
  const frameEl = page.getByTestId('course-frame');

  await expect(steps).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toHaveAttribute('aria-controls', 'course-steps-panel');
  await expect(page.getByTestId('course-panel-step')).toHaveCount(0);

  const toggleBefore = (await toggle.boundingBox())!;
  const frameBefore = (await frameEl.boundingBox())!;

  // Single click collapses the lesson panel and widens the simulator
  await toggle.click();
  await expect(steps).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('course-panel-step')).toHaveText(/^1\/\d+$/);

  const toggleAfter = (await toggle.boundingBox())!;
  const frameAfter = (await frameEl.boundingBox())!;
  expect(Math.abs(toggleAfter.x - toggleBefore.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(toggleAfter.y - toggleBefore.y)).toBeLessThanOrEqual(1);
  expect(frameAfter.width).toBeGreaterThan(frameBefore.width + 300);
  await noSideways(page);

  // zh-TW translations are active on the collapsed button
  await pickLang(page, 'course-lang', 'zh-TW');
  await expect(toggle).toContainText('展開課文');
  await expect(toggle).toHaveAttribute('aria-label', /展開課文面板（第 1／\d+ 步）/);
  await pickLang(page, 'course-lang', 'en');

  // Collapsed state persists across reload
  await page.reload();
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await expect(steps).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('course-panel-step')).toHaveText(/^1\/\d+$/);

  // Keyboard toggle (Enter) expands back and persists
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(steps).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const frameRestored = (await frameEl.boundingBox())!;
  expect(Math.abs(frameRestored.width - frameBefore.width)).toBeLessThanOrEqual(2);

  await page.reload();
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await expect(steps).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // Blocked localStorage falls back cleanly without throwing
  const page2 = await page.context().newPage();
  const errors2: string[] = [];
  page2.on('pageerror', (e) => errors2.push(e.message));
  await page2.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('storage disabled');
      },
    });
  });
  await page2.setViewportSize({ width: 1440, height: 900 });
  await page2.goto('/learn/?lang=en&lesson=2.1');
  await expect(page2.getByTestId('course-steps')).toBeVisible();
  await page2.getByTestId('course-panel-toggle').click();
  await expect(page2.getByTestId('course-steps')).toBeHidden();
  await page2.getByTestId('course-panel-toggle').click();
  await expect(page2.getByTestId('course-steps')).toBeVisible();
  await page2.close();
  expect(errors2).toEqual([]);
  expect(errors).toEqual([]);
});

test('course: running simulation and toggling Charts still work while lesson panel is collapsed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  // Default 1x speed so the simulation stays running while we toggle the lesson panel mid-run
  await page.goto('/learn/?lang=en&theme=light&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });

  // Pick both guesses on step 2, then move to step 3 (run)
  await page.getByTestId('course-next').click();
  await page.getByTestId('course-option-hit-most').click();
  await page.getByTestId('course-option-db-share-quarter').click();
  await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-step')).toHaveAttribute('data-step', '2:run');

  const toggle = page.getByTestId('course-panel-toggle');
  const simStatus = () =>
    frame.locator('body').evaluate(() => (window as unknown as { __loadsketch: { getState: () => { status: string } } }).__loadsketch.getState().status);

  // Start the run, then collapse and expand mid-run: execution must not be interrupted
  await page.getByTestId('course-run').click();
  await expect.poll(simStatus, { timeout: 15_000 }).toBe('running');
  await toggle.click();
  await expect(page.getByTestId('course-steps')).toBeHidden();
  await expect(page.getByTestId('course-panel-step')).toHaveText(/^3\/\d+$/);
  expect(await simStatus()).toBe('running');

  // Charts toggle still works while collapsed and running
  await page.getByTestId('course-charts').click();
  await expect(frame.getByTestId('metrics-side')).toBeVisible();
  await page.getByTestId('course-charts').click();
  await expect(frame.getByTestId('metrics-side')).toHaveCount(0);

  // Expand mid-run, trigger Skip to end, collapse again, and let the run finish while collapsed
  await toggle.click();
  await expect(page.getByTestId('course-steps')).toBeVisible();
  await expect(page.getByTestId('course-status')).toHaveAttribute('data-status', 'running');
  await page.getByTestId('course-skip').click();
  await toggle.click();
  await expect(page.getByTestId('course-steps')).toBeHidden();
  await expect.poll(simStatus, { timeout: 60_000 }).toBe('done');

  // Expand the lesson panel: answers and measurements from that run are revealed
  await toggle.click();
  await expect(page.getByTestId('course-steps')).toBeVisible();
  await expect(page.getByTestId('course-answers')).toBeVisible();
  await expect(page.getByTestId('course-answer-hit')).toBeVisible();
  await expect(page.getByTestId('course-answer-db-share')).toBeVisible();
  await expect(page.getByTestId('course-measured')).toBeVisible();
  const rightCount = await page.locator('[data-testid^="course-answer-"][data-right]').count();
  expect(rightCount).toBeGreaterThanOrEqual(1);

  // Advance to Finish step and verify the score is kept on the finish screen and across reload
  while (!(await page.getByTestId('course-finish').isVisible())) await page.getByTestId('course-next').click();
  await expect(page.getByTestId('course-score')).toHaveAttribute('data-right', String(rightCount));
  await page.reload();
  await expect(page.getByTestId('course-finish')).toBeVisible();
  await expect(page.getByTestId('course-score')).toHaveAttribute('data-right', String(rightCount));
  expect(errors).toEqual([]);
});

test('course: lesson panel re-centres the architecture diagram on desktop collapse and expand', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/learn/?lang=en&theme=light&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(300);

  const measureDiagram = async () => {
    const pane = (await frame.locator('.react-flow').boundingBox())!;
    const nodes = frame.locator('[data-node]');
    const count = await nodes.count();
    let left = Infinity;
    let right = -Infinity;
    for (let k = 0; k < count; k++) {
      const b = (await nodes.nth(k).boundingBox())!;
      left = Math.min(left, b.x);
      right = Math.max(right, b.x + b.width);
    }
    const nodesCenterX = (left + right) / 2;
    const paneCenterX = pane.x + pane.width / 2;
    return { pane, left, right, offsetRatio: Math.abs(nodesCenterX - paneCenterX) / pane.width };
  };

  const toggle = page.getByTestId('course-panel-toggle');
  const before = await measureDiagram();
  expect(before.offsetRatio).toBeLessThan(0.12);

  // Collapse: canvas widens and diagram re-centres inside the wider pane
  await toggle.click();
  await expect(page.getByTestId('course-steps')).toBeHidden();
  await expect
    .poll(async () => (await measureDiagram()).pane.width)
    .toBeGreaterThan(before.pane.width + 300);
  await expect
    .poll(async () => (await measureDiagram()).offsetRatio)
    .toBeLessThan(0.12);
  const collapsed = await measureDiagram();
  expect(collapsed.left).toBeGreaterThanOrEqual(collapsed.pane.x - 2);
  expect(collapsed.right).toBeLessThanOrEqual(collapsed.pane.x + collapsed.pane.width + 2);

  // Expand back: diagram re-centres cleanly inside the narrower pane without clipping
  await toggle.click();
  await expect(page.getByTestId('course-steps')).toBeVisible();
  await expect
    .poll(async () => (await measureDiagram()).offsetRatio)
    .toBeLessThan(0.12);
  const expanded = await measureDiagram();
  expect(expanded.left).toBeGreaterThanOrEqual(expanded.pane.x - 2);
  expect(expanded.right).toBeLessThanOrEqual(expanded.pane.x + expanded.pane.width + 2);
  expect(errors).toEqual([]);
});

test('course: lesson panel toggle stays visible and clickable after scrolling on mobile', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/?lang=en&theme=light&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });

  // Scroll down past the prose into the simulator area
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);

  // Sticky top bar keeps the toggle button in the viewport and directly clickable
  const toggle = page.getByTestId('course-panel-toggle');
  await expect(toggle).toBeInViewport();
  const box = (await toggle.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(60);

  await toggle.click();
  await expect(page.getByTestId('course-steps')).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await noSideways(page);
  expect(errors).toEqual([]);
});

test('course: lesson panel top bar never overflows around 721px in English or Chinese', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const width of [320, 719, 721, 800, 960, 961, 1025]) {
    await page.setViewportSize({ width, height: 844 });
    for (const lang of ['en', 'zh-TW'] as const) {
      await page.goto(`/learn/?lang=${lang}&theme=light&lesson=2.1`);
      await page.evaluate(() => localStorage.removeItem('loadsketch-course-panel'));
      await page.goto(`/learn/?lang=${lang}&theme=light&lesson=2.1`);
      const toggle = page.getByTestId('course-panel-toggle');
      await expect(toggle).toBeVisible();
      await noSideways(page);
      const barRight = await page.locator('.course-bar').evaluate((el) => el.scrollWidth);
      expect(barRight, `${width}px ${lang} expanded`).toBeLessThanOrEqual(width);

      // Collapse and check again (includes step badge)
      await toggle.click();
      await expect(page.getByTestId('course-panel-step')).toBeVisible();
      await noSideways(page);
      const barRightCollapsed = await page.locator('.course-bar').evaluate((el) => el.scrollWidth);
      expect(barRightCollapsed, `${width}px ${lang} collapsed`).toBeLessThanOrEqual(width);
    }
  }
  expect(errors).toEqual([]);
});

test('course: the top bar links to the GitHub repo on the contents page and in a lesson, on a laptop and a phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [lang, title] of [['en', 'View the source on GitHub'], ['zh-TW', '在 GitHub 上看原始碼']] as const) {
      for (const path of [`/learn/?lang=${lang}`, `/learn/?lang=${lang}&lesson=2.1`]) {
        await page.goto(path);
        const link = page.getByTestId('course-github');
        await expect(link, `${width}px ${path}`).toBeVisible();
        await expect(link).toHaveAttribute('href', 'https://github.com/minchenlee/loadsketch');
        await expect(link).toHaveAttribute('target', '_blank');
        await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        await expect(link).toHaveAttribute('aria-label', 'GitHub');
        await expect(link).toHaveAttribute('title', title);
        await noSideways(page);
      }
    }
  }
  expect(errors).toEqual([]);
});

test('course: lesson panel collapses and expands cleanly at phone width without sideways scroll', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/?lang=en&theme=light&lesson=2.1');
  const frame = page.frameLocator('[data-testid="course-frame"]');
  await expect(frame.locator('[data-node="cache"]')).toBeVisible({ timeout: 30_000 });

  const toggle = page.getByTestId('course-panel-toggle');
  const steps = page.getByTestId('course-steps');
  const frameEl = page.getByTestId('course-frame');

  await expect(steps).toBeVisible();
  await noSideways(page);
  const toggleBefore = (await toggle.boundingBox())!;

  // Collapse on mobile: steps hide, simulator moves to top and fills viewport height
  await toggle.click();
  await expect(steps).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('course-panel-step')).toHaveText(/^1\/\d+$/);
  await noSideways(page);

  const toggleAfter = (await toggle.boundingBox())!;
  const frameAfter = (await frameEl.boundingBox())!;
  expect(Math.abs(toggleAfter.x - toggleBefore.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(toggleAfter.y - toggleBefore.y)).toBeLessThanOrEqual(1);
  expect(frameAfter.y).toBeLessThan(60);
  expect(frameAfter.height).toBeGreaterThan(750);

  // Switch to zh-TW on mobile collapsed: still no sideways scroll
  await pickLang(page, 'course-lang', 'zh-TW');
  await noSideways(page);

  // Expand back on mobile
  await toggle.click();
  await expect(steps).toBeVisible();
  await noSideways(page);
  expect(errors).toEqual([]);
});

/** Buttons and labels under `scope` whose text runs past their own box or past the scope's box. */
const overflowing = (page: Page, scope: string) =>
  page.evaluate((sel) => {
    const out: string[] = [];
    for (const root of document.querySelectorAll<HTMLElement>(sel)) {
      const box = root.getBoundingClientRect();
      if (!box.width) continue;
      for (const el of root.querySelectorAll<HTMLElement>('button, a.btn, [role="radio"], .course-step-badge')) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        const label = (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 60);
        if (el.scrollWidth > el.clientWidth + 1) out.push(`text past its box: "${label}" (${el.scrollWidth} > ${el.clientWidth})`);
        if (r.left < box.left - 1 || r.right > box.right + 1) out.push(`box past ${sel}: "${label}" (${Math.round(r.left)}..${Math.round(r.right)} not in ${Math.round(box.left)}..${Math.round(box.right)})`);
      }
    }
    return out;
  }, scope);

test('course: the longest Next and Next lesson titles wrap inside the lesson panel, desktop and phone, English and Chinese', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // the lesson text is what is checked here: do not load the simulator in the frame
  await page.route((u) => u.pathname === '/app/' || u.pathname === '/app/index.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>frame</title>' }));
  await page.goto('/learn/?lang=en&theme=dark');
  await expect(page.locator('[data-testid^="course-lesson-"]').first()).toBeVisible();
  // from the course itself: the 3 longest "Next: <step title>" per language, and the longest "Next lesson: <title>"
  type Pick = { id: string; step: number };
  const picks = await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path) as Promise<Record<string, unknown>>;
    const { COURSE } = (await load('/src/learn/course.ts')) as unknown as { COURSE: { id: string; title: string }[] };
    const { pagesOf, nextTitle } = (await load('/src/course/steps.ts')) as unknown as { pagesOf: (l: unknown) => unknown[]; nextTitle: (p: unknown[], i: number) => string | undefined };
    const { ZH } = (await load('/src/i18n/zh-TW.ts')) as unknown as { ZH: Record<string, string> };
    const wide = (s: string) => [...s].reduce((n, c) => n + (c.codePointAt(0)! > 0x2e80 ? 2 : 1), 0);
    const steps: { id: string; step: number; en: number; zh: number }[] = [];
    for (const l of COURSE) {
      const pages = pagesOf(l);
      pages.forEach((_, i) => {
        const title = nextTitle(pages, i);
        if (title) steps.push({ id: l.id, step: i, en: wide(title), zh: wide(ZH[title] || title) });
      });
    }
    const top = (key: 'en' | 'zh') => [...steps].sort((a, b) => b[key] - a[key]).slice(0, 3).map(({ id, step }) => ({ id, step }));
    const before = (key: 'en' | 'zh') => {
      const k = COURSE.slice(1).map((l, i) => ({ i, n: key === 'en' ? wide(l.title) : wide(ZH[l.title] || l.title) })).sort((a, b) => b.n - a.n)[0].i;
      return { id: COURSE[k].id, step: pagesOf(COURSE[k]).length - 1 };
    };
    return { en: [...top('en'), before('en')], 'zh-TW': [...top('zh'), before('zh')] };
  });
  expect(picks.en).toHaveLength(4);
  const bad: string[] = [];
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const lang of ['en', 'zh-TW'] as const) {
      for (const { id, step } of picks[lang] as Pick[]) {
        await page.goto(`/learn/?lang=${lang}&theme=dark&lesson=${id}`);
        await page.evaluate(() => localStorage.clear());
        await page.goto(`/learn/?lang=${lang}&theme=dark&lesson=${id}`);
        await expect(page.getByTestId('course-step')).toBeVisible();
        for (let i = 0; i < step; i++) {
          const at = await page.getByTestId('course-step').getAttribute('data-step');
          // guess every question so the next button shows the next step's title, not "Skip"
          for (const g of await page.locator('[data-testid^="course-guess-"]').all()) {
            const first = g.locator('[role="radio"]').first();
            if ((await first.getAttribute('aria-checked')) !== 'true') await first.click();
          }
          await page.getByTestId('course-next').click();
          await expect(page.getByTestId('course-step')).not.toHaveAttribute('data-step', at!);
        }
        for (const g of await page.locator('[data-testid^="course-guess-"]').all()) {
          const first = g.locator('[role="radio"]').first();
          if ((await first.getAttribute('aria-checked')) !== 'true') await first.click();
        }
        const button = page.getByTestId(await page.getByTestId('course-finish').isVisible() ? 'course-next-lesson' : 'course-next');
        await expect(button).toBeVisible();
        if (!/^(Next|下一)/.test((await button.textContent()) ?? '')) bad.push(`${width} ${lang} ${id} step ${step}: no titled next button`);
        for (const p of await overflowing(page, '.course-steps')) bad.push(`${width} ${lang} ${id} step ${step}: ${p}`);
        const [sw, w] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
        if (sw > w) bad.push(`${width} ${lang} ${id}: page scrolls sideways (${sw} > ${w})`);
      }
    }
  }
  expect(bad).toEqual([]);
  expect(errors).toEqual([]);
});
