// Lesson 4.4 (region-cutover / region-cutover). Expected answers come from engine runs.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { runOf as runOfLesson, stepsOf } from '../../src/learn/lesson.ts';
import { TOPICS } from '../../src/learn/guessLog.ts';
import { measureOf, readings } from '../../src/course/measures.ts';
import { KINDS } from '../../src/schema/kinds.ts';
import { applyPatches } from '../../src/learn/oncall.ts';
import { pageTries, patched } from './pageTries.ts';
import { design, lessonRuns, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['4.4'];
const { run, question } = lessonRuns(lesson);

describe('lesson 4.4: questions', () => {
  it('west cache stays warm over 70% and p99 sits between 60 and 150 ms', () => {
    const r = run();
    expect(r.result.nodes.cache_w.hitRatio!).toBeGreaterThan(0.7);
    expect(r.result.summary.latencyMs.p99).toBeGreaterThanOrEqual(60);
    expect(r.result.summary.latencyMs.p99).toBeLessThanOrEqual(150);
    expect(r.result.summary.errorRate).toBe(0);
    expect(question('west-hit').answer(r)).toBe('warm');
    expect(question('cutover-p99').answer(r)).toBe('medium');
  }, SLOW);

  it('removing cache replication lowers cache_w hit ratio and raises db arrivals while db peak utilization stays low', () => {
    const base = run();
    const noRep = run({
      key: 'remove-cache-rep',
      apply: (d) => {
        d.edges = d.edges.filter((e) => !((e.from === 'cache_e' && e.to === 'cache_w') || (e.from === 'cache_w' && e.to === 'cache_e')));
      },
    });
    expect(noRep.result.nodes.cache_w.hitRatio!).toBeLessThan(base.result.nodes.cache_w.hitRatio!);
    expect(noRep.result.nodes.db.arrivals).toBeGreaterThan(base.result.nodes.db.arrivals);
    expect(noRep.result.nodes.db.peakUtilization!).toBeLessThan(0.1);
    expect(lesson.intro).toMatch(/5,000|5000/);
  }, SLOW);

  it('cold-db predicts database stays calm without cache replication and DNS failover prose avoids detectS + TTL equality', () => {
    const noRep = run({
      key: 'remove-cache-rep',
      apply: (d) => {
        d.edges = d.edges.filter((e) => !((e.from === 'cache_e' && e.to === 'cache_w') || (e.from === 'cache_w' && e.to === 'cache_e')));
      },
    });
    expect(question('cold-db').answer(noRep)).toBe('calm');
    const allText = [...(lesson.recap ?? []), ...stepsOf(lesson).map((s) => ('text' in s && s.text ? s.text : ''))].join('\n');
    expect(allText).not.toMatch(/equals health-check detection time plus|takes detection time plus/i);
    expect(allText).toMatch(/gradually/i);
    expect(allText).toMatch(/weight/i);
  }, SLOW);
});

describe('lesson 4.4: try steps', () => {
  it('consecutive try steps reset earlier try params', () => {
    for (const t of pageTries(lesson)) {
      const d = design(t.example);
      expect(applyPatches(d, t.stacked), `step ${t.step}`).toEqual(applyPatches(d, t.own));
    }
  });

  it('shrinking cache_w lowers hit ratio and raises p99; lowering DNS cache hit raises p50 and p99', () => {
    const base = run();
    const tries = pageTries(lesson);
    expect(tries).toHaveLength(3);

    const smallCache = run(patched(tries[0].stacked));
    expect(smallCache.result.nodes.cache_w.hitRatio!).toBeLessThan(0.4);
    expect(smallCache.result.nodes.db.arrivals).toBeGreaterThan(base.result.nodes.db.arrivals);
    expect(smallCache.result.summary.latencyMs.p99).toBeGreaterThan(base.result.summary.latencyMs.p99);

    const moreDnsMisses = run(patched(tries[2].stacked));
    expect(moreDnsMisses.result.summary.latencyMs.p50).toBeGreaterThan(base.result.summary.latencyMs.p50);
    expect(moreDnsMisses.result.summary.latencyMs.p99).toBeGreaterThan(base.result.summary.latencyMs.p99);
  }, SLOW);

  it('run and shrink-cache steps measure cache_w hit ratio (not DNS) and DNS try step uses percentages', () => {
    const steps = stepsOf(lesson);
    const runStep = steps.find((s) => s.kind === 'run')!;
    const trySteps = steps.filter((s) => s.kind === 'try');
    expect(runStep.kind === 'run' && runStep.show).toContain('hitRatio:cache_w');
    expect(trySteps[0].show).toContain('hitRatio:cache_w');

    const base = run();
    const smallCache = run(patched(pageTries(lesson)[0].stacked));
    const rows = readings(trySteps[0].show, smallCache, base);
    const hitRow = rows.find((r) => r.key === 'hitRatio:cache_w');
    expect(hitRow).toBeDefined();
    expect(hitRow!.before).toBe('82%');
    expect(hitRow!.now).toBe('38%');
    expect(hitRow!.change).toBe('worse');

    const dnsTry = trySteps[trySteps.length - 1];
    expect(dnsTry.text).toContain('95%');
    expect(dnsTry.text).toContain('50%');
    expect(dnsTry.text).not.toContain('0.95');
  }, SLOW);
});

describe('lesson 4.4: guidance & rules', () => {
  const root = join(import.meta.dirname, '..', '..');
  const nodesOf = (example: string) =>
    new Set((JSON.parse(readFileSync(join(root, 'examples', 'designs', `${example}.json`), 'utf8')).nodes as { id: string }[]).map((n) => n.id));

  it('meets wave 2 guidance structure, measures, look targets, and terminology rules', () => {
    const steps = stepsOf(lesson);
    expect(lesson.learn?.length).toBeGreaterThanOrEqual(3);
    expect(lesson.learn!.length).toBeLessThanOrEqual(5);
    expect(lesson.learnAt?.length).toBe(lesson.learn!.length);
    for (const k of lesson.learnAt!) expect(k >= 0 && k < steps.length).toBe(true);
    expect([...lesson.learnAt!]).toEqual([...lesson.learnAt!].sort((a, b) => a - b));
    expect(lesson.recap?.length).toBeGreaterThanOrEqual(2);
    expect(lesson.recap!.length).toBeLessThanOrEqual(4);

    for (const [k, s] of steps.entries()) {
      expect(s.title, `step ${k}`).toBeTruthy();
      if ('show' in s && s.show) for (const m of s.show) expect(measureOf(m), `step ${k}: ${m}`).toBeDefined();
      if (s.look?.node) {
        const ex = s.kind === 'run' || s.kind === 'try' ? runOfLesson(lesson, s).example : lesson.example;
        expect(existsSync(join(root, 'examples', 'designs', `${ex}.json`))).toBe(true);
        expect(nodesOf(ex).has(s.look.node), `step ${k}: ${s.look.node}`).toBe(true);
      }
      if (s.kind === 'try') expect(s.text, `step ${k}`).toMatch(/\?/);
    }
    expect(steps[0].kind === 'read' && steps[0].key).toBeTruthy();

    const uiStrings = new Set<string>();
    const walk = (x: unknown) => {
      if (typeof x === 'string') uiStrings.add(x);
      else if (x && typeof x === 'object') for (const v of Object.values(x)) walk(v);
    };
    walk(KINDS);
    for (const q of lesson.questions) {
      expect(q.topic && Object.hasOwn(TOPICS, q.topic), q.id).toBe(true);
      const ids = new Set<string>();
      for (const o of q.options) {
        expect(ids.has(o.id)).toBe(false);
        ids.add(o.id);
        expect(uiStrings.has(o.text), `${q.id}: ${o.text}`).toBe(false);
      }
    }

    const lessonStrings = new Set<string>();
    const walkLesson = (x: unknown) => {
      if (typeof x === 'string') lessonStrings.add(x);
      else if (x && typeof x === 'object') for (const v of Object.values(x)) walkLesson(v);
    };
    walkLesson(lesson);
    for (const s of lessonStrings) expect(s).not.toMatch(/utilis|modell/);
  });
});
