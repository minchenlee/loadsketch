// The page's limit search runs steps side by side (src/app/limitSearch.ts): it must tell the panel the
// same steps, in the same order, and the same result as the search that runs one step at a time.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startLimitSearch } from '../src/app/limitSearch.ts';
import { searchCanvas, type LimitReply } from '../src/app/findLimit.ts';
import { ratesAhead, replaySearch, searchLimit, type LimitStep, type Verdict } from '../src/engine/limit.ts';
import type { LimitRequest, LimitStepReply } from '../src/worker/limit.worker.ts';
import { SCENARIO_SCHEMA, type Scenario } from '../src/schema/design.ts';
import { design } from './helpers.ts';

const d = design([['users', 'client'], ['api', 'service']], [['users', 'api']]);
const sc: Scenario = { schema: SCENARIO_SCHEMA, name: 's', traffic: { rps: 100 } };

/** Workers that answer in any order, with `verdict` for a rate; `asked`: the rates they were given. */
function fakeWorkers(verdict: (rps: number) => Verdict, random: () => number) {
  const alive = new Set<Fake>();
  const asked: number[] = [];
  const dropped: number[] = [];
  let most = 0;
  class Fake {
    onmessage: ((ev: { data: LimitStepReply }) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    rps: number | null = null;
    constructor() {
      alive.add(this);
      most = Math.max(most, alive.size);
    }
    postMessage(m: LimitRequest) {
      expect(this.rps).toBeNull();
      asked.push(m.rps);
      this.rps = m.rps;
    }
    answer() {
      const rps = this.rps!;
      this.rps = null;
      const v = verdict(rps);
      this.onmessage?.({ data: { step: { rps, verdict: v, failed: v === 'fail' ? ['simulate.p99'] : [], bottleneck: 'api' }, k: 1, util: { api: 0.5 }, worked: true } });
    }
    terminate() {
      if (this.rps !== null) dropped.push(this.rps);
      alive.delete(this);
    }
  }
  vi.stubGlobal('Worker', Fake);
  /** One worker that is busy answers; false when none is. */
  const tick = () => {
    const busy = [...alive].filter((w) => w.rps !== null);
    if (!busy.length) return false;
    busy[Math.floor(random() * busy.length)].answer();
    return true;
  };
  return { tick, alive, asked, dropped, most: () => most };
}
const lcg = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
afterEach(() => vi.unstubAllGlobals());

const cases: [string, (rps: number) => Verdict][] = [
  ['a limit at 1333', (r) => (r <= 1333 ? 'pass' : 'fail')],
  ['too few samples at first', (r) => (r < 3 ? 'pass' : r <= 700 ? 'pass' : 'fail')],
  ['nothing holds', () => 'fail'],
  ['nothing fails', () => 'pass'],
  ['not monotonic', (r) => (r === 256 ? 'fail' : r <= 900 ? 'pass' : 'fail')],
  ['holds again inside the bracket', (r) => (r > 100 && r % 3 === 0 ? 'fail' : r <= 128 ? 'pass' : 'fail')],
];

describe('limit search side by side', () => {
  for (const [name, verdict] of cases) {
    it(`${name}: the same steps in the same order, and the same result, whatever ends first`, () => {
      vi.stubGlobal('navigator', { hardwareConcurrency: 5 });
      const order: number[] = [];
      const one = searchLimit((rps) => {
        order.push(rps);
        return { rps, verdict: verdict(rps), failed: verdict(rps) === 'fail' ? ['simulate.p99'] : [], bottleneck: 'api' };
      });
      for (let seed = 1; seed <= 30; seed++) {
        const w = fakeWorkers(verdict, lcg(seed));
        const got: LimitReply[] = [];
        startLimitSearch(d, sc, (r) => got.push(r));
        while (w.tick());
        expect(got.flatMap((r) => (r.type === 'step' ? [r.step.rps] : []))).toEqual(order);
        expect(got.at(-1)).toEqual({ type: 'done', result: one, noWork: false });
        expect(w.most()).toBe(4);
        expect(w.alive.size).toBe(0);
        // no step ran twice, and none the search needed was thrown away
        expect(new Set(w.asked).size).toBe(w.asked.length);
        expect(w.dropped.filter((r) => order.includes(r))).toEqual([]);
      }
    });
  }

  it('stopped: every worker ends and nothing more is said', () => {
    const w = fakeWorkers(() => 'pass', lcg(1));
    const got: LimitReply[] = [];
    const stop = startLimitSearch(d, sc, (r) => got.push(r));
    w.tick();
    const n = got.length;
    stop();
    expect(w.alive.size).toBe(0);
    expect(w.tick()).toBe(false);
    expect(got.length).toBe(n);
  });

  it('a worker that fails ends the search with one error', () => {
    const w = fakeWorkers(() => 'pass', lcg(1));
    const got: LimitReply[] = [];
    startLimitSearch(d, sc, (r) => got.push(r));
    [...w.alive][0].onerror!({ preventDefault() {}, message: 'no' });
    expect(got).toEqual([{ type: 'error', error: 'no' }]);
    expect(w.alive.size).toBe(0);
  });
});

describe('the real worker', () => {
  it('gives the steps of the search on one thread', { timeout: 60_000 }, async () => {
    const small = design([['users', 'client'], ['api', 'service', { instances: 1, concurrency: 2, serviceMs: { mean: 50, cv: 0 } }]], [['users', 'api']]);
    const post = vi.fn<(r: LimitStepReply) => void>();
    const self = { onmessage: null as ((ev: { data: LimitRequest }) => void) | null, postMessage: post };
    vi.stubGlobal('self', self);
    await import('../src/worker/limit.worker.ts');
    const steps: { step: LimitStep; k: number; util: Record<string, number> }[] = [];
    const whole = searchCanvas(small, sc, (step, k, util) => steps.push({ step, k, util }));
    for (const x of steps) self.onmessage!({ data: { lang: 'en', design: small, scenario: sc, rps: x.step.rps } });
    expect(post.mock.calls.map(([r]) => r)).toEqual(steps.map((x) => ({ ...x, worked: true })));
    const known = new Map(steps.map((x) => [x.step.rps, x.step]));
    expect(replaySearch(known).result).toEqual((whole as { result: unknown }).result);
    expect(ratesAhead(known)).toEqual([]);
  });
});
