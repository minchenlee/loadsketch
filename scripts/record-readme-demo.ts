// Records the README demo: the retry storm example, dark theme, canvas and metrics only.
// Run from the repo root: node scripts/record-readme-demo.ts
// Needs the Playwright browser the e2e tests use (npx playwright install chromium).
// Writes docs/images/retry-storm-en.webm and retry-storm-zh-TW.webm (not committed). The run is
// recorded at 3x; the GIF step plays it back faster (see the ffmpeg line at the end of this file).
import { spawn } from 'node:child_process';
import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'docs', 'images');
const PORT = 5322;
const BASE = `http://127.0.0.1:${PORT}`;
const SIZE = { width: 1280, height: 720 };

const LANGS = [
  { lang: 'en', locale: 'en-US' },
  { lang: 'zh-TW', locale: 'zh-TW' },
] as const;

type Store = { getState(): { status: string; run(): void } };

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${BASE}/app/`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('vite did not start');
}

async function record(lang: (typeof LANGS)[number]) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: join(ROOT, 'test-results', 'video'), size: SIZE }, colorScheme: 'dark', locale: lang.locale });
  // only the canvas and the metrics: the component list and the settings panel are closed
  await context.addInitScript(() => localStorage.setItem('loadsketch-panels', JSON.stringify({ left: false, right: false, bottom: true })));
  const page = await context.newPage();
  await page.goto(`${BASE}/app/?example=retry-storm&theme=dark&lang=${lang.lang}&speed=3`);
  await page.locator('[data-node="api"]').waitFor();
  await page.waitForTimeout(1500);

  await page.evaluate(() => (window as unknown as { __loadsketch: Store }).__loadsketch.getState().run());
  await page.waitForFunction(() => (window as unknown as { __loadsketch: Store }).__loadsketch.getState().status === 'done', null, { timeout: 120_000 });
  await page.waitForTimeout(4000);

  const video = page.video();
  await context.close();
  await browser.close();
  const webm = join(OUT, `retry-storm-${lang.lang}.webm`);
  renameSync(await video!.path(), webm);
  return webm;
}

mkdirSync(OUT, { recursive: true });
const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
try {
  await waitForServer();
  for (const lang of LANGS) console.log(`wrote ${await record(lang)}`);
} finally {
  vite.kill();
}

// GIF (800 px, 12 fps, 64 colours, played back 1.6x faster; about 4 MB each):
// ffmpeg -i retry-storm-en.webm -vf "setpts=PTS/1.6,fps=12,scale=800:-1:flags=lanczos,mpdecimate,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" retry-storm-en.gif
