# Performance

What makes a run fast, and the rules that keep it both fast and exact. The numbers of a run never depend on any of this: `tests/golden.test.ts` must stay the same.

## The engine

- **Events** (`src/engine/heap.ts`). An event is an action and its argument, not a closure. Most events are due a fixed time after they were added (a trip over an edge, a timeout), so they are already in order: they go to a `Lane`, a first-in first-out ring, and only the head of each lane is in the heap. In `Simulation`, use `after()` with a lane and a shared action on a hot path, and `at()` with a closure for things that happen rarely.
- **Timeouts** are cancelled when the call settles. A cancelled event still passes and still counts as an event, but it holds no request in memory until then.
- **Calls and jobs** are small classes (`Call`, `Attempt`, `Copy`, `Job`) with shared actions such as `onReply`. A closure per call and per event made the garbage collector the largest cost.
- **Load balancers** keep the list of targets they would send to (`TargetList`). It is made again when the topology version changes: setting `down` or `state` on an instance or a node bumps it, and so does a health check, an ejection or a weight. New state that decides where a load balancer may send must bump it too.
- **Shared answers** (`OK`, `FAILED`): an `Outcome` is never changed after it is made. Copy it to add something.

## The page

- **Skip to end** (`src/worker/sim.worker.ts`). While a run plays, a second copy of it goes to the end between the frames. The same design, scenario and seed give the same numbers, so a skip goes on from the copy. It costs the computer one extra run, and it waits while the run on screen cannot keep up.
- **Find limit** (`src/app/limitSearch.ts`). `ratesAhead()` lists the steps the search may need next, and a pool of workers runs them at the same time. `replaySearch()` reads them in the order the search takes them, so the steps and the result are those of a search that runs one step at a time.

## Measure

Compare with `main` on the same computer, one run at a time. The largest examples (`saas-slack`, `saas-linkedin`, `saas-uber`) show the engine; `node --cpu-prof cli/loadsketch.ts run <design>` shows where the time goes.
