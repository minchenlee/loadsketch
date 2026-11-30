// Lesson 4.3 (split-brain). Every expected answer is read from a run of the engine, never typed in.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { lessonRuns, setParam, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['4.3'];
const { run, passed, question } = lessonRuns(lesson);

describe('split brain lesson (4.3): questions', () => {
  it('base run has divergent writes and lost writes; fencing eliminates divergent writes at the cost of rejected writes', () => {
    const base = run();
    expect(question('split-brain-writes').answer(base)).toBe('thousands');
    expect(question('fencing-errors').answer(base)).toBe('low');
    expect(base.result.nodes.db.divergentWrites).toBeGreaterThan(1000);
    expect(base.result.nodes.db.lostWrites).toBeGreaterThan(0);

    const fenced = run(setParam('db', 'fencing', 'on'));
    expect(question('split-brain-writes').answer(fenced)).toBe('none');
    expect(question('fencing-errors').answer(fenced)).toBe('mid');
    expect(fenced.result.nodes.db.divergentWrites ?? 0).toBe(0);
    expect(fenced.result.nodes.db.lostWrites).toBe(base.result.nodes.db.lostWrites);
    expect(fenced.result.summary.errorRate).toBeGreaterThan(base.result.summary.errorRate);
  }, SLOW);

  it('raising failover time shrinks divergent writes while increasing timeouts and lost writes', () => {
    const base = run();
    const slower = run(setParam('db', 'failoverS', 30));
    expect(question('split-brain-writes').answer(slower)).toBe('hundreds');
    expect(slower.result.nodes.db.divergentWrites!).toBeLessThan(base.result.nodes.db.divergentWrites!);
    expect(slower.result.nodes.db.lostWrites!).toBeGreaterThan(base.result.nodes.db.lostWrites!);
    expect(slower.result.summary.errorRate).toBeGreaterThan(base.result.summary.errorRate);
  }, SLOW);

  it('fencing-errors option labels match its contiguous 3% and 12% scoring boundaries', () => {
    const q = question('fencing-errors');
    expect(q.options.find((o) => o.id === 'low')?.text).toContain('3%');
    expect(q.options.find((o) => o.id === 'mid')?.text).toContain('3% to 12%');
    expect(q.options.find((o) => o.id === 'high')?.text).toContain('12%');
  });
});

describe('split brain lesson (4.3): challenge', () => {
  it('fencing on passes; disabling failover or waiting past the partition does not', () => {
    expect(passed(run())).toEqual([]);
    expect(passed(run(setParam('db', 'fencing', 'on')))).toEqual(['split-brain/stop-divergence']);
    expect(passed(run(setParam('db', 'fencing', 'on'), setParam('db', 'failoverS', 30)))).toEqual(['split-brain/stop-divergence']);
    expect(passed(run(setParam('db', 'fencing', 'off'), setParam('db', 'failoverS', 30)))).toEqual([]);
    expect(passed(run(setParam('db', 'failover', 'off')))).toEqual([]);
    expect(passed(run(setParam('db', 'failoverS', 60)))).toEqual([]);
    expect(passed(run(setParam('db', 'fencing', 'on'), setParam('db', 'replicas', 2)))).toEqual([]);
  }, SLOW);
});
