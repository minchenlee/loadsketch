// Lesson 4.5 (provisioning, and blind-autoscaler). Expected answers come from engine runs.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { blindChecks, bootFails } from '../../src/learn/course/4-5-control-plane-deps.ts';
import { judge } from '../../src/learn/lesson.ts';
import { failShareOf } from '../../src/learn/lessonKit.ts';
import { design, lessonRuns, removeNode, runOf, setEdge, setParam, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['4.5'];
const { run, passed, question, challenge } = lessonRuns(lesson);
const blindRun = (...c: Parameters<typeof setEdge> extends never ? never : ReturnType<typeof setEdge>[]) =>
  runOf('blind-autoscaler', 'blind-autoscaler', ...c);

describe('lesson 4.5: questions', () => {
  it('broken provisioning service causes repeated boot failures; retries help only partially', () => {
    const base = run();
    expect(question('boot-fails').answer(base)).toBe('many');
    expect(bootFails(base)).toBeGreaterThanOrEqual(4);
    expect(failShareOf(base)).toBeGreaterThan(0.5);

    const retried = run(setEdge('api', 'prov', 'retries', 5));
    expect(bootFails(retried)).toBeLessThan(bootFails(base));
    expect(failShareOf(retried)).toBeGreaterThan(0.25);

    const baked = run(removeNode('prov'));
    expect(question('boot-fails').answer(baked)).toBe('none');
    expect(bootFails(baked)).toBe(0);
    expect(failShareOf(baked)).toBeLessThan(0.25);
  }, SLOW);

  it('slow metrics service blinds the autoscaler; raising control timeout restores scaling', () => {
    const base = blindRun();
    expect(question('blind-checks').answer(base)).toBe('many');
    expect(blindChecks(base)).toBeGreaterThan(5);
    expect(failShareOf(base)).toBeGreaterThan(0.4);

    const raised = blindRun(setEdge('api', 'metrics', 'timeoutMs', 5000));
    expect(question('blind-checks').answer(raised)).toBe('all');
    expect(blindChecks(raised)).toBe(0);
    expect(failShareOf(raised)).toBeLessThan(0.25);
  }, SLOW);

  it('blind-autoscaler still scales when an occasional check returns in time, and lesson prose avoids claiming zero scaling or per-check boot calls', () => {
    const base = blindRun();
    expect(blindChecks(base)).toBeGreaterThan(5);
    expect(base.result.nodes.api.autoscale?.max ?? 0).toBeGreaterThan(4);
    const bootOpt = question('boot-fails').options.find((o) => o.id === 'many')!;
    expect(bootOpt.text).not.toContain('every check');
    expect(question('blind-checks').explain).not.toContain('does nothing');
  }, SLOW);
});

describe('lesson 4.5: challenge', () => {
  it('base design and extra capacity fail; raising control timeout to 5000 ms passes', () => {
    const orig = design('blind-autoscaler');
    const c = challenge('blind-autoscaler/see-metrics');
    expect(judge(c, blindRun(), orig).passed).toBe(false);
    expect(judge(c, runOf('blind-autoscaler', 'blind-autoscaler', setParam('api', 'instances', 16)), orig).passed).toBe(false);
    expect(judge(c, blindRun(setEdge('api', 'metrics', 'timeoutMs', 5000)), orig).passed).toBe(true);
    expect(passed(run())).toEqual([]);
  }, SLOW);
});
