// "Find a fix" against answers known beforehand: the examples that come as a problem and its fix
// (PAIRS in src/app/examples.ts), and two failures with one textbook answer. The search must try that
// fix by itself, and the simulator must say it works. A slow test: every line is a full run.
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/engine/index.ts';
import { applyFix, candidates, compareRuns, mergePatches, outcomeOf, type Candidate } from '../src/learn/fix.ts';
import type { RunData } from '../src/learn/metrics.ts';
import { EXAMPLE_SCENARIO } from '../src/app/exampleScenarios.ts';
import type { Design, Scenario } from '../src/schema/design.ts';

const designs = import.meta.glob<Design>('../examples/designs/*.json', { eager: true, import: 'default' });
const scenarios = import.meta.glob<Scenario>('../examples/scenarios/*.json', { eager: true, import: 'default' });

function problem(example: string) {
  const d = designs[`../examples/designs/${example}.json`];
  const s = scenarios[`../examples/scenarios/${EXAMPLE_SCENARIO[example] ?? example}.json`];
  const go = (x: Design): RunData => {
    const sim = new Simulation(x, s);
    const result = sim.runToEnd();
    return { design: x, scenario: s, result, windows: sim.drainWindows() };
  };
  const run = go(d);
  const base = outcomeOf(run);
  const { list } = candidates(d, s, run.result);
  /** The candidates with these ids, together: what became of the run. */
  const with_ = (...ids: string[]) => {
    const parts = ids.map((id) => {
      const c = list.find((x) => x.id === id);
      expect(c, `${id} is tried on ${example}`).toBeDefined();
      return c as Candidate;
    });
    const o = outcomeOf(go(applyFix(d, parts.map((c) => c.patch).reduce(mergePatches))));
    return { o, verdict: compareRuns(base, o) };
  };
  return { base, with_ };
}

describe('find a fix: known answers', () => {
  it('retry storm: a retry budget lets it recover; without one it never does', () => {
    const p = problem('retry-storm');
    expect(p.base.healthyFromS).toBeNull();
    const r = p.with_('retryBudget@*');
    expect(r.verdict).toBe('helps');
    expect(r.o.healthyFromS).not.toBeNull();
  });
  it('gray failure: outlier detection fixes it', () => {
    expect(problem('gray-failure').with_('outlier@lb').verdict).toBe('fixed');
  });
  it('cache stampede: a lease fixes it', () => {
    expect(problem('cache-stampede').with_('lease@redis').verdict).toBe('fixed');
  });
  it('slow dependency: neither a bulkhead nor a fallback helps alone, and both together fix it', () => {
    const p = problem('slow-dependency');
    expect(p.with_('bulkhead@api->recs').verdict).toBe('worse');
    expect(p.with_('fallback@api->recs').verdict).toBe('same');
    expect(p.with_('bulkhead@api->recs', 'fallback@api->recs').verdict).toBe('fixed');
  });
  it('dual write: the outbox fixes it', () => {
    expect(problem('order-outbox').with_('outbox@api').verdict).toBe('fixed');
  });
  it('split brain: fencing trades lost writes for errors, and that counts as help', () => {
    const p = problem('split-brain');
    const r = p.with_('fencing@db');
    expect(r.verdict).toBe('helps');
    expect(r.o.lost).toBeLessThan(p.base.lost / 2);
    expect(r.o.failed).toBeGreaterThan(p.base.failed);
  });
});
