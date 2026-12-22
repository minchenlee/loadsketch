// Messages between the page and the simulation worker.
import type { LiveNode, SimResult, EngineText, TimelineEvent, Trace, WindowStat } from '../engine/index.ts';
import type { Design, Scenario } from '../schema/design.ts';

export type ToWorker =
  | { type: 'start'; design: Design; scenario: Scenario; speed: number; /** Set by runtime.ts. */ run?: number }
  | { type: 'speed'; speed: number }
  | { type: 'pause'; paused: boolean }
  | { type: 'finish' }
  | { type: 'stop' };

export interface Snapshot {
  t: number; // ms
  live: Record<string, LiveNode>;
}

/**
 * Every message carries the run number of its 'start', so the page can drop messages from a stopped run.
 * The worker has no language: it sends texts as message ids and arguments (EngineText), and runtime.ts puts them into words.
 */
export type FromWorker<T = EngineText> = FromWorkerBody<T> & { run: number };
export type FromWorkerBody<T = EngineText> =
  | {
      type: 'frame';
      /** Display time (ms). The simulation itself runs ahead of it so finished request traces can be drawn. */
      tView: number;
      endMs: number;
      durationMs: number;
      speed: number;
      paused: boolean;
      /** The simulation could not keep up with the chosen speed. */
      lagging: boolean;
      /** True while "Skip to end" is computing ahead in chunks so the UI can show progress. */
      finishing?: boolean;
      /** Simulated at 1/scale of the traffic and capacity; counts are multiplied back (1: full size). */
      scale: number;
      snaps: Snapshot[];
      windows: WindowStat[];
      traces: Trace[];
      timeline: TimelineEvent<T>[];
    }
  | { type: 'result'; result: SimResult<T>; tView: number }
  | { type: 'error'; message: string };
