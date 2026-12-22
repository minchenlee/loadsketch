import { expect, test, type Page } from '@playwright/test';

type S = { getState: () => { status: string; fixOpen: boolean; result: { summary: { errorRate: number } } | null; undo: () => void; design: () => { nodes: { id: string; params?: Record<string, unknown> }[] }; loadExample: (n: string) => void } };
const state = <T>(page: Page, f: (s: ReturnType<S['getState']>) => T) => page.evaluate(`(${f.toString()})(window.__loadsketch.getState())`) as Promise<T>;

async function finishRun(page: Page) {
  await page.getByTestId('skip-to-end').click();
  await expect.poll(() => state(page, (s) => s.status), { timeout: 60_000 }).toBe('done');
}
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.getByTestId('run').click();
  await finishRun(page);
}

test('find a fix: ranks the changes, applies the best one in one undo step, and a hand edit ends that', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, '/app/?example=gray-failure&lang=en');
  const before = await state(page, (s) => s.result!.summary.errorRate);
  expect(before).toBeGreaterThan(0.1);
  await page.getByTestId('find-fix-open').click();
  const panel = page.getByTestId('find-fix');
  await expect(panel.getByTestId('find-fix-before')).toContainText('of requests failed');
  await expect(panel.getByTestId('find-fix-headline')).toBeVisible({ timeout: 150_000 });
  const best = panel.getByTestId('find-fix-card').first();
  await expect(best).toHaveAttribute('data-verdict', 'fixed');
  await expect(best).toHaveAttribute('data-fix', 'outlier@lb');
  await expect(best).toContainText('Same result in 3 of 3 runs');

  // apply: the canvas gets the setting and runs with what the card promised
  const lb = () => state(page, (s) => s.design().nodes.find((n) => n.id === 'lb')!.params?.outlier);
  await best.getByTestId('find-fix-apply').click();
  await finishRun(page);
  expect(await lb()).toBe('on');
  expect(await state(page, (s) => s.result!.summary.errorRate)).toBeLessThan(0.01);
  await expect(best.getByTestId('find-fix-apply')).toBeDisabled();
  // another change replaces it, it is not put on top
  const second = panel.getByTestId('find-fix-card').nth(1);
  await second.getByTestId('find-fix-apply').click();
  await finishRun(page);
  expect(await lb()).not.toBe('on');
  // one undo step each
  await page.evaluate(() => { const s = (window as unknown as { __loadsketch: S }).__loadsketch; s.getState().undo(); s.getState().undo(); });
  expect(await lb()).toBeUndefined();
  await expect(best.getByTestId('find-fix-apply')).toBeEnabled();

  // side by side
  await best.getByTestId('find-fix-compare').click();
  await expect(page.getByRole('dialog')).toContainText('Eject failing instances');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // a hand edit: the results are for another design now
  await page.evaluate(() => (window as unknown as { __loadsketch: { getState: () => { updateNode: (id: string, p: object) => void } } }).__loadsketch.getState().updateNode('api', { params: { instances: 7 } }));
  await expect(panel.getByTestId('find-fix-edited')).toBeVisible();
  await expect(best.getByTestId('find-fix-apply')).toBeDisabled();
  // another design: the panel goes
  await page.evaluate(() => (window as unknown as { __loadsketch: S }).__loadsketch.getState().loadExample('three-tier'));
  await expect(panel).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('find a fix: a stopped search keeps what it found; not offered inside another page', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, '/app/?example=gray-failure&lang=en');
  await page.getByTestId('find-fix-open').click();
  await expect(page.getByTestId('find-fix-running')).toBeVisible();
  await page.getByTestId('find-fix-cancel').click();
  await expect(page.getByTestId('find-fix-cancelled')).toBeVisible();
  await expect(page.getByTestId('find-fix-running')).toHaveCount(0);

  await open(page, '/app/?example=gray-failure&lang=en&embed=1&panels=bottom');
  await expect(page.getByTestId('kpis')).toBeVisible();
  await expect(page.getByTestId('find-fix-open')).toHaveCount(0);
});

test('find a fix: not offered in practice, where finding it is the exercise', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, '/app/?example=gray-failure&lang=en');
  await expect(page.getByTestId('find-fix-open')).toBeVisible();
  for (const start of ['problem-start-solo-shortener', 'oncall-start-gray-errors']) {
    await page.getByTestId('open-practice').click();
    await page.getByTestId(start).click();
    await page.getByTestId('run').click();
    await finishRun(page);
    await expect(page.getByTestId('run-summary')).toBeVisible();
    await expect(page.getByTestId('find-fix-open')).toHaveCount(0);
  }
});

test('phone: find a fix opens in the drawer, and closing the drawer ends the search', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/app/?example=gray-failure&lang=en');
  await page.getByTestId('phone-tab-metrics').click();
  await page.getByTestId('find-fix-open').click();
  await expect(page.getByTestId('phone-drawer').getByTestId('find-fix')).toBeVisible();
  await page.getByTestId('phone-drawer-close').click();
  await expect(page.getByTestId('find-fix')).toHaveCount(0);
  expect(await state(page, (s) => s.fixOpen)).toBe(false);
});
