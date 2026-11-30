// Lesson 5.5 (timeline-fanout with the timeline-fanout scenario).
// Every expected answer is read from a run of the engine, never typed in.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { applyPatches } from '../../src/learn/oncall.ts';
import { pageTries, patched } from './pageTries.ts';
import { design, lessonRuns, setEdge, setParam, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['5.5'];
const { run, passed, question } = lessonRuns(lesson);
const workers = (i: number, c = 4) => [setParam('fanworker', 'instances', i), setParam('fanworker', 'concurrency', c)];

describe('fan-out on write lesson (5.5): questions', () => {
  it('as shipped: reads stay fast, thousands wait in the fan-out queue, and it drains in 5–20 s', () => {
    const base = run();
    expect(question('reads-stay-fast').answer(base)).toBe('same');
    expect(question('fanout-backlog').answer(base)).toBe('thousands');
    expect(question('fanout-drain').answer(base)).toBe('medium');
    expect(base.result.summary.latencyMs.p99).toBeLessThan(100);
    expect(base.result.nodes.fanout.queueDepthMax).toBeGreaterThan(3000);
    expect(base.result.summary.asyncLatencyMs.p99).toBeGreaterThan(5000);
  }, SLOW);

  it('adding worker capacity (try 1: 6 instances = 24 slots) drops backlog and async p99 sharply', () => {
    const base = run();
    const tries = pageTries(lesson);
    const try1 = run(patched(tries[0].stacked));
    expect(try1.result.nodes.fanout.queueDepthMax).toBeLessThan(1000);
    expect(try1.result.summary.asyncLatencyMs.p99).toBeLessThan(2000);
    expect(base.result.summary.asyncLatencyMs.p99).toBeGreaterThan(5 * try1.result.summary.asyncLatencyMs.p99);
  }, SLOW);

  it('fanning out to 8 shards (try 2) multiplies Timeline storage arrivals ~8× on writes and worsens async p99', () => {
    const base = run();
    const tries = pageTries(lesson);
    // Consecutive try steps reset earlier try params so stacked matches own.
    expect(applyPatches(design(lesson.example), tries[1].stacked)).toEqual(applyPatches(design(lesson.example), tries[1].own));
    const try2 = run(patched(tries[1].stacked));
    expect(try2.result.nodes.timelines.arrivals).toBeGreaterThan(5 * base.result.nodes.timelines.arrivals);
    expect(try2.result.nodes.timelines.utilization!).toBeGreaterThan(4 * base.result.nodes.timelines.utilization!);
    expect(try2.result.summary.asyncLatencyMs.p99).toBeGreaterThan(base.result.summary.asyncLatencyMs.p99);
  }, SLOW);
});

describe('fan-out on write lesson (5.5): challenge', () => {
  it('24 or 28 slots pass; 16 or 20 do not; 32 exceed the 28-slot limit', () => {
    expect(passed(run())).toEqual([]);
    expect(passed(run(...workers(5, 4)))).toEqual([]);
    expect(passed(run(...workers(6, 4)))).toEqual(['timeline-fanout/keep-up']);
    expect(passed(run(...workers(7, 4)))).toEqual(['timeline-fanout/keep-up']);
    expect(passed(run(...workers(8, 4)))).toEqual([]);
  }, SLOW);

  it('lowering tlcache hitRatio breaks the rule; adding a fanworker-copy counts toward slotsAtMost', () => {
    expect(passed(run(...workers(6, 4), setParam('tlcache', 'hitRatio', 0.99)))).toEqual([]);
    const copyCheat = {
      key: 'cheat:fanworker-copy',
      apply: (d: ReturnType<typeof design>) => {
        const fw = d.nodes.find((n) => n.id === 'fanworker')!;
        d.nodes.push({ ...structuredClone(fw), id: 'fanworker-copy' });
        for (const e of [...d.edges]) {
          if (e.to === 'fanworker') d.edges.push({ ...structuredClone(e), to: 'fanworker-copy' });
          if (e.from === 'fanworker') d.edges.push({ ...structuredClone(e), from: 'fanworker-copy' });
        }
      },
    };
    expect(passed(run(copyCheat))).toEqual([]);
  }, SLOW);

  it('expired messages, unfinished poison retries, or fanout=8 with 24 slots fail', () => {
    expect(passed(run(...workers(6, 4), setParam('fanout', 'messageTtlS', 0.001)))).toEqual([]);
    expect(passed(run(...workers(6, 4), setEdge('fanworker', 'timelines', 'fanout', 8)))).toEqual([]);
    // Codex R1 P2-1 regression: poison messages left retrying at run end (asyncFail=0 but unfinished > 0.05%) must fail
    expect(
      passed(
        run(
          ...workers(7, 4),
          setParam('fanworker', 'poisonRate', 0.001),
          setParam('fanout', 'delivery', 'at_least_once'),
          setParam('fanout', 'maxReceives', 0),
          setParam('fanout', 'messageTtlS', 600),
        ),
      ),
    ).toEqual([]);
  }, SLOW);
});
