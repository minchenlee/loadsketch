// The limit search of the page, on several cores. Each step of the search (src/engine/limit.ts) depends
// on the ones before it, but there are only two ways a step can go, so the steps that may come next run
// while the current one does. The steps are read in the order the search takes them: the panel sees the
// same steps, in the same order, and the same result as a search that runs one step at a time.
import { noWork, type LimitReply } from './findLimit.ts';
import { ratesAhead, replaySearch, type LimitStep } from '../engine/limit.ts';
import { getLang, t } from '../i18n/index.ts';
import type { Design, Scenario } from '../schema/design.ts';
import type { LimitRequest, LimitStepReply } from '../worker/limit.worker.ts';

type Ran = Extract<LimitStepReply, { step: LimitStep }>;

/** Leaves a core for the page. More than 6 steps ahead are mostly guesses that turn out wrong. */
const poolSize = () => Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));

/** Starts the search. Returns what ends it: no reply comes after that. */
export function startLimitSearch(design: Design, scenario: Scenario, onReply: (r: LimitReply) => void): () => void {
  const size = poolSize();
  const known = new Map<number, Ran>();
  const steps = new Map<number, LimitStep>();
  /** Every worker, and the rate it runs now (null: idle). */
  const workers = new Map<Worker, number | null>();
  let told = 0;

  const end = (w: Worker) => {
    w.onmessage = null;
    w.onerror = null;
    w.terminate();
    workers.delete(w);
  };
  const stop = () => [...workers.keys()].forEach(end);
  const fail = (error: string) => {
    stop();
    onReply({ type: 'error', error });
  };

  const open = (): Worker => {
    const w = new Worker(new URL('../worker/limit.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<LimitStepReply>) => {
      const r = ev.data;
      workers.set(w, null);
      if ('error' in r) {
        fail(r.error);
        return;
      }
      known.set(r.step.rps, r);
      steps.set(r.step.rps, r.step);
      goOn();
    };
    // a worker that cannot start or load
    w.onerror = (ev) => {
      ev.preventDefault();
      fail(ev.message || t('could not start'));
    };
    return w;
  };

  const goOn = () => {
    const { taken, result } = replaySearch(steps);
    for (const s of taken.slice(told)) {
      const { step, k, util } = known.get(s.rps)!;
      onReply({ type: 'step', step, k, util });
    }
    told = taken.length;
    if (result) {
      stop();
      onReply({ type: 'done', result, noWork: noWork(result, taken.some((s) => known.get(s.rps)!.worked)) });
      return;
    }
    const wanted = ratesAhead(steps);
    // a step the search cannot reach any more holds a core for nothing
    for (const [w, rps] of [...workers]) if (rps !== null && !wanted.includes(rps)) end(w);
    const running = new Set(workers.values());
    for (const rps of wanted) {
      if (running.has(rps)) continue;
      const idle = [...workers].find(([, r]) => r === null)?.[0] ?? (workers.size < size ? open() : null);
      if (!idle) break;
      workers.set(idle, rps);
      idle.postMessage({ lang: getLang(), design, scenario, rps } satisfies LimitRequest);
    }
  };
  goOn();
  return stop;
}
