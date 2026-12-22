// Getting things done: nothing edited is lost, components connect themselves, everything can be
// found from the keyboard, and an error says what is wrong.
import { expect, test, type Page } from '@playwright/test';

type St = {
  nodes: { id: string; position: { x: number; y: number } }[];
  edges: { id: string }[];
  past: unknown[];
  example: string | null;
  scenario: { name?: string; traffic: { rps: number } };
  selected: { id: string } | null;
  setScenario(s: unknown): void;
  updateNode(id: string, p: { params: Record<string, unknown> }): void;
  remove(s: { type: 'node'; id: string }): void;
  addNode(kind: string, x: number, y: number): void;
};
type W = { __loadsketch: { getState(): St } };
const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as W).__loadsketch.getState();
    return { nodes: s.nodes.map((n) => n.id), at: s.nodes.map((n) => n.position), edges: s.edges.map((e) => e.id), steps: s.past.length, example: s.example, rps: s.scenario.traffic.rps, selected: s.selected?.id ?? null };
  });
const instances = (page: Page, n: number) => page.evaluate((v) => (window as unknown as W).__loadsketch.getState().updateNode('api', { params: { instances: v } }), n);
const drafts = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('loadsketch-drafts') ?? '{"drafts":[]}') as { drafts: unknown[] }).drafts.length);
const newDesign = async (page: Page) => {
  await page.getByTestId('file-menu').click();
  await page.getByTestId('new-design').click();
  await expect(page.locator('[data-node]')).toHaveCount(0);
};
const add = (page: Page, kind: string) => page.locator(`.sd-pal[data-kind="${kind}"]`).click();

test.use({ viewport: { width: 1440, height: 900 }, contextOptions: { reducedMotion: 'reduce' } });

test('drafts: a reload keeps the edits, at once and with the scenario; undone edits leave nothing', async ({ page }) => {
  await page.goto('/app/?example=retry-storm');
  await expect(page.locator('[data-node="api"]')).toBeVisible();
  await page.evaluate(() => {
    const s = (window as unknown as W).__loadsketch.getState();
    s.remove({ type: 'node', id: 'cache' });
    s.setScenario({ ...s.scenario, name: 'Custom', traffic: { ...s.scenario.traffic, rps: 123 } });
  });
  // no wait: the page writes what is pending as it goes
  await page.reload();
  await expect(page.locator('[data-node="api"]')).toBeVisible();
  const after = await state(page);
  expect(after.nodes).not.toContain('cache');
  expect(after.rps).toBe(123);
  expect(after.example).toBe('retry-storm');
  await expect(page.getByTestId('kept')).toBeVisible();
  // the address opened again, not reloaded: the example it names
  await page.goto('/app/?example=retry-storm&speed=1');
  await expect(page.locator('[data-node="cache"]')).toBeVisible();
  expect(await drafts(page)).toBe(1);
  // an edit taken back is no draft
  await instances(page, 9);
  await expect.poll(() => drafts(page)).toBe(2);
  await page.getByTestId('undo').click();
  await expect.poll(() => drafts(page)).toBe(1);
});

test('drafts: opening another design says where the edits are, and brings them back; a new visit offers them', async ({ page, context }) => {
  await page.goto('/app/?example=three-tier');
  await expect(page.locator('[data-node]')).toHaveCount(5);
  await add(page, 'queue');
  await newDesign(page);
  await page.getByTestId('notice').getByRole('button', { name: '回到那份設計' }).click();
  await expect(page.locator('[data-node]')).toHaveCount(6);
  // from the file menu too
  await newDesign(page);
  await page.getByTestId('file-menu').click();
  await page.getByTestId('recent-design').click();
  await expect(page.locator('[data-node]')).toHaveCount(6);
  // a fresh tab: the example, with the offer to go on
  const b = await context.newPage();
  await b.goto('/app/');
  await expect(b.locator('[data-node]')).toHaveCount(5);
  await b.getByTestId('notice').getByRole('button', { name: '繼續編輯' }).click();
  await expect(b.locator('[data-node]')).toHaveCount(6);
  await b.close();
  // forgotten, and that can be taken back
  await newDesign(page);
  await page.getByTestId('file-menu').click();
  await page.getByTestId('forget-recent').click();
  expect(await drafts(page)).toBe(0);
  await page.getByTestId('notice').getByRole('button', { name: '復原' }).click();
  expect(await drafts(page)).toBe(1);
});

test('drafts: a design brief goes on after a reload; an open incident is not kept (it holds the answer)', async ({ page }) => {
  await page.goto('/app/');
  await page.getByTestId('open-practice').click();
  await page.getByTestId('brief-start-brief-notify').click();
  await expect(page.locator('[data-node]')).toHaveCount(2);
  await add(page, 'service');
  await page.reload();
  await expect(page.getByTestId('problem-brief-notify')).toBeVisible();
  await expect(page.locator('[data-node]')).toHaveCount(3);
  const before = await drafts(page);
  await page.getByTestId('open-practice').click();
  await page.locator('[data-testid^="oncall-start-"]').first().click();
  await expect(page.getByTestId('practice')).toHaveCount(0);
  await page.evaluate(() => (window as unknown as W).__loadsketch.getState().addNode('queue', 0, 900));
  await page.waitForTimeout(800); // longer than the wait before a draft is written
  expect(await drafts(page)).toBe(before);
});

test('building: clicked components connect one after another, on free places; each is one undo step', async ({ page }) => {
  await page.goto('/app/');
  await newDesign(page);
  await expect(page.getByTestId('empty-canvas')).toBeVisible();
  for (const k of ['client', 'load_balancer', 'service', 'cache', 'database']) await add(page, k);
  await expect(page.getByTestId('empty-canvas')).toHaveCount(0);
  const s = await state(page);
  expect(s.edges).toEqual(['client->load_balancer', 'load_balancer->service', 'service->cache', 'service->database']);
  expect(s.steps).toBe(5);
  for (const [i, a] of s.at.entries()) for (const b of s.at.slice(i + 1)) expect(Math.abs(a.x - b.x) >= 200 || Math.abs(a.y - b.y) >= 120).toBe(true);
  for (const id of s.nodes) await expect(page.locator(`[data-node="${id}"]`)).toBeInViewport({ ratio: 0.99 });
  await page.getByTestId('undo').click();
  expect((await state(page)).edges).toHaveLength(3);
  expect((await state(page)).nodes).toHaveLength(4);
});

test('building: a line let go over empty space picks the component it goes to; ⌘D duplicates', async ({ page }) => {
  await page.goto('/app/?example=three-tier');
  const dot = page.locator('.react-flow__node[data-id="api"] .react-flow__handle-right');
  const box = (await dot.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 60, box.y + 170, { steps: 8 });
  await page.mouse.up();
  const find = page.getByTestId('quick-find');
  await expect(find).toBeVisible();
  await expect(find.locator('[data-find="add:client"]')).toHaveCount(0); // nothing calls the users
  await page.keyboard.type('佇列');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-node="queue"]')).toBeVisible();
  expect((await state(page)).edges).toContain('api->queue');
  await page.keyboard.press('ControlOrMeta+d');
  await expect(page.locator('[data-node]')).toHaveCount(7);
  expect((await state(page)).selected).toBe('queue2');
});

test('find anything: an example, an action and a part of the canvas, from the keyboard', async ({ page }) => {
  await page.goto('/app/?example=three-tier');
  await expect(page.locator('[data-node]')).toHaveCount(5);
  const find = page.getByTestId('quick-find');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('retry-storm');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).example).toBe('retry-storm');
  await expect(find).toHaveCount(0);
  await page.getByTestId('find-open').click();
  await page.keyboard.type('postgres');
  await find.locator('[data-find="go:db"]').click();
  await expect.poll(async () => (await state(page)).selected).toBe('db');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('zzzz');
  await expect(find).toContainText('找不到');
  await page.keyboard.press('Escape');
  await expect(find).toHaveCount(0);
  // a dialog opened from it
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('terraform');
  await find.locator('[data-find="terraform"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('run errors name the cause, lead to it, and go when it is fixed; old results say they are old', async ({ page }) => {
  await page.goto('/app/?example=three-tier&speed=300');
  await expect(page.locator('[data-node]')).toHaveCount(5);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByTestId('bottleneck')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('stale')).toHaveCount(0);
  await instances(page, 9);
  await expect(page.getByTestId('stale')).toBeVisible();
  // saved to a file, the results are as old as before
  await Promise.all([page.waitForEvent('download'), page.keyboard.press('ControlOrMeta+s')]);
  await expect(page.getByTestId('kept')).toHaveCount(0);
  await expect(page.getByTestId('stale')).toBeVisible();
  await page.evaluate(() => (window as unknown as W).__loadsketch.getState().remove({ type: 'node', id: 'lb' }));
  await page.keyboard.press('ControlOrMeta+Enter');
  const error = page.getByTestId('run-error');
  await expect(error).toContainText('沒有連出去的線');
  await error.getByRole('button', { name: '帶我去看' }).click();
  expect((await state(page)).selected).toBe('users');
  await page.getByTestId('undo').click();
  await expect(error).toHaveCount(0);
});
