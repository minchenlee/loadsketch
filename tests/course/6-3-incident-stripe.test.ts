// Lesson 6.3 (saas-stripe). Every expected answer is read from a run of the engine, never typed in.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { judge, stepsOf } from '../../src/learn/lesson.ts';
import { failShareOf } from '../../src/learn/lessonKit.ts';
import { clientFailShare } from '../../src/learn/lessonKit2.ts';
import { pageTries, patched } from './pageTries.ts';
import { lessonRuns, setEdge, setParam, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['6.3'];
const { run, original, passed, question, challenge } = lessonRuns(lesson);

describe('Stripe 2019 incident replay lesson (6.3)', () => {
  it('as shipped: shard 0 slowdown cascades to healthy shards, and cb never opens', () => {
    const base = run();
    expect(question('shard-0-impact').answer(base)).toBe('many');
    expect(question('breaker-open').answer(base)).toBe('zero');
    expect(failShareOf(base)).toBeGreaterThan(0.2);
    expect(clientFailShare(base, 'merchants')).toBeGreaterThan(0.2);
    expect(base.result.nodes.cb.circuitOpens).toBe(0);
    expect(passed(base)).toEqual([]);
  }, SLOW);

  it('the try steps as the page runs them: 150 ms timeout isolates shard 0; shedding test mode without timeout does not save merchants', () => {
    const [first, second] = pageTries(lesson);
    const r1 = run(patched(first.stacked));
    expect(question('shard-0-impact').answer(r1)).toBe('few');
    expect(clientFailShare(r1, 'merchants')).toBeLessThan(0.1);
    expect(failShareOf(r1)).toBeLessThan(0.1);

    const r2 = run(patched(second.stacked));
    expect(question('shard-0-impact').answer(r2)).toBe('many');
    expect(clientFailShare(r2, 'merchants')).toBeGreaterThan(0.25);
    expect(passed(r2)).toEqual([]);
  }, 2 * SLOW);

  it('a 150 ms timeout on docproxy->docdb passes the challenge', () => {
    const r = run(setEdge('docproxy', 'docdb', 'timeoutMs', 150));
    expect(passed(r)).toEqual(['saas-stripe/contain-shard']);
  }, SLOW);

  it('queued work in ledgerq and hookq finishes; stalling workers fails the challenge', () => {
    const fix = [setEdge('docproxy', 'docdb', 'timeoutMs', 150)];
    const stalled = run(...fix, setParam('ledger', 'serviceMs', { mean: 1e6, cv: 0 }), setParam('hooks', 'serviceMs', { mean: 1e6, cv: 0 }));
    const c = challenge('saas-stripe/contain-shard');
    expect(judge(c, stalled, original).passed).toBe(false);
  }, SLOW);

  it('more api capacity fails the noMoreCapacity rule', () => {
    const r = run(setParam('api', 'instances', 12));
    expect(passed(r)).toEqual([]);
  }, SLOW);

  it('has valid guidance metadata', () => {
    const steps = stepsOf(lesson);
    expect(lesson.wave).toBe(2);
    expect(lesson.learn?.length).toBeGreaterThanOrEqual(3);
    expect(lesson.learn?.length).toBeLessThanOrEqual(5);
    expect(lesson.learnAt?.length).toBe(lesson.learn?.length);
    expect(lesson.recap?.length).toBeGreaterThanOrEqual(2);
    expect(lesson.recap?.length).toBeLessThanOrEqual(4);
    expect(lesson.terms?.length).toBeGreaterThanOrEqual(2);
    expect(steps[0].kind === 'read' && steps[0].key).toBeTruthy();
    for (const s of steps) expect(s.title).toBeTruthy();
  });

  it('separates Failure isolation from Fault domain, explains shared slots before guessing, and scopes the incident accurately', () => {
    const terms = (lesson.terms ?? []).map((x) => x.term);
    expect(terms).toContain('Failure isolation');
    expect(terms).toContain('Fault domain');
    expect(terms).not.toContain('Failure isolation (fault domain)');
    expect(lesson.intro).not.toContain('most of the payments API went down');
    expect(lesson.intro).not.toContain('scaled down');
    const preGuessText = stepsOf(lesson)
      .slice(0, 2)
      .map((s) => ('text' in s && s.text ? s.text : ''))
      .join('\n');
    expect(preGuessText).toMatch(/150/);
    expect(preGuessText.toLowerCase()).toMatch(/slot/);
  });
});
