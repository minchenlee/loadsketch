// Finds the limit of the canvas design off the main thread (roadmap-next M18): searchCanvas()
// (src/app/findLimit.ts: the checks, then src/engine/limit.ts) with the canvas scenario's settings and
// none of its events. Each step is posted as it ends (the dialog shows the progress); to cancel, the
// app ends the worker. It has no translations: the panel checks the design before it starts one, so the
// numbers and ids sent back are all the reader sees.
import { searchCanvas, type LimitReply } from '../app/findLimit.ts';
import type { Design, Scenario } from '../schema/design.ts';

export type { LimitReply } from '../app/findLimit.ts';
export interface LimitRequest { design: Design; scenario: Scenario }

const post = (r: LimitReply) => (self as unknown as Worker).postMessage(r);

self.onmessage = (ev: MessageEvent<LimitRequest>) => {
  const { design, scenario } = ev.data;
  try {
    const r = searchCanvas(design, scenario, (step, k, util) => post({ type: 'step', step, k, util }));
    post('problems' in r ? { type: 'invalid', problems: r.problems } : { type: 'done', result: r.result, noWork: r.noWork });
  } catch (e) {
    post({ type: 'error', error: (e as Error).message });
  }
};
