// Lesson 4.6 (bad-config-push / bad-config-push). Every expected answer is read from a run of
// the engine; canary + automatic rollback scenarios are tested dynamically via setScenario().
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { failShareOf } from '../../src/learn/lessonKit.ts';
import { lessonRuns, setEdge, setScenario, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['4.6'];
const { run, question } = lessonRuns(lesson);

const canary = (waves: number, haltAt?: number) =>
  setScenario(`waves=${waves},halt=${haltAt ?? 'none'}`, (s) => {
    const ev = s.events?.[0];
    if (!ev || ev.type !== 'rollout') throw new Error('expected rollout event');
    ev.waves = waves;
    ev.waveS = 10;
    if (haltAt !== undefined) ev.haltAt = haltAt;
    else delete ev.haltAt;
  });

describe('bad deploys lesson (4.6): global push vs canary', () => {
  it('global push hits both gw and api at t=20s, failing ~69.7% of all requests', () => {
    const r = run();
    const q = question('global-fail');
    expect(q.answer(r)).toBe('most');
    expect(failShareOf(r)).toBeGreaterThan(0.65);
    expect(failShareOf(r)).toBeLessThan(0.75);
    expect(r.result.timeline.some((e) => e.type === 'rollout')).toBe(true);
    expect(r.result.timeline.some((e) => e.type === 'rollback')).toBe(false);
  }, SLOW);

  it('4-wave or 5-wave canary with haltAt=0.05 rolls back at wave 1 and keeps total failures under 5%', () => {
    for (const waves of [4, 5]) {
      const r = run(canary(waves, 0.05));
      expect(question('global-fail').answer(r)).toBe('low');
      expect(failShareOf(r)).toBeLessThan(0.05);
      const rb = r.result.timeline.find((e) => e.type === 'rollback');
      expect(rb).toBeDefined();
      expect(rb!.t).toBe(30);
    }
  }, SLOW);

  it('staging 4 waves without automatic rollback still pushes to every instance and fails over 50%', () => {
    const r = run(canary(4));
    expect(failShareOf(r)).toBeGreaterThan(0.5);
    expect(r.result.timeline.some((e) => e.type === 'rollback')).toBe(false);
    expect(r.result.timeline.some((e) => e.type === 'rollout_done')).toBe(true);
  }, SLOW);

  it('adding retries on lb->api does not fix a global bad deploy and increases p99 latency', () => {
    const base = run();
    const retried = run(setEdge('lb', 'api', 'retries', 2));
    expect(failShareOf(retried)).toBeGreaterThan(0.5);
    expect(retried.result.summary.latencyMs.p99).toBeGreaterThan(base.result.summary.latencyMs.p99);
  }, SLOW);
});
