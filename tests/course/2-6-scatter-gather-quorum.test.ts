// Lesson 2.6 (scatter-gather / slow-shard, and quorum / slow-replica). Expected answers come from engine runs.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { copiesPerCall } from '../../src/learn/course/2-6-scatter-gather-quorum.ts';
import { lessonRuns, runOf, setEdge, setParam, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['2.6'];
const { run, passed, question } = lessonRuns(lesson);
const quorumRun = (...c: Parameters<typeof setEdge> extends never ? never : ReturnType<typeof setEdge>[]) =>
  runOf('quorum', 'slow-replica', ...c);

describe('lesson 2.6: questions', () => {
  it('one slow shard pushes p99 above 250 ms; quorum 15 cuts it under 120 ms', () => {
    const base = run();
    expect(question('tail-amp').answer(base)).toBe('high');
    const q15 = run(setEdge('api', 'index', 'quorum', 15));
    expect(question('tail-amp').answer(q15)).toBe('low');
    expect(q15.result.summary.latencyMs.p99).toBeLessThan(base.result.summary.latencyMs.p99 / 2);
  }, SLOW);

  it('quorum 2 of 3 hides the slow copy, while all 3 copies still execute the work', () => {
    const base = quorumRun();
    expect(question('quorum-work').answer(base)).toBe('three');
    expect(copiesPerCall(base, 'api->store')).toBeCloseTo(3, 1);

    const waitAll = quorumRun(setEdge('api', 'store', 'quorum', 0));
    expect(waitAll.result.summary.latencyMs.p99).toBeGreaterThan(base.result.summary.latencyMs.p99 * 3);
    // The unwaited-for slow copy (instance 2) still executes every request in both runs.
    expect(base.result.nodes.store.instances![2].started).toBe(waitAll.result.nodes.store.instances![2].started);
    expect(base.result.nodes.store.instances![2].utilization).toBeCloseTo(waitAll.result.nodes.store.instances![2].utilization, 4);

    // Turning fan-out off sends only 1 copy per call.
    const single = quorumRun(setEdge('api', 'store', 'fanout', 0), setEdge('api', 'store', 'quorum', 0));
    expect(question('quorum-work').answer(single)).toBe('one');
  }, SLOW);
});

describe('lesson 2.6: challenge', () => {
  it('base design, extra connections, fewer shards, and lower fan-out fail; quorum 15 passes', () => {
    expect(passed(run())).toEqual([]);
    expect(passed(run(setParam('index', 'connections', 256)))).toEqual([]);
    expect(passed(run(setParam('index', 'shards', 1)))).toEqual([]);
    expect(passed(run(setEdge('api', 'index', 'fanout', 8)))).toEqual([]);
    expect(passed(run(setEdge('api', 'index', 'fanout', 0)))).toEqual([]);
    expect(passed(run(setEdge('api', 'index', 'timeoutMs', 120)))).toEqual([]);
    expect(passed(run(setEdge('api', 'index', 'quorum', 15)))).toEqual(['scatter-gather/quorum']);
  }, SLOW);
});
