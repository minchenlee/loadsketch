# Find a fix

After a run, "Find a fix" answers one question: which change to this design would have helped? It does not look the answer up. It changes one setting, runs the same scenario again, and compares. So it also shows which sensible-looking changes do nothing, or make things worse.

## What it does

1. **Picks changes.** `candidates()` in `src/learn/fix.ts` lists the settings an engineer could change (the kinds of change are in `LEVERS`), on the parts of the design that were in trouble first. It tries at most `MAX_CANDIDATES`; the panel says how many were left out.
2. **Runs each one** on the same scenario and seed as the run on screen.
3. **Tries pairs** when no single change fixes it: changes that belong together (`PARTNERS`, for example a bulkhead and a fallback on the same call), then the best single change with others, on the parts that are in trouble *after* that change.
4. **Runs the best few again** with other seeds, each next to the unchanged design with that seed. A change that did well by luck says so and moves down.

## How a change is judged

`outcomeOf()` adds up what went wrong, as a share of the requests: failed requests, lost or inconsistent writes, messages still in a queue at the end, and reads that did not see the user's own write. `compareRuns()` then says:

| Verdict | Meaning |
|---|---|
| fixed | At most 1% goes wrong, at least half of the trouble is gone, and p99 was not traded away (1000 ms, or 1.25 times the p99 before if that is higher) |
| helps | At least a quarter less goes wrong; or half of the lost data is gone, though more requests fail (fencing in a split brain) |
| same | No clear difference |
| worse | At least a tenth more goes wrong |

When at most 1% went wrong in the run, the goal is p99 instead, and the best verdict is "helps".

Fixes are ordered by cost, with fixes that give real answers before those that give fallback answers.

## What it does not do

- It never changes what the world decides: processing times, error rates, a fixed hit rate, network latency, the traffic.
- It adds no component and no connection. When nothing helps, the panel says that the way out is in the structure or in the event itself (a bad deploy to every server at once has no setting that fixes it).
- It does not know which dependencies matter to the business. A fallback is offered with that caveat, and never for a database, a queue, a cache or a write-only call.
- "Bigger instances" doubles the concurrency and assumes that the machine has the CPU and memory for it.

It is not offered where finding the fix is the exercise (on-call practice, constraint problems, design briefs) or inside another page (`?embed=1`, the course).

## Where it is

- `src/learn/fix.ts`: the changes, the verdicts, the ranking and the search (`searchFixes()`). No React, no DOM, no workers: it gets the run as a function.
- `src/worker/fix.worker.ts`: runs one changed design. `src/app/fixSearch.ts`: the pool of workers (one core is left for the page) and the texts.
- `src/app/components/FindFix.tsx`: the panel and its button. The panel keeps the run it was opened on. "Apply and run" puts that run's settings plus the change on the canvas in one undo step (`applySettings()` in `src/app/store.ts`); after an edit by hand it is disabled.
- `tests/find-fix.test.ts`: rules and search, without long runs. `tests/find-fix-runs.test.ts` (slow): examples whose fix is known beforehand. `e2e/find-fix.spec.ts`: the panel.

## Add a kind of change

Add it to `LEVERS` (a name and a reason, both message ids) and to `candidates()`. Give it a line in `tests/find-fix-runs.test.ts` when an example has it as its known answer.
