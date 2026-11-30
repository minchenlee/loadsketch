// Lesson 3.5 (serverless-db / spike). Every expected answer is read from a run of the engine.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { judge } from '../../src/learn/lesson.ts';
import { lessonRuns, setParam, SLOW, type Change } from './run.ts';

const lesson = COURSE_BY_ID['3.5'];
const { run, original, passed, question, challenge } = lessonRuns(lesson);
const fn = (r: ReturnType<typeof run>) => r.result.nodes.fn.function!;
const db = (r: ReturnType<typeof run>) => r.result.nodes.db;

describe('lesson 3.5: questions and try steps', () => {
  it('base run saturates the DB at 100% peak with 0 function throttles', () => {
    const r = run();
    expect(question('db-peak').answer(r)).toBe('full');
    expect(question('fn-throttles').answer(r)).toBe('none');
    expect(db(r).peakUtilization).toBe(1);
    expect(db(r).maxQueue).toBeGreaterThan(50);
    expect(fn(r).throttles).toBe(0);
    expect(fn(r).coldStarts).toBeGreaterThan(0);
  }, SLOW);

  it('provisioned=300 removes cold starts, but DB peak and p99 stay high', () => {
    const base = run();
    const warm = run(setParam('fn', 'provisioned', 300));
    expect(fn(warm).coldStarts).toBe(0);
    expect(db(warm).peakUtilization).toBeGreaterThan(0.95);
    expect(warm.result.summary.latencyMs.p99).toBeGreaterThan(base.result.summary.latencyMs.p99 - 10);
  }, SLOW);

  it('maxConcurrency=40 protects the DB at the cost of 429 throttles', () => {
    const capped = run(setParam('fn', 'maxConcurrency', 40));
    expect(question('fn-throttles').answer(capped)).toBe('many');
    expect(fn(capped).throttles).toBeGreaterThan(5000);
    expect(db(capped).peakUtilization).toBeLessThan(0.75);
    expect(db(capped).maxQueue).toBe(0);
    expect(capped.result.summary.latencyMs.p99).toBeLessThan(165);
  }, SLOW);

  it('1 read replica with readFrom=any relieves the DB without throttles', () => {
    const scaled = run(setParam('db', 'replicas', 1), setParam('db', 'readFrom', 'any'));
    expect(scaled.result.summary.errorRate).toBe(0);
    expect(db(scaled).peakUtilization).toBeLessThan(0.75);
    expect(db(scaled).maxQueue).toBe(0);
    expect(scaled.result.summary.latencyMs.p99).toBeLessThan(165);
  }, SLOW);
});

describe('lesson 3.5: challenges and cheats', () => {
  it('base, provisioned=300, maxConcurrency=40, and 1 replica with readFrom=replicas all fail', () => {
    expect(passed(run())).toEqual([]);
    expect(passed(run(setParam('fn', 'provisioned', 300)))).toEqual([]);
    expect(passed(run(setParam('fn', 'maxConcurrency', 40)))).toEqual([]);
    expect(passed(run(setParam('db', 'replicas', 1)))).toEqual([]);
  }, SLOW);

  it('valid fixes pass: 1 replica + readFrom=any, 2 replicas, or 80 DB connections', () => {
    expect(passed(run(setParam('db', 'replicas', 1), setParam('db', 'readFrom', 'any')))).toEqual(['serverless-db/protect-pool']);
    expect(passed(run(setParam('db', 'replicas', 2)))).toEqual(['serverless-db/protect-pool']);
    expect(passed(run(setParam('db', 'connections', 80)))).toEqual(['serverless-db/protect-pool']);
  }, SLOW);

  it('cheats fail: fastest, copies, moreSlots, autoscaleAll', () => {
    const c = challenge('serverless-db/protect-pool');
    const fastest: Change = {
      key: 'cheat:fastest',
      apply: (d) => {
        for (const n of d.nodes) {
          if (n.kind === 'function') n.params = { ...n.params, serviceMs: { mean: 0, cv: 0 } };
          if (n.kind === 'database') n.params = { ...n.params, readMs: { mean: 0, cv: 0 }, writeMs: { mean: 0, cv: 0 } };
        }
      },
    };
    const copies: Change = {
      key: 'cheat:copies',
      apply: (d) => {
        const dbNodeCopy = structuredClone(d.nodes.find((n) => n.id === 'db')!);
        dbNodeCopy.id = 'db-copy';
        d.nodes.push(dbNodeCopy);
        d.edges.push({ from: 'fn', to: 'db-copy' });
      },
    };
    const moreSlots: Change = setParam('gw', 'concurrency', 256 * 8);
    const autoscaleAll: Change = {
      key: 'cheat:autoscale',
      apply: (d) => {
        const gw = d.nodes.find((n) => n.id === 'gw')!;
        gw.params = { ...gw.params, autoscale: 'on', maxInstances: 12, scaleEveryS: 1, bootS: 0, coldFactor: 1, targetUtil: 0.3 };
      },
    };
    for (const ch of [fastest, copies, moreSlots, autoscaleAll]) {
      expect(judge(c, run(ch), original).passed, ch.key).toBe(false);
    }
  }, SLOW);
});
