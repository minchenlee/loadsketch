// Guide 6.5 (Architect track: import Terraform, find the limit):
// - Guided walkthrough with no prediction questions and no challenges.
// - Doubling API server instances from 3 to 6 on three-tier / steady lowers API utilization
//   and raises the Find limit ceiling under DEFAULT_SLO.
// - Guidance fields (learn, learnAt, recap, terms, step titles, step 0 key) are valid.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { DEFAULT_SLO, findLimitOf } from '../../src/engine/limit.ts';
import { stepsOf } from '../../src/learn/lesson.ts';
import { measureOf } from '../../src/course/measures.ts';
import { design, lessonRuns, scenario, setParam, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['6.5'];
const { run } = lessonRuns(lesson);

describe('guide 6.5: architect track', () => {
  it('has no prediction questions and no challenges', () => {
    expect(lesson.id).toBe('6.5');
    expect(lesson.wave).toBe(2);
    expect(lesson.questions).toEqual([]);
    expect(lesson.challenges).toEqual([]);
  });

  it('has valid guidance fields (learn, learnAt, recap, terms, step titles, step 0 key)', () => {
    const steps = stepsOf(lesson);
    expect(lesson.learn?.length).toBeGreaterThanOrEqual(3);
    expect(lesson.learn!.length).toBeLessThanOrEqual(5);
    expect(lesson.learnAt).toHaveLength(lesson.learn!.length);
    for (const k of lesson.learnAt!) {
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(steps.length);
    }
    expect(lesson.learnAt).toEqual([...lesson.learnAt!].sort((a, b) => a - b));
    expect(lesson.recap?.length).toBeGreaterThanOrEqual(2);
    expect(lesson.recap!.length).toBeLessThanOrEqual(4);
    expect(lesson.terms?.length).toBeGreaterThanOrEqual(2);
    expect(lesson.terms!.length).toBeLessThanOrEqual(3);
    for (const [i, s] of steps.entries()) {
      expect(s.title, `step ${i} title`).toBeTruthy();
      if ('show' in s && s.show) {
        for (const m of s.show) expect(measureOf(m), `step ${i} measure ${m}`).toBeDefined();
      }
    }
    expect(steps[0].kind).toBe('read');
    if (steps[0].kind === 'read') expect(steps[0].key).toBeTruthy();
    const tryStep = steps.find((s) => s.kind === 'try');
    expect(tryStep?.kind === 'try' && tryStep.text).toMatch(/\?/);
  });

  it('doubling API instances from 3 to 6 reduces API utilization on three-tier / steady', () => {
    const base = run();
    const doubled = run(setParam('api', 'instances', 6));
    expect(doubled.result.nodes.api.utilization!).toBeLessThan(base.result.nodes.api.utilization!);
  }, SLOW);

  it('findLimitOf ceiling increases when API instances double from 3 to 6', () => {
    const baseDesign = structuredClone(design('three-tier'));
    const doubledDesign = structuredClone(design('three-tier'));
    setParam('api', 'instances', 6).apply(doubledDesign, scenario('steady'));
    const baseScenario = scenario('steady');

    const baseLimit = findLimitOf(baseDesign, baseScenario, { slo: DEFAULT_SLO, maxRps: 4096 });
    const doubledLimit = findLimitOf(doubledDesign, baseScenario, { slo: DEFAULT_SLO, maxRps: 8192 });

    expect(baseLimit.holdsRps).toBeDefined();
    expect(doubledLimit.holdsRps).toBeDefined();
    expect(doubledLimit.holdsRps!).toBeGreaterThan(baseLimit.holdsRps!);
  }, SLOW);
});
