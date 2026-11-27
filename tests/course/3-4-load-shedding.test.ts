// Lesson 3.4 (priority-shedding with spike). Every expected answer is read from a run of the
// engine, never typed in.
import { describe, expect, it } from 'vitest';
import { COURSE_BY_ID } from '../../src/learn/course.ts';
import { clientFailShare } from '../../src/learn/lessonKit2.ts';
import { lessonRuns, setParam, SLOW } from './run.ts';

const lesson = COURSE_BY_ID['3.4'];
const { run, passed, question } = lessonRuns(lesson);
const shed = (v: number) => setParam('api', 'shedAt', v);
const queue = (v: number) => setParam('api', 'queueLimit', v);

describe('load shedding lesson (3.4): questions', () => {
  it('shedAt 0.2 protects checkout and browsing while shedding ~17% of all requests (mostly bots)', () => {
    const base = run();
    expect(question('who-fails').answer(base)).toBe('none');
    expect(question('bots-fail').answer(base)).toBe('some');
    expect(clientFailShare(base, 'shop')).toBe(0);
    expect(clientFailShare(base, 'browse')).toBe(0);
    expect(clientFailShare(base, 'bots')).toBeGreaterThan(0.45);
  }, SLOW);

  it('swapping priorities (bots normal, browse batch) reports overall shed share without claiming bots were shed', () => {
    const swapped = run(setParam('bots', 'priority', 'normal'), setParam('browse', 'priority', 'batch'));
    expect(clientFailShare(swapped, 'bots')).toBe(0);
    expect(question('bots-fail').answer(swapped)).toBe('some');
    const text = question('bots-fail').measured(swapped);
    expect(text).toContain('17.');
    expect(text).toContain('0.0%');
    expect(text).not.toContain('51.');
  }, SLOW);

  it('turning shedAt off (0) hurts all three clients equally, records 0 shed rejections, and nearly doubles p99', () => {
    const base = run();
    const off = run(shed(0));
    expect(question('who-fails').answer(off)).toBe('many');
    expect(question('bots-fail').answer(off)).toBe('few');
    expect(off.result.summary.fail.shed).toBe(0);
    expect(off.result.summary.fail.queue_full).toBeGreaterThan(1000);
    expect(question('bots-fail').measured(off)).toContain('0.0%');
    expect(clientFailShare(off, 'shop')).toBeGreaterThan(0.15);
    expect(clientFailShare(off, 'browse')).toBeGreaterThan(0.15);
    expect(clientFailShare(off, 'bots')).toBeGreaterThan(0.15);
    expect(off.result.summary.latencyMs.p99).toBeGreaterThan(1.8 * base.result.summary.latencyMs.p99);
  }, SLOW);

  it('shedding too late (0.8) raises p99 sharply compared with 0.2', () => {
    const base = run();
    const late = run(shed(0.8));
    expect(question('who-fails').answer(late)).toBe('none');
    expect(late.result.summary.latencyMs.p99).toBeGreaterThan(1.7 * base.result.summary.latencyMs.p99);
  }, SLOW);
});

describe('load shedding lesson (3.4): challenge', () => {
  it('fast checkout: tight queueLimit + early shedAt passes; base, shedAt 0, and late shedding do not', () => {
    expect(passed(run())).toEqual([]);
    expect(passed(run(shed(0)))).toEqual([]);
    expect(passed(run(shed(0.8)))).toEqual([]);
    expect(passed(run(shed(0), queue(50)))).toEqual([]);
    expect(passed(run(shed(0.05), queue(80)))).toEqual(['priority-shedding/fast-checkout']);
    expect(passed(run(shed(0.2), queue(80)))).toEqual(['priority-shedding/fast-checkout']);
  }, SLOW);
});
