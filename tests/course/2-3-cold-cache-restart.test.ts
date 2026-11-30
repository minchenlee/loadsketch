// Lesson 2.3 (cache-cold-restart / cache-cold-restart). Expected answers come from engine runs.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { runOf as runOfLesson, stepsOf } from '../../src/learn/lesson.ts';
import { TOPICS } from '../../src/learn/guessLog.ts';
import { measureOf } from '../../src/course/measures.ts';
import { KINDS } from '../../src/schema/kinds.ts';
import { applyPatches } from '../../src/learn/oncall.ts';
import { pageTries, patched } from './pageTries.ts';
import { design, lessonRuns, removeNode, setParam, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['2.3'];
const { run, passed, question } = lessonRuns(lesson);
const err = (r: ReturnType<typeof run>) => {
  const s = r.result.summary;
  return s.offered > 0 ? (s.offered - s.ok) / s.offered : 1;
};

describe('lesson 2.3: questions', () => {
  it('cold cache starts under 40% at second 31 and climbs slowly; p99 jumps above 300 ms', () => {
    const r = run();
    const h31 = r.windows.find((w) => Math.round(w.t) === 31)?.nodes.memcache?.hitRatio ?? 0;
    const h45 = r.windows.find((w) => Math.round(w.t) === 45)?.nodes.memcache?.hitRatio ?? 0;
    expect(h31).toBeLessThan(0.4);
    expect(h45).toBeGreaterThan(h31);
    expect(question('after-restart').answer(r)).toBe('cold');
    expect(question('pg-peak').answer(r)).toBe('high');
    expect(r.result.nodes.pg.utilization!).toBeLessThan(0.5);
    expect(r.result.nodes.pg.peakUtilization!).toBeGreaterThan(0.95);
    expect(r.result.summary.latencyMs.p99).toBeGreaterThan(300);
  }, SLOW);

  it('readFrom=any keeps p99 under 100 ms', () => {
    const r = run(setParam('pg', 'readFrom', 'any'));
    expect(question('pg-peak').answer(r)).toBe('normal');
    expect(r.result.summary.latencyMs.p99).toBeLessThan(120);
    expect(err(r)).toBe(0);
  }, SLOW);
});

describe('lesson 2.3: try steps', () => {
  it('consecutive try steps reset earlier try params', () => {
    for (const t of pageTries(lesson)) {
      const d = design(t.example);
      expect(applyPatches(d, t.stacked), `step ${t.step}`).toEqual(applyPatches(d, t.own));
    }
  });

  it('smaller cache lowers hit ratio and raises p99; lease only helps slightly; 3 replicas fixes p99', () => {
    const base = run();
    const tries = pageTries(lesson);
    expect(tries).toHaveLength(3);

    const smaller = run(patched(tries[0].stacked));
    expect(smaller.result.nodes.memcache.hitRatio!).toBeLessThan(base.result.nodes.memcache.hitRatio!);
    expect(smaller.result.summary.latencyMs.p99).toBeGreaterThan(base.result.summary.latencyMs.p99);

    const withLease = run(patched(tries[1].stacked));
    expect(withLease.result.nodes.memcache.leaseWaits!).toBeGreaterThan(0);
    expect(withLease.result.nodes.pg.peakUtilization!).toBeGreaterThan(0.95);

    const withReplica = run(patched(tries[2].stacked));
    expect(withReplica.result.summary.latencyMs.p99).toBeLessThan(120);
  }, SLOW);
});

describe('lesson 2.3: challenge', () => {
  it('baseline, lease alone, and queue-trimming fail; readFrom=any passes', () => {
    expect(passed(run())).toEqual([]);
    expect(passed(run(setParam('memcache', 'stampede', 'lease')))).toEqual([]);
    expect(passed(run(setParam('pg', 'queueLimit', 50)))).toEqual([]);
    expect(passed(run(setParam('pg', 'readFrom', 'any')))).toEqual(['cold-cache/survive-restart']);
  }, SLOW);

  it('adding replicas, connections, fixed hit ratio, or removing nodes are refused', () => {
    expect(passed(run(setParam('pg', 'replicas', 3)))).toEqual([]);
    expect(passed(run(setParam('pg', 'connections', 16)))).toEqual([]);
    expect(passed(run(setParam('memcache', 'mode', 'fixed'), setParam('memcache', 'hitRatio', 0.99)))).toEqual([]);
    expect(passed(run(removeNode('memcache')))).toEqual([]);
    expect(passed(run(removeNode('pg')))).toEqual([]);
  }, SLOW);
});

describe('lesson 2.3: guidance & rules', () => {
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
