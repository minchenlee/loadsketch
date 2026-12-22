# loadsketch

**Practice system design and on-call in your browser: a free, open-source system design simulator.**

loadsketch is a system design simulator for learning: use it to prepare for system design interviews, to learn how distributed systems behave under load, or to practice SRE on-call. Every request goes through every component, with queues, timeouts and retries, so you can see where a design queues, how latency grows and what breaks first. There are three ways in:

- **[A course](https://loadsketch.mclee.dev/learn/)** of 34 short lessons, from "how a website works" to retry storms, split brain and a Stripe incident. Most lessons ask you to guess first, then run the design so you can check.
- **On-call practice.** 8 incidents with a hidden fault. You see only the users' error rate and p99, spend points to open a component's metrics, name the component and the kind of fault, then fix the design.
- **A sandbox** with 48 examples, 16 kinds of component, and an importer for Terraform plan JSON.

**[Try it in your browser →](https://loadsketch.mclee.dev)** · [繁體中文](README.zh-TW.md) · [한국어](README.ko.md)

![A retry storm in loadsketch: after a traffic spike ends, retries keep the API servers overloaded](docs/images/retry-storm-en.gif)

## What it does

### Learn and practice

- **Course (34 lessons).** Guess, run, read why. Lessons come with small challenges, like "make the system recover within 5 seconds without adding machines".
- **On-call practice (8 incidents).** One bad instance, a slow database, GC pauses, a cache that goes down. The page says what users see; finding the cause is up to you.
- **Design briefs (6).** Start from requirements and an almost empty canvas: you choose the components and their sizes, then a run shows if the design holds. A reference design is one click away.
- **Constraint problems (3).** Meet error-rate and p99 targets inside a monthly budget and a complexity limit. Every run shows its cost at sample prices.

### Simulate

- **Discrete-event simulation.** Queues, timeouts, retries with backoff and retry budgets, circuit breakers and failures. Queueing theory values (M/G/c) are shown next to the simulated results.
- **Find limit.** Raises steady traffic step by step until the design stops meeting its SLO (`p99 <= 1000 ms`, error rate `<= 1%`), and marks what breaks first.
- **"Why it happened".** After every run, the simulator tells the story of the run in time order: overload, retries that multiply the load, failures, recovery or a stuck system.
- **Find a fix.** Runs the same scenario again with one change at a time, then ranks what fixes it, what only helps and what makes it worse, with the cost of each. When no single change is enough, it tries pairs.
- **48 examples.** Retry storm, cache stampede, gray failure, split brain, a bad config push, poison messages and more, each with a scenario and what to look at. Four come in pairs, the problem and the same system with a fix (retry storm and retry budget, for one), and a pair opens side by side.
- **Terraform import.** Turn Terraform plan JSON into a design (ECS, Lambda, RDS, Aurora, SQS, ElastiCache, CloudFront and more). The import checks capacity first, and each finding runs as a scenario.

### Also

Custom services and presets, versions you can compare (up to 4), designs as JSON with a schema, a CLI that runs the same engine, share links with no server, an Agent Skill and `llms.txt` for AI agents. The app is in English and Traditional Chinese, light and dark; the top bar and the run panel also have machine-translated Spanish and Brazilian Portuguese. The CLI and the Agent Skill have their own sections below.

The examples are simplified models. Some refer to public information about well-known services; they are not the real architecture of any company.

## Screenshots

### Course

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/site/media/course-en-dark.webp">
  <img alt="Lesson 3.1 (Retry storm) in the course: the lesson on the left, the simulator after the run on the right" src="src/site/media/course-en-light.webp">
</picture>

### A spike that ends, an outage that does not (retry storm)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/screenshot-dark.png">
  <img alt="A retry storm in loadsketch: the API servers stay overloaded after the traffic spike ends" src="docs/images/screenshot-light.png">
</picture>

### "Why it happened"

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/site/media/why-en-dark.webp">
  <img alt="After a run, the simulator tells the story of the run in time order" src="src/site/media/why-en-light.webp">
</picture>

### 48 examples

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/site/media/examples-en-dark.webp">
  <img alt="The list of examples" src="src/site/media/examples-en-light.webp">
</picture>

### On-call practice

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/site/media/oncall-en-dark.webp">
  <img alt="An on-call incident: only the error rate and p99 are visible" src="src/site/media/oncall-en-light.webp">
</picture>

### Design briefs

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/site/media/brief-en-dark.webp">
  <img alt="A design brief: requirements, limits and an almost empty canvas" src="src/site/media/brief-en-light.webp">
</picture>

### Constraint problems

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/site/media/constraints-en-dark.webp">
  <img alt="A constraint problem with a monthly budget and a complexity limit" src="src/site/media/constraints-en-light.webp">
</picture>

### Terraform import

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/site/media/terraform-en-dark.webp">
  <img alt="A design made from Terraform plan JSON, with capacity findings" src="src/site/media/terraform-en-light.webp">
</picture>

## Find the limit

Click **Find limit** in the bottom bar to see how much steady traffic a design holds before breaking:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/site/media/limit-en-dark.webp">
  <img alt="Find limit on the three-tier example: the design holds about 1280 requests per second, and the API server goes first" src="src/site/media/limit-en-light.webp">
</picture>

- **How it searches:** starts at `1 req/s` and doubles until the first failing step (plus one more step past it to check monotonicity), then bisects `4` times between the last passing rate and the first failing rate. Each step runs a warm-up (at least `30 s`, longer when autoscaled), measures at peak load (at least `120 s`), and stops new traffic to check draining (`120 s`). It keeps the current scenario's settings (read ratio, client timeout, seed) and strips scenario events (spikes, ramps, faults).
- **What you see on the canvas:** as each step completes, cards are coloured by their average busy share while the load ran (excluding the drain period). When the search ends, the canvas highlights the component that saturated or failed first.
- **Pass criteria:** front-end `p99 <= 1000 ms`, front-end error rate `<= 1%`, background queue fail rate `<= 0%` (DLQ or expired messages count as failed), and all work drained within `120 s` after traffic stops.
- **Scaling and known deviations:** high-traffic steps run scaled down (`1/k` traffic and capacity, targeting ~300,000 requests per run) and multiply counts back, listing any `k > 1` steps under assumptions. Because per-instance slots or instances shrink under scaling, queueing waits near saturation are longer than at full size (making limits conservative), and short cache TTLs read a lower hit ratio. See [docs/accuracy.md](docs/accuracy.md) for the measured checks and known deviations.

## How accurate is it?

It is a model for learning, not a capacity planning tool.

- **What you can trust:** the direction and the mechanism. Which part saturates first, how a slow dependency fills its callers, how retries multiply load, why a system stays down after the spike ends. A comparison of two designs under the same scenario is worth more than one number.
- **What is checked:** single stations are tested against queueing theory. For M/M/1 the mean latency is within 5% and the p99 within 10%; M/M/4 and M/D/1 waits are within 10% (`tests/queueing.test.ts`). The broader accuracy suite ([docs/accuracy.md](docs/accuracy.md), `tests/accuracy.test.ts`) covers 25 checks across queueing, bounded rejection, two-stage series, retries, load balancing, scaling and timeouts: 24 pass within tolerance and 1 is documented as a known deviation. Every run is deterministic for a seed, and two designs see the same traffic.
- **What it leaves out:** packets and bandwidth, memory and CPU cores, the contents of the data (it counts stale reads and lost writes, but cannot tell you if your data is correct), and the specific behaviour of real products. A "database" here is a generic database, not PostgreSQL.
- **Do not** size a production system from an absolute number in a run. Measure the real system.

The assumptions are written down in [docs/model.en.md](docs/model.en.md) (summary) and [docs/model.md](docs/model.md) (full, Chinese). If a run does not agree with a real system, a formula or a paper, please [open an issue](https://github.com/minchenlee/loadsketch/issues/new?template=sim-vs-real.yml). I do not know how far the model is from production systems, and reports are how it gets better.

## Run it locally

Requirements: Node.js 22.18 or later.

```sh
git clone https://github.com/minchenlee/loadsketch.git
cd loadsketch
npm install
npm run dev        # the simulator: http://127.0.0.1:5317/app/   the intro site: http://127.0.0.1:5317/
```

## CLI

```sh
node cli/loadsketch.ts run examples/designs/three-tier.json --scenario examples/scenarios/spike.json --lang en
node cli/loadsketch.ts run examples/designs/three-tier.json --rps 2000 --json     # the result as JSON
node cli/loadsketch.ts validate examples/designs/*.json
node cli/loadsketch.ts fmt examples/designs/three-tier.json --check
node cli/loadsketch.ts import terraform tests/import/fixtures/ecs-rds.plan.json --out design.json
```

The CLI prints Chinese by default; use `--lang en` or `LOADSKETCH_LANG=en` for English.

## Using the simulator

- Click components on the left one after another: each is connected to the one before it. Or drag one onto the canvas.
- Drag from the point on the right of a card to another card to connect them, or let go over empty space to pick a new component.
- Press **⌘K** (Ctrl+K) to find anything: components, examples, lessons, scenarios and actions. **⌘Enter** runs, **⌘D** duplicates, **⌘S** saves the design as JSON.
- Your edits stay in this browser: a reload keeps them, and the file menu lists your recent designs.
- Click a component or a connection to change its parameters on the right.
- Pick a scenario and a speed at the bottom, then press **Run**. The dots on a connection are requests: blue is a read, orange is a write, red is a failure. At 1× speed or slower you see single requests.
- **Skip to end** computes the whole run at once.
- To keep a component with its settings, select it and press **Save as preset** at the top of the right panel. It appears under **My presets** in the palette.
- **Versions** (right panel) lists your runs. To change a design with an AI, use **Paste design JSON** in the file menu.
- Panels: `⌘B` left, `⌥⌘B` right, `⌘J` bottom (Ctrl on Windows and Linux).
- URL options: `?example=three-tier&scenario=spike&speed=0.1&autorun=1&theme=dark&lang=en`.

## Use it from an AI agent

loadsketch has an Agent Skill for agents such as Claude Code. Download [the zip](https://loadsketch.mclee.dev/skills/loadsketch.zip) from **Paste design JSON** in the file menu (**Download the skill (zip)**), or from the link, and unpack it into `~/.claude/skills/`: it adds a `loadsketch` folder with two files. [`SKILL.md`](https://loadsketch.mclee.dev/skills/loadsketch/SKILL.md) holds the steps, the rules, the fields and one line per component; [`reference.md`](https://loadsketch.mclee.dev/skills/loadsketch/reference.md) holds the parameters of each component, one section each, and the agent reads only the section it needs. Then ask the agent to change a design: give it the design JSON (**Copy only the design JSON**), and paste its answer back with **Paste design JSON**. `npm run ai-guide` makes these files, `/llms.txt` and `/llms-full.txt` from the component catalog.

## Tests

```sh
npm run test:quick     # about 10 s: fast unit tests and the i18n check
npm run test:slow      # slow unit tests, including the golden test
npm run e2e            # UI tests in headless Chromium
npm run build          # type check, then bundle to dist/
```

## Project layout

| Path | What it holds |
|---|---|
| `src/schema/` | The file formats (zod), the component kinds, the design checks |
| `src/engine/` | The discrete-event simulation. No browser APIs |
| `src/learn/` | Lessons, on-call incidents, design briefs, constraint problems, cost, diagnosis |
| `src/import/terraform/` | Terraform plan JSON → design |
| `src/app/` | The simulator UI (React, React Flow). The simulation runs in a Web Worker |
| `src/site/` | The intro site. Its live panels are the simulator in an iframe (`?embed=1`) |
| `cli/` | The command line |
| `examples/` | Designs and scenarios (JSON) |
| `docs/model.md` | How the model works and what it assumes (Chinese) |
| `docs/model.en.md` | The same, as an English summary |
| `docs/design-system.md` | The look and motion rules of the UI (Chinese) |

`AGENTS.md` has the rules for changing the code, for people and for coding agents.

## Design

The UI follows [kumo](https://github.com/cloudflare/kumo), Cloudflare's open-source design system (MIT). The colour tokens and the look of the cards, buttons, inputs, badges and menus come from kumo; the components are written in this repository and do not use the kumo package. The mapping is at the top of `src/app/index.css`, and the rules are in [docs/design-system.md](docs/design-system.md).

The site runs on Cloudflare Workers static assets (`npm run deploy`).

## Contributing

### Where help matters most

Each of these issues describes one direction:

- [#4 Turn real incidents into examples](https://github.com/minchenlee/loadsketch/issues/4)
- [#5 A new learning path: caches, queues, or your topic](https://github.com/minchenlee/loadsketch/issues/5)
- [#6 Check one class of model behaviour against theory or measurements](https://github.com/minchenlee/loadsketch/issues/6)
- [#7 A new kind of component](https://github.com/minchenlee/loadsketch/issues/7)
- [#8 English is the source text](https://github.com/minchenlee/loadsketch/issues/8)
- [#9 Importer: cover the AWS services your stack uses](https://github.com/minchenlee/loadsketch/issues/9)
- [#10 Tell us where the simulation does not match reality (no code)](https://github.com/minchenlee/loadsketch/issues/10)

All open issues that need help: [`help wanted`](https://github.com/minchenlee/loadsketch/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22).

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
