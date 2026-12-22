// Runs one changed design for "Find a fix" (src/learn/fix.ts), off the main thread. The page keeps a
// small pool of these (src/app/fixSearch.ts); only the outcome goes back, not the windows.
import { Simulation } from '../engine/index.ts';
import { outcomeOf, type Outcome } from '../learn/fix.ts';
import type { Design, Scenario } from '../schema/design.ts';

export interface FixRequest { design: Design; scenario: Scenario }
export type FixReply = { outcome: Outcome } | { error: string };

self.onmessage = (ev: MessageEvent<FixRequest>) => {
  const { design, scenario } = ev.data;
  let reply: FixReply;
  try {
    const sim = new Simulation(design, scenario);
    const result = sim.runToEnd();
    reply = { outcome: outcomeOf({ design, scenario, result, windows: sim.drainWindows() }) };
  } catch (e) {
    reply = { error: (e as Error).message };
  }
  (self as unknown as Worker).postMessage(reply);
};
