// "Find a fix" (src/learn/fix.ts) without long runs: what is tried, how a result is judged and ranked,
// and the steps of the search, with the runs replaced by a table. tests/find-fix-runs.test.ts checks
// the answers on real examples.
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/engine/index.ts';
import { CONFIRM_SEEDS, LEVERS, applyFix, candidates, compareRuns, goalOf, mergePatches, outcomeOf, rank, searchFixes, type Outcome, type Tried } from '../src/learn/fix.ts';
import type { RunData } from '../src/learn/metrics.ts';
import { parseDesign, type Design, type Scenario } from '../src/schema/design.ts';
import { design, scenario, type NodeSpec } from './helpers.ts';

const out = (o: Partial<Outcome> = {}): Outcome => {
  const x = { failed: 0, lost: 0, backlog: 0, stale: 0, degraded: 0, p99: 100, healthyFromS: 0, costPerMonth: 100, hot: {}, ...o };
  return { ...x, wrong: o.wrong ?? x.failed + x.lost + x.backlog + x.stale };
};
const go = (d: Design, s: Scenario): RunData => {
  const sim = new Simulation(d, s);
  const result = sim.runToEnd();
  return { design: d, scenario: s, result, windows: sim.drainWindows() };
};

/** Overloaded: 2 × 4 slots of 20 ms hold 400 rps, and 600 come. */
const busy = design(
  [['users', 'client'], ['lb', 'load_balancer'], ['api', 'service', { instances: 2, concurrency: 4, serviceMs: { mean: 20, cv: 0 } }], ['db', 'database', { errorRate: 0.02 }]],
  [['users', 'lb'], ['lb', 'api', { timeoutMs: 300, retries: 2 }], ['api', 'db', { timeoutMs: 300, retries: 2 }]],
);
const load = scenario({ durationS: 10, warmupS: 1, seed: 7, traffic: { rps: 600 } });
const run = go(busy, load);

describe('what is tried', () => {
  const { list, left } = candidates(busy, load, run.result);
  it('every change gives a design that runs, and changes something', () => {
    expect(left).toBe(0);
    expect(new Set(list.map((c) => c.id)).size).toBe(list.length);
    for (const c of list) {
      const d = applyFix(busy, c.patch);
      expect(parseDesign(d).ok, c.id).toBe(true);
      expect(d, c.id).not.toEqual(busy);
    }
  });
  it('never what the world decides: processing times, error rates, latency, traffic', () => {
    const keys = new Set(list.flatMap((c) => [...Object.values(c.patch.nodes ?? {}), ...Object.values(c.patch.edges ?? {})].flatMap((s) => Object.keys(s))));
    for (const k of ['serviceMs', 'readMs', 'writeMs', 'errorRate', 'poisonRate', 'hitRatio', 'latencyMs', 'weight', 'interRegionMs']) expect(keys.has(k), k).toBe(false);
  });
  it('the part in trouble comes before the idle one', () => {
    const at = (id: string) => list.findIndex((c) => c.id === id);
    expect(at('instances@api')).toBeGreaterThanOrEqual(0);
    expect(at('instances@api')).toBeLessThan(at('replicas@db'));
  });
  it('retries are changed on every call at once too, because they multiply along the path', () => {
    const all = list.find((c) => c.id === 'retryBudget@*')!;
    expect(Object.keys(all.patch.edges!)).toEqual(['lb->api', 'api->db']);
  });
  it('no fallback for a database: a write that did not happen is not an answer', () => {
    expect(list.some((c) => c.lever === 'fallback')).toBe(false);
  });
  it('a load balancer over several services of one instance each: its remedies are tried', () => {
    const pair = (n: number) => {
      const ids = Array.from({ length: n }, (_, i) => `api${i + 1}`);
      const d = design(
        [['users', 'client'], ['lb', 'load_balancer'], ...ids.map((id) => [id, 'service', { instances: 1, concurrency: 4, serviceMs: { mean: 20, cv: 0 } }] as NodeSpec)],
        [['users', 'lb'], ...ids.map((id) => ['lb', id] as [string, string])],
      );
      return candidates(d, load, go(d, load).result).list.map((c) => c.id);
    };
    expect(pair(2)).toEqual(expect.arrayContaining(['leastBusy@lb', 'outlier@lb', 'deepCheck@lb']));
    // one instance in all: there is nothing to choose between
    expect(pair(1).filter((id) => id.endsWith('@lb'))).toEqual([]);
  });
  it('a big design: the limit holds, and what was left out is counted', () => {
    const r = candidates(busy, load, run.result, 5);
    expect(r.list).toHaveLength(5);
    expect(r.left).toBe(list.length - 5);
  });
  it('a node id such as "constructor" is a node, and the design is not changed in place', () => {
    const d = design([['users', 'client'], ['constructor', 'service']], [['users', 'constructor']]);
    const before = structuredClone(d);
    expect(applyFix(d, { nodes: {} })).toEqual(d);
    expect(applyFix(d, { nodes: { constructor: { instances: 9 } } }).nodes[1].params).toEqual({ instances: 9 });
    expect(d).toEqual(before);
  });
  it('two patches on one node keep both settings', () => {
    expect(mergePatches({ nodes: { a: { instances: 2 } } }, { nodes: { a: { queueLimit: 5 } }, edges: { e: { retries: 0 } } })).toEqual({ nodes: { a: { instances: 2, queueLimit: 5 } }, edges: { e: { retries: 0 } } });
  });
});

describe('how a change is judged', () => {
  const base = out({ failed: 0.4 });
  it('fixed: under 1% goes wrong. Helps: at least a quarter less', () => {
    expect(compareRuns(base, out({ failed: 0.005 }))).toBe('fixed');
    expect(compareRuns(base, out({ failed: 0.29 }))).toBe('helps');
    expect(compareRuns(base, out({ failed: 0.35 }))).toBe('same');
    expect(compareRuns(base, out({ failed: 0.5 }))).toBe('worse');
  });
  it('just under the limit from just over it is noise, not a fix', () => {
    expect(compareRuns(out({ failed: 0.011 }), out({ failed: 0.009 }))).toBe('same');
  });
  it('errors gone, but every answer takes 5 s: not a fix', () => {
    expect(compareRuns(base, out({ p99: 5000 }))).toBe('helps');
  });
  it('an error the user sees in place of data lost without a word helps, though as much goes wrong', () => {
    expect(compareRuns(out({ failed: 0.02, lost: 0.07 }), out({ failed: 0.073, lost: 0.018 }))).toBe('helps');
  });
  it('a run where nothing went wrong: the goal is p99, and new failures are worse', () => {
    const ok = out({ p99: 400 });
    expect(goalOf(ok)).toBe('slow');
    expect(compareRuns(ok, out({ p99: 200 }))).toBe('helps');
    expect(compareRuns(ok, out({ p99: 390 }))).toBe('same');
    expect(compareRuns(ok, out({ p99: 200, failed: 0.05 }))).toBe('worse');
  });
  it('lost writes and messages still waiting count as trouble, not only failed requests', () => {
    // one worker does 10 messages a second and 50 come: no request fails, and the queue only grows
    const slow = design([['users', 'client'], ['q', 'queue'], ['w', 'worker', { instances: 1, concurrency: 1, serviceMs: { mean: 100, cv: 0 } }]], [['users', 'q'], ['q', 'w']]);
    const o = outcomeOf(go(slow, scenario({ durationS: 20, warmupS: 1, traffic: { rps: 50, readRatio: 0 } })));
    expect(o.failed).toBe(0);
    expect(o.backlog).toBeGreaterThan(0.5);
    expect(goalOf(o)).toBe('wrong');
  });
});

describe('the order', () => {
  const x = (id: string, o: Partial<Outcome>, more: Partial<Tried> = {}): Tried => {
    const outcome = out(o);
    return { id, parts: [{ id, lever: 'instances', patch: {} }], patch: {}, outcome, verdict: compareRuns(out({ failed: 0.4 }), outcome), ...more };
  };
  it('fixes first, the cheapest first; real answers before fallback answers', () => {
    const list = [x('helps', { failed: 0.1, costPerMonth: 1 }), x('dear', { costPerMonth: 900 }), x('cheap', { costPerMonth: 120 }), x('fallback', { degraded: 0.5 }), x('worse', { failed: 0.9 })];
    expect(rank(list, 'wrong').map((t) => t.id)).toEqual(['cheap', 'dear', 'fallback', 'helps', 'worse']);
  });
  it('a fix that holds with one seed only comes after one that holds with all', () => {
    const list = [x('lucky', { costPerMonth: 1 }, { seeds: { held: 1, of: 3 } }), x('solid', { costPerMonth: 500 }, { seeds: { held: 3, of: 3 } })];
    expect(rank(list, 'wrong').map((t) => t.id)).toEqual(['solid', 'lucky']);
  });
});

describe('the search', () => {
  const base = outcomeOf(run);
  /** Runs replaced by a rule on the design; the design as it is gives the base. */
  const table = (rule: (d: Design, seed: number) => number, hot = {}) => async (d: Design, s: Scenario) => out({ failed: rule(d, s.seed ?? 1), hot });
  const inst = (d: Design) => Number(d.nodes.find((n) => n.id === 'api')!.params!.instances);
  const conns = (d: Design) => Number(d.nodes.find((n) => n.id === 'db')!.params!.connections ?? 50);

  it('one change is enough: no pairs, and the best runs again with other seeds', async () => {
    const seen: number[] = [];
    const phases = new Set<string>();
    const r = await searchFixes(run, table((d, seed) => (seen.push(seed), inst(d) > 2 ? 0 : base.failed)), (p) => phases.add(p.phase));
    expect(r.tried[0].id).toBe('instances@api');
    expect(r.tried[0]).toMatchObject({ verdict: 'fixed', seeds: { held: 1 + CONFIRM_SEEDS, of: 1 + CONFIRM_SEEDS } });
    expect(r.paired).toBe(false);
    expect([...phases]).toEqual(['single', 'confirm']);
    expect(new Set(seen).size).toBe(1 + CONFIRM_SEEDS);
  });
  it('two changes are needed: the second is looked for where the trouble went, and the pair comes first', async () => {
    const r = await searchFixes(run, table((d) => (inst(d) > 2 ? (conns(d) > 50 ? 0 : base.failed * 0.6) : base.failed), { db: 1 }));
    expect(r.paired).toBe(true);
    expect(r.tried[0].verdict).toBe('fixed');
    expect(r.tried[0].parts.map((c) => c.id).sort()).toEqual(['instances@api', 'slots@db']);
    // a pair where the second change adds nothing is not listed
    expect(r.tried.filter((t) => t.parts.length > 1)).toHaveLength(1);
  });
  it('a fix that worked by luck says so', async () => {
    const r = await searchFixes(run, table((d, seed) => (inst(d) > 2 && seed === 7 ? 0 : base.failed)));
    expect(r.tried[0]).toMatchObject({ id: 'instances@api', seeds: { held: 1, of: 3 } });
  });
  it('nothing helps: every change is listed as such', async () => {
    const r = await searchFixes(run, table(() => base.failed));
    expect(r.tried.length).toBeGreaterThan(5);
    expect(new Set(r.tried.map((t) => t.verdict))).toEqual(new Set(['same']));
  });
});

it('every kind of change has a name and a reason', () => {
  for (const [k, v] of Object.entries(LEVERS)) expect(v.title.length > 3 && v.why.endsWith('.'), k).toBe(true);
});
