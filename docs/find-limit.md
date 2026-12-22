# Find limit (web)

This file is for people who change the web version of "Find limit". It says where the code lives and how it works.

## File locations

- The run bar button: `src/app/components/RunBar.tsx`.
- The find limit panel: `FindLimitPanel` in `src/app/components/FindLimit.tsx`. The panel opens beside the canvas and does not cover it; while it is open, the right panel closes first (`src/app/App.tsx`).
- Search and workers: `src/app/limitSearch.ts` (`startLimitSearch()`) decides which steps to run and runs several at once; `src/worker/limit.worker.ts` runs one step (`simulatePeak()`). `searchCanvas()` in `src/app/findLimit.ts` is the same search on one thread; `tests/limit-search.test.ts` checks that both agree.
- Coloring the component cards: `LimitRow` in `src/app/components/ComponentNode.tsx`, which reads the store's `limit` (`LimitMark`).
- The progress note at the top of the canvas: `LimitNote` in `src/app/components/Canvas.tsx`.

## Check and search rules

- Traffic and target: traffic uses the current scenario's settings without its events; the target is the CLI default (`DEFAULT_SLO`).
- Scale factor: each step reports the scale factor `k` it used, and `k>1` is listed among the assumptions.
- Check before starting: `limitProblems()` checks the design and scenario (the same `parseDesign()` as a run, plus `parseScenario()` on the scenario without events); if there are problems it lists them and does not search.
- No early rejection: this is the only place a design is rejected before the search; something not seen in a sample is no reason to reject it.
- The search always finishes: each step uses `reachesWork()` to see whether `workNodes()` (the `KINDS` `station` components reachable from `client` along edges that are not `boot`/`control`) got any requests.
- When there is no limit: it says it found no limit, with no number and no steps, only when no step of the whole search failed and no step had work (`noWork()`).
- Test ceiling: `MAX_RPS` can be lowered with the `maxRps` of `findLimitOf()` (for tests).

## Panel state and display

- Panel state: the state is in `limitReply()`; a reply that arrives after cancelling or closing does not change it.
- Canvas updates and the end mark: each step's utilization goes into the store's `limit` (`LimitMark`), each step is shown for at least `STEP_SHOW_MS`, and at the end `finalMark()` marks the component that fell first.
- Cancel and clear: editing the design or running the simulation cancels the search; editing, running, a new search or "Clear" clears the marks.
- Conclusion text: made by `limitLines()` (rates are written as "/s"; the CLI report is unchanged).
- Saving and ending the worker: the result is not saved as a version; cancelling or closing ends the worker.
