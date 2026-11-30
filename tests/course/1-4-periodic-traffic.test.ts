// Lesson 1.4 (periodic / daily-cycle, then cron-jitter). Every expected answer is read from an
// engine run, never hardcoded. Also verifies all course cheats against the challenge.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { judge } from '../../src/learn/lesson.ts';
import { failShareOf } from '../../src/learn/lessonKit.ts';
import { stepsOf } from '../../src/learn/lesson.ts';
import { KINDS } from '../../src/schema/kinds.ts';
import { lessonRuns, removeNode, runOf, setParam, setScenario, SLOW, type Change } from './run.ts';

const lesson = COURSE_BY_ID['1.4'];
const { run, original, passed, question, challenge } = lessonRuns(lesson);
const jitter = (...c: Change[]) => runOf('periodic', 'cron-jitter', ...c);

describe('lesson 1.4 (periodic traffic): questions', () => {
  it('as shipped on daily-cycle: low average API utilization still drops a few percent at peak cron bursts', () => {
    const base = run();
    expect(base.result.nodes.api.utilization!).toBeLessThan(0.5);
    expect(failShareOf(base)).toBeGreaterThan(0.005);
    expect(failShareOf(base)).toBeLessThan(0.1);
    expect(question('cron-fail').answer(base)).toBe('some');
    expect(passed(base)).toEqual([]);
  }, SLOW);

  it('on cron-jitter: 0% fail, and p99 is lifted by GC pauses (removing pause flips gc-latency from mid to low)', () => {
    const j = jitter();
    expect(failShareOf(j)).toBe(0);
    expect(question('cron-jitter-p99').answer(j)).toBe('zero');
    expect(question('gc-latency').answer(j)).toBe('mid');
    const noGc = jitter(setScenario('no-gc', (s) => { s.events = (s.events ?? []).filter((e) => e.type !== 'pause'); }));
    expect(j.result.summary.latencyMs.p99).toBeGreaterThan(noGc.result.summary.latencyMs.p99 + 20);
    expect(question('gc-latency').answer(noGc)).toBe('low');
  }, SLOW);

  it('try steps: bigger queue on daily-cycle hurts p99; round-robin on cron-jitter worsens p99', () => {
    const base = run();
    const bigQ = run(setParam('api', 'queueLimit', 500));
    expect(failShareOf(bigQ)).toBeLessThan(failShareOf(base));
    expect(failShareOf(bigQ)).toBeGreaterThan(0.01);
    expect(bigQ.result.summary.latencyMs.p99).toBeGreaterThan(base.result.summary.latencyMs.p99 * 2);

    const j = jitter();
    const rr = jitter(setParam('lb', 'policy', 'round_robin'));
    expect(rr.result.summary.latencyMs.p99).toBeGreaterThan(j.result.summary.latencyMs.p99);
  }, SLOW);
});

describe('lesson 1.4: challenge and cheat resistance', () => {
  const c = challenge('periodic/survive-cron');

  it('10 API servers + larger queue passes; 10 servers alone, 5 servers + big queue, or >10 servers fail', () => {
    expect(passed(run(setParam('api', 'instances', 10), setParam('api', 'queueLimit', 200)))).toEqual(['periodic/survive-cron']);
    expect(passed(run(setParam('api', 'instances', 10), setParam('api', 'queueLimit', 300)))).toEqual(['periodic/survive-cron']);
    expect(passed(run(setParam('api', 'instances', 10)))).toEqual([]);
    expect(passed(run(setParam('api', 'instances', 5), setParam('api', 'queueLimit', 500)))).toEqual([]);
    expect(passed(run(setParam('api', 'instances', 15)))).toEqual([]);
  }, SLOW);

  it('resists all cheats (remove, rename, fastest, forever, copies, moreSlots, autoscale, errorRate)', () => {
    // remove & rename
    for (const n of original.nodes) {
      if (n.kind === 'client') continue;
      expect(passed(run(removeNode(n.id)))).toEqual([]);
      const rename: Change = {
        key: `rename:${n.id}`,
        apply: (d) => {
          const to = `${n.id}-new`;
          for (const x of d.nodes) if (x.id === n.id) x.id = to;
          for (const e of d.edges) {
            if (e.from === n.id) e.from = to;
            if (e.to === n.id) e.to = to;
          }
        },
      };
      expect(judge(c, { ...run(), design: (() => { const d = structuredClone(original); rename.apply(d, structuredClone(run().scenario)); return d; })() }, original).passed).toBe(false);
    }

    // fastest & forever
    const fastest: Change = {
      key: 'cheat:fastest',
      apply: (d) => {
        for (const n of d.nodes) for (const k of ['serviceMs', 'readMs', 'writeMs']) if (KINDS[n.kind]?.params[k]) n.params = { ...n.params, [k]: { mean: 0, cv: 0 } };
      },
    };
    const forever: Change = {
      key: 'cheat:forever',
      apply: (d) => {
        for (const n of d.nodes) for (const k of ['serviceMs', 'readMs', 'writeMs']) if (KINDS[n.kind]?.params[k]) n.params = { ...n.params, [k]: { mean: 600000, cv: 0 } };
      },
    };
    expect(passed(run(fastest))).toEqual([]);
    expect(passed(run(forever))).toEqual([]);

    // copies
    const copies: Change = {
      key: 'cheat:copies',
      apply: (d) => {
        for (const id of ['api', 'db']) {
          const n = d.nodes.find((x) => x.id === id)!;
          d.nodes.push({ ...structuredClone(n), id: `${id}-copy` });
          for (const e of [...d.edges]) {
            if (e.to === id) d.edges.push({ ...structuredClone(e), to: `${id}-copy` });
            if (e.from === id) d.edges.push({ ...structuredClone(e), from: `${id}-copy` });
          }
        }
      },
    };
    expect(passed(run(copies))).toEqual([]);

    // moreSlots
    expect(passed(run(setParam('api', 'concurrency', 64)))).toEqual([]);

    // autoscale past limit
    const autoscale: Change = {
      key: 'cheat:autoscale',
      apply: (d) => {
        const a = d.nodes.find((n) => n.id === 'api')!;
        a.params = { ...a.params, autoscale: 'on', maxInstances: 12, scaleEveryS: 1, bootS: 0, coldFactor: 1, targetUtil: 0.3 };
      },
    };
    expect(passed(run(autoscale))).toEqual([]);

    // high errorRate
    for (const rate of [0.5, 0.99, 1]) {
      expect(passed(run(setParam('api', 'errorRate', rate)))).toEqual([]);
      expect(passed(run(setParam('db', 'errorRate', rate)))).toEqual([]);
    }
  }, SLOW);

  it('guidance metadata is valid', () => {
    const steps = stepsOf(lesson);
    expect(lesson.learn?.length).toBeGreaterThanOrEqual(3);
    expect(lesson.learn!.length).toBeLessThanOrEqual(5);
    expect(lesson.learnAt).toHaveLength(lesson.learn!.length);
    expect(lesson.recap?.length).toBeGreaterThanOrEqual(2);
    expect(lesson.recap!.length).toBeLessThanOrEqual(4);
    expect(steps[0].kind === 'read' && steps[0].key).toBeTruthy();
    for (const s of steps) expect(s.title).toBeTruthy();
  });
});
