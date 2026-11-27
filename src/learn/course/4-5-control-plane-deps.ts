// 4.5 Control plane and bootstrap dependencies (provisioning; extra example blind-autoscaler):
// a broken boot dependency prevents new servers from coming online during a surge, and a slow
// metrics service blinds the autoscaler when its control-plane timeout is too short.
import { t, tx } from '../../i18n/index.ts';
import { noMoreCapacity, type Goal, type Lesson } from '../lesson.ts';
import { errorsUnder, failShareOf, pct } from '../lessonKit.ts';
import type { RunData } from '../metrics.ts';

const INTRO = tx(
  'Every production system has two jobs. The data plane handles everyday user requests, like serving web pages or querying a database. The control plane manages that fleet—watching load, adding servers, and routing around failures.\n\nProblems happen when the control plane or a booting server depends on the very system that is overloaded. If a new server must call a broken service just to start up, autoscaling stalls right when traffic spikes.\n\nHere, 4 API servers handle 1200 requests/s and can autoscale up to 16 servers (checking every 5 s, 15 s boot time). Each new server fetches its config from a provisioning service at boot. At 20 s, traffic triples to 3600 requests/s while the provisioning service fails 90% of calls for 60 s. Guess how many times new API servers fail to boot, then press Run.',
);

export const bootFails = (run: RunData): number => run.result.nodes.api?.autoscale?.bootFails ?? 0;
export const blindChecks = (run: RunData): number => run.result.nodes.api?.blindChecks ?? 0;

const noBlindChecks: Goal = {
  text: tx('Autoscaler never goes blind (0 blind checks)'),
  check: (run) => {
    const b = blindChecks(run);
    return { ok: b === 0, value: t('{n} blind checks', { n: b }) };
  },
};

const lesson: Lesson = {
  id: '4.5',
  title: tx('Control plane and bootstrap dependencies'),
  unit: 4,
  order: 5,
  minutes: 20,
  wave: 2,
  learn: [
    tx('Distinguish the data plane (serving users) from the control plane (scaling and steering)'),
    tx('See how a broken bootstrap dependency traps autoscaling during a surge'),
    tx('See how a slow metrics service blinds an autoscaler through a circular dependency'),
    tx('Decouple control and boot paths so recovery works even when the cluster is overloaded'),
  ],
  learnAt: [0, 2, 6, 8],
  recap: [
    tx('Never let new servers depend on a fragile service at boot; bake configuration into the machine image.'),
    tx('A control plane that shares fate with what it controls goes blind right when you need it most.'),
    tx('Size control-plane timeouts for degraded conditions—or read metrics from an independent platform layer.'),
  ],
  terms: [
    {
      term: tx('Data plane'),
      plain: tx('The part of a system that handles everyday user requests, such as serving web pages or reading from a database.'),
      example: tx('The kitchen staff and servers cooking and delivering meals to diners.'),
    },
    {
      term: tx('Control plane'),
      plain: tx('The management layer that watches, scales, routes, and repairs the data plane, such as autoscalers and health checks.'),
      example: tx('The restaurant manager checking how busy the dining room is and calling in extra staff.'),
    },
    {
      term: tx('Bootstrap dependency'),
      plain: tx('Another service that a new server must contact while starting up before it can accept user traffic.'),
      example: tx('A new delivery driver who cannot leave the depot until the dispatch office prints their route sheet.'),
    },
    {
      term: tx('Circular dependency'),
      plain: tx('A loop where the control plane relies on the same overloaded system it is trying to fix, preventing recovery.'),
      example: tx('A fire alarm that only rings if the building’s normal power lines are still working during a fire.'),
    },
  ],
  example: 'provisioning',
  scenario: 'provisioning',
  extraExamples: ['blind-autoscaler'],
  intro: INTRO,
  questions: [
    {
      id: 'boot-fails',
      topic: 'recovery',
      look: { node: 'api' },
      text: tx('Traffic triples at 20 s while the provisioning service fails 90% of calls for 60 s. How many times do new API servers fail to boot?'),
      options: [
        { id: 'none', text: tx('0: existing servers share their config') },
        { id: 'few', text: tx('1 to 3: only the first server fails') },
        { id: 'many', text: tx('4 or more: new servers keep failing and retrying the broken provisioning service') },
      ],
      answer: (run) => {
        const n = bootFails(run);
        return n === 0 ? 'none' : n <= 3 ? 'few' : 'many';
      },
      measured: (run) => t('{n} boot failures ({p} requests failed)', { n: bootFails(run), p: pct(failShareOf(run)) }),
      calc: [
        tx('Each booting server calls the provisioning service once at the end of its 15 s boot'),
        tx('With a 90% failure rate, most boot calls fail and the server retries 15 s later'),
      ],
      explain: tx(
        'New servers fail to boot many times. Each server launched by the autoscaler waits 15 s, calls the provisioning service, and fails 90% of the time—so it stays in boot state and retries 15 s later.\n\nMeanwhile, the original 4 servers carry three times their normal traffic and fail a large share of user requests (see Measured above).',
      ),
      explainFor: {
        none: tx('Zero boot failures: either the boot connection was removed or retries masked every failure.'),
        few: tx('Only a few boot failures occurred because retries or a healthier provisioning service let most servers finish booting.'),
      },
    },
    {
      id: 'blind-checks',
      example: 'blind-autoscaler',
      scenario: 'blind-autoscaler',
      topic: 'recovery',
      look: { node: 'api' },
      text: tx('Now the API servers autoscale by asking a metrics service every 5 s over a control connection with a 1 s timeout. At 20 s, traffic triples and the metrics service becomes 100× slower (20 ms to 2000 ms) for 60 s.\n\nWhat happens to the autoscaler checks during the slowdown?'),
      options: [
        { id: 'all', text: tx('All checks succeed: control calls bypass timeouts') },
        { id: 'some', text: tx('1 to 5 checks fail before the autoscaler switches to a backup') },
        { id: 'many', text: tx('More than 5 checks go blind, skipping scaling whenever a check fails') },
      ],
      answer: (run) => {
        const b = blindChecks(run);
        return b === 0 ? 'all' : b <= 5 ? 'some' : 'many';
      },
      measured: (run) => t('{n} blind checks ({p} requests failed)', { n: blindChecks(run), p: pct(failShareOf(run)) }),
      calc: [
        tx('Metrics service slows from 20 ms to ~2000 ms on average, exceeding the 1000 ms control timeout on most checks'),
        tx('60 s outage ÷ 5 s check interval ≈ 12 checks during the slowdown'),
      ],
      explain: tx(
        'Because 2000 ms is the mean service time (varying from call to call), most 5 s checks time out at 1000 ms. Whenever a control call fails, the autoscaler goes blind and skips that scaling decision (only an occasional faster reply lets a check get through).\n\nMissing almost every check during the 60 s slowdown leaves capacity far below demand, causing the API servers to fail a large share of user traffic (see Measured above).',
      ),
      explainFor: {
        all: tx('Zero blind checks: the control timeout was long enough for slow metrics to arrive, or the control dependency was removed.'),
        some: tx('Only a few checks went blind because most metrics calls finished before the timeout.'),
      },
    },
  ],
  challenges: [
    {
      id: 'blind-autoscaler/see-metrics',
      example: 'blind-autoscaler',
      scenario: 'blind-autoscaler',
      title: tx('Keep the autoscaler seeing'),
      text: tx('Keep the autoscaler from going blind (0 blind checks) and bring the whole run’s error rate under 25%, without adding machines or faster parts.'),
      goals: [
        errorsUnder(0.25, tx('Error rate under 25% for the whole run')),
        noBlindChecks,
      ],
      rules: [noMoreCapacity],
      hint: tx(
        'The metrics service is not down—it just takes about 2 s to reply while the control connection gives up after 1 s.\n\nClick the connection from API servers to Metrics service and raise “Timeout” to 5000 ms so the autoscaler waits for the metrics and scales out.',
      ),
    },
  ],
  steps: [
    {
      kind: 'read',
      title: tx('Two kinds of work'),
      text: INTRO,
      key: tx('Keep the tools that start and steer your servers independent from the failure they must fix.'),
    },
    { kind: 'guess', title: tx('Guess: broken boot'), questions: ['boot-fails'] },
    { kind: 'run', title: tx('Run the boot storm'), show: ['failRate', 'p99', 'util:api'], look: { panel: 'bottom' } },
    {
      kind: 'try',
      title: tx('Retry at boot'),
      text: tx('What if each new server retries the provisioning service up to 5 times during boot? Set “Retries” to 5 on the connection from API servers to Provisioning service (or use the button below), then run again. Does retrying cure a 90% outage?'),
      patch: [{ edge: 'api->prov', set: { retries: 5 } }],
      show: ['failRate', 'p99', 'util:api'],
      look: { node: 'api' },
    },
    {
      kind: 'read',
      title: tx('Bake config into the image'),
      text: tx('Retries cut boot failures somewhat, but a large share of user requests still fail because the provisioning service stays 90% broken.\n\nThe real fix is removing the bootstrap dependency: bake configuration into the machine image so a new server boots in 15 s without calling another service.'),
      key: tx('A server that boots from a self-contained image can scale out even when other services are down.'),
    },
    { kind: 'guess', title: tx('Guess: blind autoscaler'), questions: ['blind-checks'] },
    {
      kind: 'run',
      title: tx('Run the blind autoscaler'),
      example: 'blind-autoscaler',
      scenario: 'blind-autoscaler',
      show: ['failRate', 'p99', 'util:api'],
      look: { panel: 'bottom' },
    },
    {
      kind: 'try',
      title: tx('Give metrics time to answer'),
      example: 'blind-autoscaler',
      scenario: 'blind-autoscaler',
      text: tx('The metrics service is not dead—it just takes about 2 s to reply while the control connection gives up after 1 s. Raise “Timeout” to 5000 ms on the connection from API servers to Metrics service (or use the button below), then run again. Can the autoscaler see its metrics and scale out?'),
      patch: [{ edge: 'api->metrics', set: { timeoutMs: 5000 } }],
      show: ['failRate', 'p99', 'util:api'],
      look: { node: 'api' },
    },
    { kind: 'challenge', title: tx('Keep the autoscaler seeing'), challenges: ['blind-autoscaler/see-metrics'] },
    { kind: 'practice', title: tx('Practice'), items: [{ kind: 'oncall', id: 'slow-dependency' }] },
  ],
};

export default lesson;
