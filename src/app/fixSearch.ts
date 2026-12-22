// "Find a fix" in the page: a pool of workers for searchFixes() (src/learn/fix.ts), and the texts of
// its result. The panel is src/app/components/FindFix.tsx.
import { OK_SHARE, applyFix, searchFixes, type FixPatch, type FixProgress, type FixReport, type Outcome, type Tried } from '../learn/fix.ts';
import type { RunData } from '../learn/metrics.ts';
import type { FixReply, FixRequest } from '../worker/fix.worker.ts';
import { describeChange, diffDesigns } from './designDiff.ts';
import { fmtMs } from './ui.ts';
import { t } from '../i18n/index.ts';
import type { Design } from '../schema/design.ts';

/** Leaves a core for the page; more than 6 runs at once fill the memory of a small machine. */
const poolSize = () => Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));

/** Starts the search. `stop` ends every worker; the promise then never settles. */
export function startFixSearch(run: RunData, onProgress: (p: FixProgress) => void): { done: Promise<FixReport>; stop: () => void } {
  type Job = { req: FixRequest; ok: (o: Outcome) => void; bad: (e: Error) => void };
  const waiting: Job[] = [];
  const all: Worker[] = [];
  const idle: Worker[] = [];
  const doing = new Map<Worker, Job>();
  const next = () => {
    while (waiting.length && (idle.length || all.length < poolSize())) {
      const w = idle.pop() ?? open();
      const job = waiting.shift()!;
      doing.set(w, job);
      w.postMessage(job.req);
    }
  };
  const open = (): Worker => {
    const w = new Worker(new URL('../worker/fix.worker.ts', import.meta.url), { type: 'module' });
    all.push(w);
    const end = (settle: (j: Job) => void) => {
      const job = doing.get(w);
      doing.delete(w);
      idle.push(w);
      if (job) settle(job);
      next();
    };
    w.onmessage = (ev: MessageEvent<FixReply>) => {
      const r = ev.data;
      end((j) => ('error' in r ? j.bad(new Error(r.error)) : j.ok(r.outcome)));
    };
    // a worker that cannot start: say why, not an unhandled page error
    w.onerror = (ev) => {
      ev.preventDefault();
      end((j) => j.bad(new Error(ev.message || t('could not start'))));
    };
    return w;
  };
  const stop = () => {
    waiting.length = 0;
    for (const w of all) {
      w.onmessage = null;
      w.onerror = null;
      w.terminate();
    }
  };
  const evaluate = (design: Design, scenario: RunData['scenario']) =>
    new Promise<Outcome>((ok, bad) => {
      waiting.push({ req: { design, scenario }, ok, bad });
      next();
    });
  return { done: searchFixes(run, evaluate, onProgress).finally(stop), stop };
}

/** What a patch changes, one line for each setting, as the compare view words it. */
export const patchLines = (d: Design, p: FixPatch): string[] => diffDesigns(d, applyFix(d, p)).map(describeChange);

/** A share with one decimal below 10%. */
export const share = (x: number): string => (x > 0 && x < 0.001 ? '<0.1%' : x < 0.1 ? `${Math.round(x * 1000) / 10}%` : `${Math.round(x * 100)}%`);

/** What went wrong in a run, the largest part first; empty when nothing did. */
export function troubles(o: Outcome): string[] {
  const parts: [number, string][] = [
    [o.failed, t('{p} of requests failed', { p: share(o.failed) })],
    [o.lost, t('{p} lost or inconsistent data', { p: share(o.lost) })],
    [o.backlog, t('{p} still in a queue at the end', { p: share(o.backlog) })],
    [o.stale, t('{p} did not see their own write', { p: share(o.stale) })],
  ];
  return parts.filter(([x]) => x > 0.0005).sort((a, b) => b[0] - a[0]).map(([, s]) => s);
}

/** The first line of the result: did anything fix it? */
export function headline(r: FixReport): string {
  const best = r.tried[0];
  const n = r.tried.filter((x) => x.verdict === 'fixed').length;
  if (r.goal === 'slow') {
    return best?.verdict === 'helps'
      ? t('Nothing went wrong in this run. The best change cuts p99 from {a} to {b}.', { a: fmtMs(r.base.p99), b: fmtMs(best.outcome.p99) })
      : t('Nothing went wrong in this run, and no change here makes p99 clearly faster.');
  }
  if (best?.verdict === 'fixed') return best.parts.length > 1 ? t('No single change fixes it. Two together do.') : n > 1 ? t('{n} changes fix it, each on its own.', { n }) : t('One change fixes it.');
  if (best?.verdict === 'helps') return t('Nothing tried fixes it completely. This gets closest.');
  return t('No change of settings helps. The way out is in the structure (another component, another path) or in what happened to the system.');
}

/** How a result reads in one line: what is left of the trouble, or p99 when nothing went wrong. */
export function effect(x: Outcome, goal: FixReport['goal']): string {
  return goal === 'slow' ? `p99 ${fmtMs(x.p99)}` : t('{p} still goes wrong', { p: share(x.wrong) });
}

/** What the change costs elsewhere, said on the card: degraded answers, slower ones, errors in place of lost data. */
export function caveats(base: Outcome, x: Tried): string[] {
  const o = x.outcome;
  const out: string[] = [];
  if (o.degraded > base.degraded + OK_SHARE) out.push(t('{p} of the answers are fallback answers.', { p: share(o.degraded) }));
  if (base.failed < 0.001 && o.failed > 0.001 && o.lost >= base.lost) out.push(t('Now {p} of requests fail.', { p: share(o.failed) }));
  if (o.failed > base.failed + OK_SHARE && o.lost < base.lost) out.push(t('Fewer writes are lost, but more requests fail: {a} → {b}.', { a: share(base.failed), b: share(o.failed) }));
  if (o.p99 > base.p99 * 1.5 && o.p99 > base.p99 + 50) out.push(t('The requests that succeed are slower: p99 {a} → {b}.', { a: fmtMs(base.p99), b: fmtMs(o.p99) }));
  if (x.seeds && x.seeds.held < x.seeds.of) out.push(t('Not reliable: with other random traffic it did as well in only {k} of {n} runs.', { k: x.seeds.held, n: x.seeds.of }));
  return out;
}
