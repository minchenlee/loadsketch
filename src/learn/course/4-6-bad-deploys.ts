// 4.6 Bad deploys: canary vs global push (bad-config-push / bad-config-push).
import { t, tx } from '../../i18n/index.ts';
import type { Lesson } from '../lesson.ts';
import { failShareOf, pct } from '../lessonKit.ts';
import type { RunData } from '../metrics.ts';

const INTRO = tx(
  'Many of the largest internet outages do not come from traffic spikes or hardware failures—they come from a routine deploy. Pushing a bad config or buggy code to every server at the same time (a global push) breaks the entire site in seconds, like changing every chef’s recipe in a restaurant at once without tasting the first plate.\n\nTo stay safe, teams use a canary deploy: update a small slice of servers first, watch real traffic, and use automatic rollback to revert if errors cross a threshold. That limits the blast radius to one small wave.\n\nHere, users pass through 4 API gateways, a load balancer, and 8 API servers backed by a database at 500 requests/s over 90 seconds (the first 5 seconds are warmup, leaving 85 measured seconds). At second 20, the scenario pushes a bad config (60% error rate) in 1 wave to every gateway and API server at once—12 instances total—with no automatic rollback. Guess what happens, then press Run.',
);

const globalBadDeploys: Lesson = {
  id: '4.6',
  title: tx('Bad deploys: canary vs global push'),
  unit: 4,
  order: 6,
  minutes: 20,
  wave: 2,
  example: 'bad-config-push',
  scenario: 'bad-config-push',
  intro: INTRO,
  terms: [
    {
      term: tx('Global push (big-bang deploy)'),
      plain: tx('Pushing a new code or config change to every server at the same time in a single wave.'),
      example: tx('Updating every cash register in a store chain at once without testing one register first.'),
    },
    {
      term: tx('Canary deploy (staged rollout)'),
      plain: tx('Rolling out a change to a small slice of servers first, watching real traffic, and advancing only if it stays healthy.'),
      example: tx('Letting one chef cook a new recipe for a few tables before changing the whole kitchen.'),
    },
    {
      term: tx('Blast radius'),
      plain: tx('The share of users, requests, or servers affected when a change goes wrong.'),
      example: tx('A spill at one kitchen station versus a fire that shuts down the whole restaurant.'),
    },
    {
      term: tx('Automatic rollback'),
      plain: tx('Reverting a new version to the previous healthy one when a wave’s watch window ends with its error rate above the set threshold.'),
      example: tx('Reviewing feedback at the end of a 10-minute tasting window for the first few tables and pulling the dish before serving the rest of the dining room.'),
    },
  ],
  questions: [
    {
      id: 'global-fail',
      topic: 'other',
      text: tx('At second 20, the bad config (60% error rate) hits every API gateway and every API server at once for the remaining 70 seconds of the 85-second measured run. Each request passes through both an API gateway and an API server. Roughly what share of all requests in the run fail?'),
      options: [
        { id: 'low', text: tx('Under 25%') },
        { id: 'half', text: tx('25% to 55%') },
        { id: 'most', text: tx('55% to 80%') },
        { id: 'all', text: tx('More than 80%') },
      ],
      answer: (run: RunData) => {
        const e = failShareOf(run);
        return e < 0.25 ? 'low' : e < 0.55 ? 'half' : e <= 0.8 ? 'most' : 'all';
      },
      measured: (run: RunData) => t('{p} of all requests failed', { p: pct(failShareOf(run)) }),
      explain: tx('When the deploy event omits a specific target component, it updates every API gateway, API server, and worker at once—all 12 instances here—and leaves them on the bad version because there is no automatic rollback.\n\nWhile the bad config is live (70 of the 85 measured seconds), a request must survive both the gateway (40% pass) and the API server (40% pass). Only 0.40 × 0.40 = 16% succeed, so 84% fail during those 70 seconds—pulling the whole-run failure share up sharply (see Measured above).'),
      calc: [
        tx('Healthy before deploy (t = 5 to 20 s): 15 of 85 measured seconds'),
        tx('Bad config live (t = 20 to 90 s): 70 of 85 s ≈ 82.4% of the measured run'),
        tx('Surviving both hops: 0.40 × 0.40 = 0.16 (so 84% fail while bad)'),
        tx('Whole-run failure share (simplified estimate): 82.4% × 84% ≈ 69.2%'),
      ],
      look: { panel: 'bottom' },
      explainFor: {
        low: tx('Few requests failed because the deploy was staged in waves and rolled back automatically before reaching the whole fleet.'),
        half: tx('Fewer requests failed than in a full global push—for example, staging across waves delayed the full outage, or retries masked some errors on one hop.'),
        all: tx('More than 80% failed because nearly the entire run was affected or another bottleneck added failures on top of the bad deploy.'),
      },
    },
    {
      id: 'canary-errors',
      topic: 'recovery',
      text: tx('Now suppose you switch the deploy from 1 wave to 5 waves (10 s watch per wave) with a 5% automatic rollback threshold. Compared with the 1-wave global push, what share of all requests fail across the whole run?'),
      options: [
        { id: 'tiny', text: tx('Under 5%: more than 10× fewer total failed requests than a 1-wave global push') },
        { id: 'mid', text: tx('5% to 35%: much lower than a 1-wave global push, though still substantial') },
        { id: 'high', text: tx('Over 35%: close to a 1-wave global push') },
      ],
      answer: (run: RunData) => {
        const e = failShareOf(run);
        return e < 0.05 ? 'tiny' : e <= 0.35 ? 'mid' : 'high';
      },
      measured: (run: RunData) =>
        t('{p} of all requests failed ({n} failed requests)', {
          p: pct(failShareOf(run)),
          n: Math.round(run.result.summary.offered - run.result.summary.ok),
        }),
      calc: [
        tx('1-wave global push: all 12 instances fail for 70 s → ~70% of all requests fail'),
        tx('5-wave canary + 5% rollback: wave 1 updates only 1 of 4 gateways and 2 of 8 API servers for 10 s before rolling back'),
        tx('Only requests hitting those wave-1 instances during that 10 s window fail (a few percent overall—over 10× fewer failures)'),
      ],
      explain: tx('With 5 waves and a 5% rollback threshold, wave 1 updates only a small slice of the fleet (1 of 4 gateways and 2 of 8 API servers) and runs for one 10-second watch window before rolling back.\n\nInstead of breaking all 12 instances for 70 seconds, only a fraction of traffic during those 10 seconds sees errors—cutting total failed requests by more than an order of magnitude (see Measured above).'),
      look: { panel: 'bottom' },
      explainFor: {
        mid: tx('A moderate share failed because the canary exposed more waves or waited longer before rolling back.'),
        high: tx('Over 35% failed because the deploy still rolled out widely without rolling back after wave 1.'),
      },
    },
    {
      id: 'rollback-time',
      topic: 'recovery',
      text: tx('The bad deploy starts at second 20 with 5 waves, 10 s of “Watch per wave”, and a 5% automatic rollback threshold. When does automatic rollback revert wave 1?'),
      options: [
        { id: 'immediate', text: tx('Immediately around second 20–21, as soon as errors cross 5%') },
        { id: 'wave_end', text: tx('At second 30, when wave 1’s 10-second watch window ends') },
        { id: 'never', text: tx('It does not roll back before the run ends') },
      ],
      answer: (run: RunData) => {
        const rb = run.result.timeline.find((e) => e.type === 'rollback');
        if (!rb) return 'never';
        const ev = run.scenario.events?.find((e) => e.type === 'rollout');
        const start = ev && ev.type === 'rollout' ? ev.atS : 20;
        return rb.t < start + 5 ? 'immediate' : 'wave_end';
      },
      measured: (run: RunData) => {
        const rb = run.result.timeline.find((e) => e.type === 'rollback');
        return rb ? t('Automatic rollback fired at {s} s', { s: rb.t }) : t('No automatic rollback occurred');
      },
      calc: [
        tx('Deploy start (atS): 20 s'),
        tx('Wave 1 watch window (waveS): 10 s'),
        tx('Threshold check and rollback time: 20 s + 10 s = 30 s'),
      ],
      explain: tx('In this simulator, automatic rollback evaluates the updated instances’ error rate at the end of each wave’s watch window—not instantaneously mid-wave.\n\nBecause wave 1 starts at second 20 and watches for 10 seconds, the check runs at second 30 (20 + 10), sees the error rate far above 5%, reverts wave 1, and halts the remaining waves.'),
      look: { panel: 'bottom' },
      explainFor: {
        immediate: tx('Rollback fired almost immediately because the watch window was set very short.'),
        never: tx('No rollback occurred because automatic rollback threshold was left blank or errors stayed below the threshold.'),
      },
    },
  ],
  challenges: [],
  learn: [
    tx('Why a global push turns one bad change into a full-site outage'),
    tx('How multiple failing hops compound the error rate'),
    tx('How a canary deploy limits the blast radius to the first wave'),
    tx('Why automatic rollback checks at the end of each wave’s watch window—and why retries cannot fix a bad deploy'),
  ],
  learnAt: [2, 3, 5, 6],
  recap: [
    tx('A global push updates every instance at once, so a bad config breaks the whole site immediately.'),
    tx('A canary deploy updates a small first wave and watches real traffic before advancing.'),
    tx('Automatic rollback checks errors at the end of each wave’s watch window and reverts wave 1 if errors exceed the threshold—retries cannot fix a bad version.'),
  ],
  steps: [
    {
      kind: 'read',
      title: tx('The global push'),
      text: INTRO,
      key: tx('A global push hits every server at once; a canary limits the blast radius to one small wave and rolls back after that wave’s watch window.'),
    },
    { kind: 'guess', title: tx('Guess: global push'), questions: ['global-fail'] },
    { kind: 'run', title: tx('Run the global push'), look: { panel: 'bottom' }, show: ['failRate', 'p99', 'throughput'] },
    {
      kind: 'read',
      title: tx('Why two hops hurt more'),
      text: tx('Look at the charts and timeline. Without a target component, "Deploy a new version" updates every API gateway (4 instances) and every API server (8 instances) at once.\n\nBecause each request crosses both layers, a 60% error rate per layer means only 40% × 40% = 16% of requests succeed while the bad version is live (84% fail). With 1 wave and no rollback, that outage lasts all 70 seconds until the run ends.'),
      look: { node: 'gw', panel: 'bottom' },
    },
    { kind: 'guess', title: tx('Guess: 5-wave canary and rollback time'), questions: ['canary-errors', 'rollback-time'] },
    {
      kind: 'try',
      title: tx('Try a 5-wave canary with automatic rollback'),
      text: tx('Open the Scenario tab, click "Deploy a new version", change "Waves" from 1 to 5 (keep "Watch per wave" at 10 s), and set "Automatic rollback threshold" to 5%. Then press Run.\n\nCompare total failed requests against the 1-wave global push, and check the timeline: at what exact second does rollback fire?'),
      look: { tab: 'scenario', panel: 'bottom' },
      show: ['failRate', 'throughput'],
    },
    {
      kind: 'try',
      title: tx('Staging without rollback, or adding retries'),
      text: tx('First, clear "Automatic rollback threshold" while keeping 5 waves and press Run: without a threshold, wave after wave still rolls out the bad config to all 12 instances.\n\nNext, set "Waves" back to 1 and add 2 retries on the connection from the load balancer to the API servers (or use the button below) and press Run. Do retries save a global bad deploy, or do most requests still fail with higher latency?'),
      patch: [{ edge: 'lb->api', set: { retries: 2 } }],
      look: { panel: 'bottom' },
      show: ['failRate', 'p99'],
    },
  ],
};

export default globalBadDeploys;
