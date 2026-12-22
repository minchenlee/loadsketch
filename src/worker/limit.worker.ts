// Runs one step of the limit search off the main thread (roadmap-next M18): the canvas design under
// steady traffic, with the canvas scenario's settings and none of its events. src/app/limitSearch.ts
// decides which steps to run and ends the workers. It has no translations: the panel checks the design
// before it starts a search, so the numbers and ids sent back are all the reader sees.
import { reachesWork, workNodes } from '../app/findLimit.ts';
import { simulatePeak, stepOf, type LimitStep } from '../engine/limit.ts';
import type { Design, Scenario } from '../schema/design.ts';

export interface LimitRequest { design: Design; scenario: Scenario; rps: number }
/** `k`: the step ran at 1/k of the size; `util`: each component's busy share; `worked`: a component that does work got a request. */
export type LimitStepReply = { step: LimitStep; k: number; util: Record<string, number>; worked: boolean } | { error: string };

self.onmessage = (ev: MessageEvent<LimitRequest>) => {
  const { design, scenario, rps } = ev.data;
  let reply: LimitStepReply;
  try {
    const run = simulatePeak(design, scenario, rps);
    reply = { step: stepOf(rps, run), k: run.sim.scale ?? 1, util: run.loadUtil, worked: reachesWork(run, workNodes(design)) };
  } catch (e) {
    reply = { error: (e as Error).message };
  }
  (self as unknown as Worker).postMessage(reply);
};
