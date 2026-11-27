// Lesson 6.4 (On-call drills): covers all 8 on-call incidents, warm-up run, and guidance rules.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { stepsOf } from '../../src/learn/lesson.ts';
import { INCIDENTS } from '../../src/learn/oncall.ts';
import { measureOf } from '../../src/course/measures.ts';
import { design, runOf } from './run.ts';

const lesson = COURSE_BY_ID['6.4'];

describe('on-call drills lesson (6.4)', () => {
  it('has the expected metadata and empty questions/challenges', () => {
    expect(lesson).toBeDefined();
    expect(lesson.id).toBe('6.4');
    expect(lesson.unit).toBe(6);
    expect(lesson.order).toBe(4);
    expect(lesson.wave).toBe(2);
    expect(lesson.example).toBe('gray-failure');
    expect(lesson.scenario).toBe('gray-failure');
    expect(lesson.questions).toEqual([]);
    expect(lesson.challenges).toEqual([]);
  });

  it('conforms to course guidance rules (learn, learnAt, recap, terms, steps, measures)', () => {
    const steps = stepsOf(lesson);
    expect(steps.length).toBe(5);

    expect(lesson.learn?.length).toBeGreaterThanOrEqual(3);
    expect(lesson.learn!.length).toBeLessThanOrEqual(5);
    expect(lesson.learnAt).toHaveLength(lesson.learn!.length);
    for (const i of lesson.learnAt!) {
      expect(Number.isInteger(i) && i >= 0 && i < steps.length).toBe(true);
    }
    expect([...lesson.learnAt!].sort((a, b) => a - b)).toEqual(lesson.learnAt);

    expect(lesson.recap?.length).toBeGreaterThanOrEqual(2);
    expect(lesson.recap!.length).toBeLessThanOrEqual(4);

    expect(lesson.terms?.length).toBeGreaterThanOrEqual(2);
    expect(lesson.terms!.length).toBeLessThanOrEqual(3);
    for (const term of lesson.terms!) {
      expect(term.term).toBeTruthy();
      expect(term.plain).toBeTruthy();
      expect(term.example).toBeTruthy();
    }

    const first = steps[0];
    expect(first.kind).toBe('read');
    expect(first.kind === 'read' && first.key).toBeTruthy();

    const d = design(lesson.example);
    for (const [k, s] of steps.entries()) {
      expect(s.title, `step ${k} title`).toBeTruthy();
      if ('show' in s && s.show) {
        for (const m of s.show) expect(measureOf(m), `step ${k}: ${m}`).toBeDefined();
      }
      if (s.look?.node) {
        expect(d.nodes.some((n) => n.id === s.look!.node), `step ${k} look.node`).toBe(true);
      }
      if (s.look?.panel) {
        expect(s.look.panel).toBe('bottom');
      }
    }
  });

  it('covers all 8 on-call incidents in INCIDENTS with no duplicates', () => {
    const practiceIds = stepsOf(lesson)
      .filter((s): s is Extract<ReturnType<typeof stepsOf>[number], { kind: 'practice' }> => s.kind === 'practice')
      .flatMap((s) => s.items)
      .filter((item) => item.kind === 'oncall')
      .map((item) => item.id);

    expect(new Set(practiceIds).size).toBe(practiceIds.length);
    expect(practiceIds).toHaveLength(INCIDENTS.length);
    expect(new Set(practiceIds)).toEqual(new Set(INCIDENTS.map((inc) => inc.id)));
  });

  it('runs the gray-failure warm-up cleanly with partial failure and low overall utilization', () => {
    const r = runOf(lesson.example, lesson.scenario);
    expect(r.result.summary.offered).toBeGreaterThan(0);
    expect(r.result.summary.errorRate).toBeGreaterThan(0.05);
    expect(r.result.nodes.api.utilization).toBeLessThan(0.8);
  });

  it('scopes symptom-only paging to these drills in step 0 key and recap', () => {
    const first = stepsOf(lesson)[0];
    expect(first.kind === 'read' && first.key).toMatch(/these drills/i);
    expect(lesson.recap?.[0]).toMatch(/these drills/i);
  });
});
