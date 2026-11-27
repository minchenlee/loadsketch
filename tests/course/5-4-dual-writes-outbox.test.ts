// Lesson 5.4 (order-outbox with the order-outbox scenario). Every expected answer is read from a
// run of the engine, never typed in.
import { describe, expect, it } from 'vitest';
import { EMPTY, withAnswers } from '../../src/course/progress.ts';
import { answerable, ctxOf, pagesOf } from '../../src/course/steps.ts';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { pageTries, patched } from './pageTries.ts';
import { lessonRuns, runOf, setParam, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['5.4'];
const { run, question } = lessonRuns(lesson);
const api = (k: string, v: unknown) => setParam('api', k, v);

describe('dual writes and outbox lesson (5.4): questions', () => {
  it('as shipped: thousands of dual-write gaps, ~23% user errors, tiny queue backlog', () => {
    const base = run();
    expect(question('gaps').answer(base)).toBe('thousands');
    expect(question('user-errors').answer(base)).toBe('quarter');
    expect(question('backlog').answer(base)).toBe('tiny');
    expect(base.result.nodes.api.dualWriteGaps).toBeGreaterThan(5000);
  }, SLOW);

  it('without the queue outage there are zero gaps and under 1% user errors', () => {
    const steady = runOf('order-outbox', 'steady');
    expect(question('gaps').answer(steady)).toBe('none');
    expect(question('user-errors').answer(steady)).toBe('none');
  }, SLOW);

  it('with the outbox on: zero gaps, zero user errors, a large catch-up backlog, and heavy relay retries + async p99', () => {
    const outbox = run(api('outbox', 'on'));
    expect(question('gaps').answer(outbox)).toBe('none');
    expect(question('user-errors').answer(outbox)).toBe('none');
    expect(question('backlog').answer(outbox)).toBe('thousands');
    expect(question('outbox-cost').answer(outbox)).toBe('heavy');
    expect(question('outbox-cost').answer(run())).toBe('tiny');
  }, SLOW);

  it('outbox-cost is not revealed or scored by an outbox=off run on the Turn on the outbox step, and scores heavy once outbox=on runs', () => {
    const pages = pagesOf(lesson);
    const tryIdx = pages.findIndex((p) => p.kind === 'try' && p.patch?.some((x) => 'node' in x && x.node === 'api' && x.params.outbox === 'on'));
    expect(tryIdx).toBeGreaterThan(0);
    const ctx = ctxOf(lesson, pages, tryIdx);
    const offRun = run();
    const onRun = run(api('outbox', 'on'));
    const guesses: Record<string, string> = { 'outbox-cost': 'heavy' };

    const idsOff = answerable(lesson, pages, tryIdx, ctx, guesses, offRun, offRun.scenario);
    expect(idsOff).not.toContain('outbox-cost');

    let progress = { ...EMPTY, guesses };
    const scoreIds = (ids: string[], r: typeof offRun) =>
      Object.fromEntries(lesson.questions.filter((q) => ids.includes(q.id)).map((q) => [q.id, q.answer(r)]));
    progress = withAnswers(progress, scoreIds(idsOff, offRun));
    expect(progress.answers['outbox-cost']).toBeUndefined();

    const idsOn = answerable(lesson, pages, tryIdx, ctx, guesses, onRun, onRun.scenario);
    expect(idsOn).toContain('outbox-cost');
    progress = withAnswers(progress, scoreIds(idsOn, onRun));
    expect(progress.answers['outbox-cost']).toBe('heavy');
  }, SLOW);
});

describe('dual writes and outbox lesson (5.4): the try steps as the page runs them', () => {
  it('first try eliminates gaps and errors while raising async p99; second try cuts outbox retries', () => {
    const [first, second] = pageTries(lesson);
    const base = run();
    const r1 = run(patched(first.stacked));
    expect(r1.result.nodes.api.dualWriteGaps).toBe(0);
    expect(r1.result.summary.errorRate).toBeLessThan(0.01);
    expect(r1.result.summary.asyncLatencyMs.p99).toBeGreaterThan(base.result.summary.asyncLatencyMs.p99);
    expect(r1.result.nodes.api.outboxRetries).toBeGreaterThan(0);

    const r2 = run(patched(second.stacked));
    expect(r2.result.nodes.api.dualWriteGaps).toBe(0);
    expect(r2.result.nodes.api.outboxRetries).toBeLessThan(r1.result.nodes.api.outboxRetries!);
  }, 2 * SLOW);
});
