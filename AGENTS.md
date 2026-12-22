# AGENTS.md

For agents and people who change loadsketch. Read "Rules" first, then find the section for what you are doing.

## Shared rules (alfred-status, only for Min's own sessions)

If you are an agent working for Min (minchenlee) in their Claude project, read `AGENT-RULES-PROJECTS.md` in their private repo `minchenlee/alfred-status` before you start: evidence when you say "done", at most 3 review rounds, hard stops that need Min's own yes, the resume file, and how to ask Min. Where that file is stricter than this one, follow it. If this session cannot read alfred-status, tell Min the project is not connected to alfred-status yet, then work from this file.

Everyone else: that repo is private and not needed to change this one. Skip this section, and don't search for that repo or ask for access.

`scripts/check-agents-md.ts` checks this file: every path exists, every "file + name" is found in that file, and every command runs. When you rename something in the code, change it here too.

## Structure

- `src/schema/`: the design and scenario formats (zod), the component kinds (`kinds.ts`) and the design checks. No browser dependency.
- `src/engine/`: the discrete-event simulation. `Simulation` in `sim.ts` holds every component's behaviour; `scale.ts` runs heavy traffic scaled down by 1/k; `theory.ts` is the queueing-theory comparison; `limit.ts` is find limit (any design + scenario + target: `simulatePeak()` runs one step (`loadUtilization()` computes each component's utilization over the part with traffic, without the drain), `findLimitOf()` searches, `assumptionsOf()` reads estimates from the design's `source`; the CLI's `import terraform --find-limit` uses it too). No browser dependency.
- `src/core/index.ts`: the entry point for programs outside the browser (the CLI, later IaC imports). It re-exports the schema, the engine and `costOf`. It must not reach `src/app/`, React or the DOM, and from learn it may only use `cost.ts` (`tests/boundary.test.ts` follows the imports down).
- `src/schema/aiGuide.ts`: the format guide for AI to read (English), generated from `KINDS`, `EDGE_PARAMS` and the English strings. `npm run ai-guide` (`aiGuideFiles()` in `scripts/ai-guide.ts`) writes the full guide `aiGuide()` to `public/llms-full.txt`, the short index `llmsIndex()` to `public/llms.txt`, the Agent Skill's `skillMd()` and `referenceMd()` to `skills/loadsketch/` and `public/skills/loadsketch/`, and `public/skills/loadsketch.zip` (`scripts/zip.ts`, stored without compression and with a fixed time); the paste-design dialog (`src/app/components/PasteDesign.tsx`) copies the prompt for an AI from `aiPrompt()`.
- `src/learn/`: lessons, on-call drills, constraint problems, brief problems, cost and diagnosis. It reads simulation results and does not change the engine.
- `src/site/main.tsx`: the intro page (URL `/`). The simulator is at `/app/` (`app/index.html`); the moving picture on the intro page is the simulator in an iframe, with `?embed=1` (`EMBED` in `src/app/App.tsx`).
- `src/course/main.tsx`: the course page (URL `/learn/`, `learn/index.html`). On the left, one step per page (`pagesOf()` in `src/course/steps.ts`: the lesson's `stepsOf()` plus a last page; `ctxOf()` picks the page's example and scenario); on the right, the simulator in an iframe (`?embed=1&course=1`). After every run the simulator posts the result to the course page (`useCourseBridge()` in `src/app/courseBridge.ts`, which also takes "run", guesses and the patches of `try` steps), and guess answers and challenge verdicts read that run. The table of contents is in `src/course/catalog.ts`: units come from `UNITS` in `src/learn/course.ts`, lessons from `COURSE_BY_ID`; a lesson in the outline that has no file yet shows "coming soon". Progress is kept in localStorage (`PROGRESS_KEY` in `src/course/progress.ts`; reads and writes are wrapped in try/catch).
- `src/app/`: the React UI. State is in `store.ts` (zustand); the simulation runs in a Web Worker (`src/worker/sim.worker.ts`).
- `cli/loadsketch.ts`: the command line (run, validate, fmt, schema, import), using the schema, the engine and `src/import/`.
- `src/import/terraform/`: Terraform plan JSON to a design file (`plan.ts` parses, `graph.ts` builds the resource graph, `rules.ts` maps resources, `fill.ts` fills in values (`instances.ts` is the instance type table, `answers.ts` the answers file), `checks.ts` runs static checks, `index.ts` puts it together). The report text is in `src/i18n/importReport.ts`. An imported design file carries an optional `source` on nodes and edges; a hand-written one has none. Only message ids are returned; the text is in `src/i18n/importMessages.ts`. Fixtures are in `tests/import/fixtures/`.
- `examples/designs/`, `examples/scenarios/`: the examples (JSON). Adding an example means adding a file.
- `docs/model.md`: how the simulation model works.
- `docs/performance.md`: what keeps a run fast (event lanes, cancelled timeouts, load balancer target lists, the copy that runs ahead for "Skip to end"). Read it before you change a hot path in `src/engine/sim.ts`.
- `docs/design-system.md`: the look and motion rules of the UI (tokens, glass, spring motion, canvas cards, the top bar).

## Commands

```sh
npm run test:quick          # about 10 s: the fast unit tests + the i18n check. Run this after every change
npm run test:slow           # the slow unit tests (including golden)
npx vitest run tests/golden.test.ts
UPDATE_GOLDEN=1 npx vitest run tests/golden.test.ts
npm run i18n:check
node scripts/i18n-extract.ts
npm run typecheck
npx playwright test         # e2e, about 3 minutes
npm run schema              # after a format change, regenerate schema/*.json
npm run ai-guide            # after a change to components, parameters or their English, regenerate llms.txt, llms-full.txt, SKILL.md, reference.md and the zip (tests/ai-guide.test.ts checks)
npm run loadsketch -- run examples/designs/three-tier.json --json
npm run loadsketch -- import terraform tests/import/fixtures/ecs-rds.plan.json --out /tmp/x.json   # --answers <file> applies an answers file; --report <file.md> writes a report; --strict returns 1 on a certain high
node scripts/check-agents-md.ts
```

## Rules

1. **Fail before the fix.** When you fix a bug or change engine behaviour, first write a test that fails before the change, see it fail, then change the code.
2. **Golden tests.** `tests/golden.test.ts` runs every example with a fixed seed and records a hash of the result (`tests/golden.json`). When you change only structure and not behaviour, the hashes must stay exactly the same. When you mean to change behaviour, update them with `UPDATE_GOLDEN=1` and give the reason in the commit message.
3. **i18n.** English is the source text and also the message id: write UI text in English; `t('…')` translates at once, `tx('…')` only marks and translates when shown. Example and practice JSON is English only too. After a change, run `node scripts/i18n-extract.ts`; it adds new ids to `src/i18n/zh-TW.ts` (with an empty string as the value). If you know Chinese, fill in Traditional Chinese; if not, leave it empty. `npm run i18n:check` lists messages without Chinese but does not fail; it fails only when Chinese and English arguments differ or `zh-TW.ts` is out of date. main runs `npm run i18n:strict` every night, which fails on missing Chinese. When one English sentence needs two Chinese versions, the second id gets a context marker (`Off@@not-used`); `t()` drops the text after `@@` before it shows it (only for ids in `zh-TW.ts`; a user's own text with `@@` is shown as is). When you change an English sentence, move its Chinese along: the extractor prints the closest old id and its Chinese.
   **Loading.** A browser fetches `src/i18n/zh-TW.ts` only when Chinese is chosen (`loadLang()` in `src/i18n/index.ts`, `whenLoaded()` in `src/i18n/page.ts`; a page starts from `pageLang` in `src/i18n/boot.ts`, which waits for it). Never import `src/i18n/zh-TW.ts` from `src/`, or every page and worker carries it (`tests/i18n-lazy.test.ts`). The extractor also writes `src/i18n/built-in.ts`: the ids with a context and the Chinese scenario names, needed before the catalog is there.
4. **No HTML `<select>` or `<input type="number">`.** Use `Select` and `NumberField` from `src/app/components/Select.tsx`. `tests/conventions.test.ts` scans all of `src/`; e2e also tests the keyboard (`e2e/app.spec.ts`, "dropdowns are our own menus").
5. **Speed budgets use CPU time.** When a test checks "fast enough", use `cpuMs()` from `tests/helpers.ts`, not wall time: wall time grows when the machine is busy. `tests/conventions.test.ts` blocks `performance.now()` in tests (a timeout deadline for waiting is not a budget and may use `Date.now()`).
6. **The format only grows.** `loadsketch/design@1` only gains optional fields and never changes what an existing field means; old design files and share links must still open. After a format change, run `npm run schema` (`tests/format.test.ts` checks that `schema/` is up to date).
7. **Read `docs/design-system.md` before a UI change.** Glass only for things that float over other content; the spring curve only on `transform`; no decorative motion on data (numbers, charts, request dots); edges and arrows are grey; the category glow stays faint; every new animation is off under `prefers-reduced-motion`. When you change these rules, change that file too.
8. **Merge flow.** Never push directly to main: a GitHub ruleset blocks it, with no exceptions. Always open a PR, and squash-merge only after both CI jobs, `check` and `e2e`, pass. Workers Builds failing on a PR branch is normal and does not block a merge.

## Adding a component kind: files to change

Change them in this order. If you miss one, the test in brackets fails.

1. `KINDS` in `src/schema/kinds.ts`: add an entry. `station` (has instances, slots and a queue) and `routing` (`one`/`plan`/`leaf`/`queue`) decide which shared path the engine takes; `params` uses `ParamSpec`, and the Inspector's fields are generated from it. `label`, `summary`, and each parameter's `label` and `help` are English message ids. A data store kind (a cache reads through to it, a fan-out writes every copy) also goes into `STORE_KINDS` in the same file; the design checks, the engine and the canvas all use that one list.
2. `src/schema/design.ts`:
   - `nodeSchemas`: top-level fields only this kind has (for example `replicaRegion`).
   - `PAUSABLE` (can take a `pause` event): add it if it is one.
   - `checkDesign()` has per-kind checks; add one if needed.
3. `src/engine/sim.ts`:
   - The `switch (n.kind)` in `handle()`: which path a request takes when it arrives (forward, balance, queue).
   - The `switch (n.kind)` in `runJob()`: how long a job takes on an instance; the `switch (n.kind)` in `onWorkDone`: what happens next when it is done.
   - `buildPlan()`: how a `routing: 'plan'` component decides which downstreams to call.
4. `src/engine/scale.ts`: `ROLLOUT_KINDS` (can deploy a new version); `nodeMaxK()` decides how far this kind can be scaled down.
5. `src/learn/cost.ts`: `MACHINE` (priced per machine) or `MANAGED` (managed, priced per request), one of the two.
6. `KIND_POINTS` in `src/learn/constraints.ts`: complexity points.
7. `GROUPS` in `src/app/paramLayout.ts`: every parameter needs a group (`tests/params-ui.test.ts` checks that no parameter falls into "Other").
8. `ICONS` in `src/app/ui.ts`: the lucide icon names that `KINDS` in `src/schema/kinds.ts` uses must be here.
9. `paramSummary()` in `src/app/components/ComponentNode.tsx`: the one-line summary on the canvas card.
10. `src/i18n/zh-TW.ts`: run `node scripts/i18n-extract.ts`, then fill in Traditional Chinese (you may leave it empty if you don't know Chinese). Then run `npm run ai-guide` (`tests/ai-guide.test.ts` checks every file that `npm run ai-guide` generates).
11. Tests: add behaviour tests to `tests/components.test.ts`; add an example to `examples/designs/` (`tests/examples.test.ts` requires it to have a category: `CATEGORIES` in `src/app/examples.ts`), then run `UPDATE_GOLDEN=1 npx vitest run tests/golden.test.ts`.
12. If the format changed: `npm run schema`.

## Changing existing behaviour: where

All of it is in `src/engine/sim.ts`. Search by name, not by line number (line numbers change).

- **How a request flows**: `send()` creates a request → `callEdge()` walks one edge (timeout, retry, backoff, budget, fan-out) → `handle()` dispatches by component kind → `balance()` picks an instance → `submit()` queues → `runJob()` starts the work → `onWorkDone` finishes it → `finishJob()` records the result.
- **Retries, timeouts, retry budgets, hedging**: `callEdge()`, `tryCall()`, `settleAttempt()`; fan-out and quorum: `scatter()`, `fanoutTargets()`.
- **Circuit breaker**: `breaker()`.
- **Rate limits and client-side throttling**: `limit()`, `thrBucket()`.
- **Cache** (cache-aside, read-through, lease, coalescing, TTL): `cacheOp()`, `cachePut()`; cross-region replication: `cacheReplicate()`.
- **Database**: replication and stale reads: `replicate()`; failover: `scheduleFailover()`, `promote()`; network partition: `schedulePartition()`; row locks: `unlock()`.
- **Queues and workers** (at-least-once, DLQ, FIFO groups, expiry): `enqueue()`, `dispatch()`, `deliver()`, `reappear()`, `msgExpired()`.
- **Outbox and dual write**: `dualWriteSteps()`, `relay()`.
- **Autoscaling**: `scheduleScale()`, `scaleNow()`, `bootUp()`; boot dependencies and the control plane: `control()`.
- **Health checks and outlier detection**: `scheduleHealthChecks()`, `probe()`, `outlierNote()`.
- **Scenario events** (down, slow, spike, shift, rollout…): `scheduleEvents()`, `scheduleShift()`, `scheduleRollout()`.
- **DNS**: `scheduleDnsChecks()`, `dnsPick()`.
- **Results and bottleneck explanations**: `resultRaw()`, `why()`, `explain()`.
- **Text in a result** (timeline, bottleneck, default names, roles): write `msg('…', { … })` or `phrase([…])` (`src/engine/text.ts`), never a translated sentence: the worker has no language. `say()` and `sayResult()` in `src/i18n/say.ts` put it into words on the page and in the CLI. A count of requests or writes inside a text is multiplied by `scalePlan.k` where the text is made.
- The queueing-theory comparison: `mgc()` and `erlangC()` in `src/engine/theory.ts`.

After a change: first `npm run test:quick`, then `npx vitest run tests/golden.test.ts`. It is right only if the hashes changed for exactly the examples you meant to change.

## Adding other things

- **Examples**: add JSON to `examples/designs/` and put it in a category in `CATEGORIES` in `src/app/examples.ts`; to pair it with a specific scenario, add it to `EXAMPLE_SCENARIO` in `src/app/exampleScenarios.ts`.
- **Scenarios**: add JSON to `examples/scenarios/`. One that fits any design also goes into `GENERAL_SCENARIOS` in `src/app/store.ts`.
- **Scenario event kinds**: `ScenarioEvent` in `src/schema/design.ts` (a zod union), `scheduleEvents()` in `src/engine/sim.ts`, and the scenario editor `src/app/scenarioEdit.ts`.
- **Top bar**: `src/app/components/TopBar.tsx`. A new action goes into the File menu or the More menu by default (`Menu` in `src/app/components/Menu.tsx`); don't add a new text button. Exceptions (asked for by the user): the GitHub icon button (icon only, between the panel buttons and "More"; in the "More" menu on phones; hidden in embed), and the "Course" link (after "Examples" and "Practice", links to `/learn/` in the same tab; in the "More" menu on phones; hidden in embed, and the course page's iframe is an embed too). The repo URL is written only in `REPO` in `src/repo.ts`.
- **Canvas motion** (entrance, drag tilt, the flight when switching examples): `src/app/motion.ts` and `src/app/components/Canvas.tsx`. The dialog close animation: `useExit()` in `src/app/modal.ts`. Panels opening and closing: `Slide` in `src/app/components/Slide.tsx`.
- **Phone layout (940px and below, and phones on their side)**: `src/app/phone.ts`, `src/app/components/Phone.tsx` (the bottom tabs and the drawer); the rules are in section 8 of `docs/design-system.md`.
- **What search engines see** (visible without running JavaScript): `seo()` in `src/seo/plugin.ts` (a Vite plugin that runs in both `vite build` and the dev server) generates `sitemap.xml`, puts static text in the `<div id="root">` of `/` and `/learn/`, and writes one page per lesson at `/learn/<file name>/index.html` (`lessonPage()` in `src/seo/pages.ts`: title, description, canonical, og and JSON-LD for that lesson). The text is English, from `seoData()` in `src/seo/data.ts` (the first page of each lesson, and `learn`). URLs use the lesson file name (`COURSE_SLUG` in `src/learn/course.ts`); renaming a file changes its URL, and `tests/seo.test.ts` lists all 34. `robots.txt` is in `public/`; the canonical and JSON-LD of the three entry pages are written in their own HTML. The static text is styled by `.seo-static` in `src/app/index.css`.
- **Course page** (URL `/learn/`): `src/course/main.tsx`; the simulator is an iframe (`src/app/courseBridge.ts`). Each lesson's URL looks like `/learn/3-1-retry-storm/`; the old `?lesson=3.1` still opens and is replaced by the new URL (`lessonOf()`, `lessonHref()` in `src/course/route.ts`). Paths to the simulator and the intro page are computed from the course folder (`courseRoot()`), not from the current URL. Every state change between the page and the frame and its run (frame swap, ready, running, paused, done, the frame loading another design, a page change, a guess sent) goes through `runStep()` in `src/course/runState.ts`, with the state table at the top of that file; to change behaviour, change the table and `tests/course-run-state.test.ts` first. A lesson's optional fields (`Look`, `show`, `title`, `key`, `calc`, `learn`, `learnAt`, `recap`) are defined in `src/learn/lesson.ts`; how the page uses them is the pure functions in `src/course/steps.ts` (`lookOf()`, `patchFocus()`, `opensCharts()`, `nextTitle()`, `learnTicks()`). The numbers shown after a run or try are `MEASURES` in `src/course/measures.ts` (keys with a parameter use `measureOf()`). The messages between the frame and the course page (`ToCourse`, `FromCourse`) are all in `src/app/courseBridge.ts`.
- **Right panel tabs**: `src/app/components/Inspector.tsx` (the tab list and the `Tab` type); components read state from `useApp`.
- **Find limit** (web): traffic uses the current scenario's settings without its events, the target is the same as the CLI default, and k>1 is listed among the assumptions. Before it starts it checks the design and scenario, and if there are problems it lists them and does not search; otherwise it always runs the search to the end, and says it found no limit only when no step failed and no station got a request. While it searches the panel opens beside the canvas (the right panel closes first), each step shows progress at the top of the canvas and colors the cards by utilization, and at the end it marks the component that fell first. Editing the design or running the simulation cancels the search and clears the marks (a new search or "Clear" clears them too); the result is not saved as a version, and cancelling or closing ends it. File locations and implementation details are in `docs/find-limit.md`.
- **Drafts** (edits survive a reload): `src/app/drafts.ts` is the storage (format `loadsketch/drafts@1`, newest 8, pure), `src/app/session.ts` decides when to write and what to offer. A reload restores this tab's draft; a new visit only offers the last one. Embedded frames keep none, and neither does an on-call incident before its answer (its design and scenario give the cause away).
- **Adding a component with one click**: `src/app/place.ts` decides what it connects to (`callerFor()`) and where it goes (`freeSpot()`). It connects only when the answer is plain; add a case to `tests/place.test.ts` before you make it guess more.
- **Find anything (⌘K) and the shortcuts**: the entries are in `src/app/components/QuickFind.tsx` (`useItems()`), the matching in `src/app/quickFind.ts`, the keys in `src/app/App.tsx` (`useActionKeys()`) and `src/app/ui.ts` (`KEYS`). A new action in a menu gets an entry here too; what a menu, a key and an entry share is in `src/app/actions.ts`.
- **Messages on the canvas**: `src/app/components/Notice.tsx`. An error goes in the store's `error` (with `errorOf` when it is about the design or scenario, so that fixing it clears it); something that just happened goes through `notify()` in `src/app/notice.ts`, with at most one action.
- **Find a fix** (web): after a run, tries one change at a time in the simulator and ranks the results. The changes, verdicts and search are in `src/learn/fix.ts` (`candidates()`, `compareRuns()`, `searchFixes()`), the worker pool in `src/app/fixSearch.ts`, the panel in `src/app/components/FindFix.tsx`. Hidden in practice problems and in frames. A new kind of component or setting that can fix a failure needs an entry in `LEVERS` and `candidates()`. See `docs/find-fix.md`.
- **Versions and compare**: versions are kept in the browser (`src/app/versions.ts`, format `loadsketch/versions@1`); the panel is `src/app/components/Versions.tsx`. The compare view is `src/app/components/Compare.tsx` and `src/app/compare.ts`; a rerun uses one worker per version (`src/worker/compare.worker.ts`), the curves this tab has run stay in memory (`curves` in `src/app/curves.ts`, at most 8, not saved to localStorage), and a version that has curves is not rerun. The diff list is `diffDesigns()` in `src/app/designDiff.ts`; edges are paired in `pairEdges()`, which paste design uses too.
- **Paste design**: `src/app/pasteDesign.ts`. `readPasted()` says in plain words what doesn't fit the format; `keepSources()` puts back the Terraform import sources a model dropped, and marks changed values as filled in by the user (`editedSources()` in `src/app/sources.ts`). The dialog is `src/app/components/PasteDesign.tsx`.
- **Component presets**: `src/app/presets.ts` (format `loadsketch/presets@1`, kept in localStorage, can be exported and imported). Only the name, kind and params are kept. "My presets" in the component palette is in `src/app/components/Palette.tsx`; "Save as preset" is in `src/app/components/Inspector.tsx`.
- **Custom service** (kind `custom`, `CUSTOM_KIND` in `src/schema/kinds.ts`): the user fills in the name, icon, time, capacity, error rate, call pattern and price. The engine takes the same shared path as an API server. Cost is machines × the user's unit price (`src/learn/cost.ts`). Practice problems can't use it: `customUsed()` in `src/learn/constraints.ts`. A new practice judge must call it.
- **Course (example questions, challenges)**: the format is in `src/learn/lesson.ts` (`Lesson`, `Question`, `Challenge`, `Step`; the course fields are all optional). One file per lesson: `src/learn/course/<unit>-<order>-<name>.ts`, which does `export default` a `Lesson` (with `id`, `title`, `unit`, `order`, `minutes`, `wave`), loaded by `COURSE` and `COURSE_BY_ID` in `src/learn/course.ts`; unit names are `UNITS` in the same file. Shared goals, rules and helpers are in `src/learn/lessonKit.ts`. A PAIR lesson uses `extraExamples`; a question or challenge that reads another example or scenario sets its own `example` and `scenario`. A lesson without steps uses the default from `stepsOf()`. The right panel shows only `LESSONS` in `src/learn/lessons.ts` (keyed by example; three-tier is left out because most e2e tests open it). Each lesson has one test file `tests/course/<same name>.test.ts` (it runs the engine with `tests/course/run.ts`, and answers are not hard-coded numbers), counted as a slow test; `tests/course-format.test.ts` (a fast test) checks each lesson's format.
- **On-call drills**: data files are in `examples/practice/oncall/` (`NN-<id>.json`), loaded by `INCIDENTS` in `src/learn/oncall.ts`, with format checks in `src/learn/practiceData.ts`; templates are in `examples/practice/templates/`.
- **Constraint problems**: data files are in `examples/practice/constraints/` (`NN-<id>.json`), loaded by `PROBLEMS` in `src/learn/constraints.ts`.
- **Brief problems** (start from a brief and an almost empty canvas): data files are in `examples/practice/briefs/` (`NN-<id>.json`), loaded by `BRIEFS` in `src/learn/briefs.ts` (`compileNeed()` turns declarative `needs` into check functions). Each problem needs a `reference` (passes) and a `naive` (the most common first version, which fails); `tests/briefs.test.ts` runs both designs. Part speeds are given: a processing time can't be shorter than that kind's default (`floors` can say otherwise), and a hit rate can't be higher than the default; `fixed` nodes can't be changed or deleted. In a problem's scenario, events aimed at a node (down, slow…) may only target `fixed` nodes: the ids of nodes the user adds are not known in advance.
