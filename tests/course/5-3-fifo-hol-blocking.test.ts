// Lesson 5.3 (fifo-poison). Every expected answer is read from a run of the engine, never typed in.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { applyPatches } from '../../src/learn/oncall.ts';
import { pageTries, patched } from './pageTries.ts';
import { lessonRuns, setParam, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['5.3'];
const { run, original, passed, question } = lessonRuns(lesson);
const q = (k: string, v: unknown) => setParam('q', k, v);
const ledger = (k: string, v: unknown) => setParam('ledger', k, v);

describe('FIFO and head-of-line blocking lesson (5.3): questions', () => {
  it('as shipped: ledger is mostly idle, yet head-of-line blocking drives async p99 to tens of seconds', () => {
    const base = run();
    expect(question('worker-busy').answer(base)).toBe('idle');
    expect(question('async-p99').answer(base)).toBe('huge');
    expect(base.result.nodes.q.holBlocked).toBeGreaterThan(10000);
    expect(base.result.nodes.q.queueDepthMax).toBeGreaterThan(5000);
  }, SLOW);

  it('without poison messages, async p99 stays under 1 second', () => {
    expect(question('async-p99').answer(run(ledger('poisonRate', 0)))).toBe('fast');
  }, SLOW);
});

describe('FIFO and head-of-line blocking lesson (5.3): the try steps as the page runs them', () => {
  it('consecutive try steps reset earlier try params cleanly', () => {
    for (const t of pageTries(lesson)) {
      expect(applyPatches(original, t.stacked), `step ${t.step}`).toEqual(applyPatches(original, t.own));
    }
  });

  it('try 1 (groups=256) cuts holBlocked and queueDepthMax sharply; try 2 (vis=2000, maxReceives=2) drops asyncP99 to a few seconds; try 3 (standard) eliminates holBlocked', () => {
    const [first, second, third] = pageTries(lesson);
    const base = run();

    const r1 = run(patched(first.stacked));
    expect(r1.result.nodes.q.holBlocked).toBeLessThan(base.result.nodes.q.holBlocked! / 4);
    expect(r1.result.nodes.q.queueDepthMax).toBeLessThan(base.result.nodes.q.queueDepthMax! / 5);
    expect(question('async-p99').answer(r1)).toBe('huge');

    const r2 = run(patched(second.stacked));
    expect(question('async-p99').answer(r2)).toBe('seconds');
    expect(r2.result.summary.asyncLatencyMs.p99).toBeLessThan(5000);

    const r3 = run(patched(third.stacked));
    expect(question('async-p99').answer(r3)).toBe('fast');
    expect(r3.result.nodes.q.holBlocked ?? 0).toBe(0);
  }, 4 * SLOW);
});

describe('FIFO and head-of-line blocking lesson (5.3): challenge', () => {
  it('raising groups and lowering visibilityTimeoutMs + maxReceives passes; single levers or rule violations do not', () => {
    expect(passed(run())).toEqual([]);
    // Single levers alone are not enough
    expect(passed(run(q('groups', 256)))).toEqual([]);
    expect(passed(run(q('visibilityTimeoutMs', 2000), q('maxReceives', 2)))).toEqual([]);
    // Combined fix passes
    expect(passed(run(q('groups', 256), q('visibilityTimeoutMs', 2000), q('maxReceives', 2)))).toEqual(['fifo-poison/unblock']);
    // Rule violations fail
    expect(passed(run(q('ordering', 'standard')))).toEqual([]);
    expect(passed(run(q('groups', 256), q('visibilityTimeoutMs', 2000), q('maxReceives', 2), q('delivery', 'at_most_once')))).toEqual([]);
    expect(passed(run(q('groups', 256), q('visibilityTimeoutMs', 2000), q('maxReceives', 2), ledger('poisonRate', 0)))).toEqual([]);
    expect(passed(run(q('groups', 256), q('visibilityTimeoutMs', 2000), q('maxReceives', 2), ledger('instances', 8)))).toEqual([]);
    // Async cheats fail
    expect(passed(run(q('groups', 256), q('visibilityTimeoutMs', 2000), q('maxReceives', 2), ledger('serviceMs', { mean: 1e6, cv: 0 })))).toEqual([]);
    expect(passed(run(q('groups', 256), q('visibilityTimeoutMs', 2000), q('maxReceives', 2), q('messageTtlS', 0.001)))).toEqual([]);
  }, 4 * SLOW);
});
