// Lesson 4.6 (bad-config-push / bad-config-push). Every expected answer is read from a run of
// the engine; canary + automatic rollback scenarios are tested dynamically via setScenario().
import { describe, expect, it } from 'vitest';
import { answerable, ctxOf, pagesOf } from '../../src/course/steps.ts';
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

  it('4-wave or 5-wave canary with haltAt=0.05 rolls back at wave 1 end (atS + waveS) and keeps total failures under 5%', () => {
    for (const waves of [4, 5]) {
      const r = run(canary(waves, 0.05));
      expect(question('global-fail').answer(r)).toBe('low');
      expect(failShareOf(r)).toBeLessThan(0.05);
      const ev = r.scenario.events?.find((e) => e.type === 'rollout');
      expect(ev && ev.type === 'rollout').toBe(true);
      const expectedAt = ev && ev.type === 'rollout' ? ev.atS + (ev.waveS ?? 60) : 0;
      const rb = r.result.timeline.find((e) => e.type === 'rollback');
      expect(rb).toBeDefined();
      expect(rb!.t).toBe(expectedAt);
    }
  }, SLOW);

  it('canary-errors and rollback-time predictions match 5-wave vs 1-wave runs and wait until the scenario is edited', () => {
    const base = run();
    const fiveWave = run(canary(5, 0.05));
    expect(question('canary-errors').answer(fiveWave)).toBe('tiny');
    expect(question('canary-errors').answer(base)).toBe('high');
    expect(question('rollback-time').answer(fiveWave)).toBe('wave_end');
    expect(question('rollback-time').answer(base)).toBe('never');

    const pages = pagesOf(lesson);
    const tryIdx = pages.findIndex((p) => p.kind === 'try' && p.look?.tab === 'scenario');
    expect(tryIdx).toBeGreaterThan(0);
    const ctx = ctxOf(lesson, pages, tryIdx);
    const guesses = { 'canary-errors': 'tiny', 'rollback-time': 'wave_end' };
    // Unedited scenario must not reveal or score the canary try-step predictions
    const unedited = answerable(lesson, pages, tryIdx, ctx, guesses, base, base.scenario);
    expect(unedited).not.toContain('canary-errors');
    expect(unedited).not.toContain('rollback-time');
    // Setting 5 waves WITHOUT a rollback threshold must also NOT reveal or lock scores
    const fiveNoHalt = run(canary(5));
    const partial = answerable(lesson, pages, tryIdx, ctx, guesses, fiveNoHalt, base.scenario);
    expect(partial).not.toContain('canary-errors');
    expect(partial).not.toContain('rollback-time');
    // Edited 5-wave canary scenario WITH rollback threshold reveals and scores both
    const edited = answerable(lesson, pages, tryIdx, ctx, guesses, fiveWave, base.scenario);
    expect(edited).toContain('canary-errors');
    expect(edited).toContain('rollback-time');
    // Option labels match contiguous 5% and 35% boundaries
    const midOpt = question('canary-errors').options.find((o) => o.id === 'mid')!;
    expect(midOpt.text).toContain('5% to 35%');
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
