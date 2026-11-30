// 6.3 Incident replay: Stripe 2019 (saas-stripe, after Stripe's incident of 2019-07-10).
import { t, tx } from '../../i18n/index.ts';
import { noMoreCapacity, type Lesson } from '../lesson.ts';
import { errorsUnder, failShareOf, p99Under, pct } from '../lessonKit.ts';
import { clientFailShare } from '../lessonKit2.ts';
import type { RunData } from '../metrics.ts';

const stripeIncident: Lesson = {
  id: '6.3',
  title: tx('Incident replay: Stripe 2019'),
  unit: 6,
  order: 3,
  minutes: 25,
  wave: 2,
  example: 'saas-stripe',
  scenario: 'saas-stripe',
  intro: tx('Sometimes one broken piece is small—yet it drags down the whole system. On July 10, 2019, Stripe’s public incident report described two periods of severe API degradation in which most API requests failed. The first ~27-minute degradation began when a database shard could not elect a primary and stopped accepting writes (the second period arose from interactions between remediation steps and configuration).\n\nThis simplified teaching model replays that first ~27-minute phase compressed into 27 seconds. It handles 1000 requests a second: 80% from live merchant servers (critical) and 20% from test-mode scripts (batch). Requests pass through rate limiters and a 150-slot per-user concurrency limiter, then the Payment API, which calls the DocDB proxy in front of a 4-shard database.\n\nAt second 20, shard 0’s primary becomes 300× slower for 27 seconds. Because the connection from DocDB proxy to DocDB has no timeout, every request waiting on shard 0 continues holding shared in-flight slots in the DocDB proxy, the Payment API, and the 150-slot concurrency limiter—blocking traffic headed for healthy shards 1–3 too. Guess what happens, then press Run.'),
  questions: [
    {
      id: 'shard-0-impact',
      topic: 'capacity',
      text: tx('Shard 0 is 1 of 4 database shards—about 25% of writes—and it slows down 300× for 27 seconds of the 70-second measured run (80 seconds total with a 10-second warm-up). Over the measured run, what share of all requests fail?'),
      options: [
        { id: 'few', text: tx('Under 10%: only writes to shard 0 fail') },
        { id: 'some', text: tx('10% to 20%: shard 0 plus retries') },
        { id: 'many', text: tx('Over 20%: healthy shards fail too') },
      ],
      answer: (run: RunData) => {
        const e = failShareOf(run);
        return e < 0.1 ? 'few' : e <= 0.2 ? 'some' : 'many';
      },
      measured: (run: RunData) =>
        t('{p} of all requests failed ({m} for merchants, {t} for test mode)', {
          p: pct(failShareOf(run)),
          m: pct(clientFailShare(run, 'merchants')),
          t: pct(clientFailShare(run, 'testmode')),
        }),
      explain: tx('Without a timeout between DocDB proxy and DocDB, every request hitting shard 0 waits for seconds instead of failing fast.\n\nEach waiting call holds a slot in the DocDB proxy, a slot in the Payment API, and an in-flight slot in the per-user concurrency limiter. The concurrency limiter hits its 150-slot cap and rejects new requests with 429—even requests meant for healthy shards 1–3.'),
      calc: [
        tx('4 shards: shard 0 handles ~25% of writes (70% × 1/4 ≈ 17.5% of traffic)'),
        tx('No timeout on DocDB proxy → DocDB: slow shard-0 calls hold API and limiter slots'),
        tx('Concurrent request limit (150 slots) fills up and rejects healthy shards too'),
      ],
      look: { node: 'conclimit' },
      explainFor: {
        few: tx('Fewer than 10% failed because slow shard-0 calls timed out quickly and freed slots for healthy shards 1–3.'),
        some: tx('Between 10% and 20% failed: shard 0 was isolated enough to spare most healthy-shard traffic.'),
      },
    },
    {
      id: 'breaker-open',
      topic: 'recovery',
      text: tx('The design includes a circuit breaker (“Circuit breaker (card networks)”). During the shard-0 slowdown, how many times does it trip open?'),
      options: [
        { id: 'zero', text: tx('0 times: it never opens') },
        { id: 'some', text: tx('1 to 5 times') },
        { id: 'many', text: tx('More than 5 times') },
      ],
      answer: (run: RunData) => {
        const opens = run.result.nodes.cb?.circuitOpens ?? 0;
        return opens === 0 ? 'zero' : opens <= 5 ? 'some' : 'many';
      },
      measured: (run: RunData) => t('The circuit breaker opened {n} times', { n: run.result.nodes.cb?.circuitOpens ?? 0 }),
      explain: tx('The circuit breaker sits in front of the external card network, not in front of DocDB.\n\nCard networks stay completely healthy during the incident, so the breaker never trips. A circuit breaker only protects the path it guards: it cannot isolate a slow database shard on another dependency.'),
      look: { node: 'cb' },
      explainFor: {
        some: tx('The breaker opened because enough calls to the card network failed or timed out.'),
        many: tx('The breaker opened repeatedly because calls to the card network kept failing.'),
      },
    },
  ],
  challenges: [
    {
      id: 'saas-stripe/contain-shard',
      title: tx('Isolate the broken shard'),
      text: tx('Contain the shard-0 slowdown so healthy shards keep working, without adding machines.\n\nKeep live merchants’ failure rate under 10%, keep total failures under 15%, and keep p99 under 500 ms.'),
      goals: [
        {
          text: tx('Fewer than 10% of live merchant requests fail'),
          check: (run) => ({ ok: clientFailShare(run, 'merchants') < 0.1, value: pct(clientFailShare(run, 'merchants')) }),
        },
        errorsUnder(0.15, tx('Under 15% of all requests fail')),
        p99Under(500, tx('p99 of successful requests under 500 ms')),
      ],
      rules: [noMoreCapacity],
      hint: tx('Shedding test-mode traffic cannot protect live merchants when merchants themselves tie up API and concurrency-limiter slots waiting on shard 0.\n\nClick the connection from “DocDB proxy” to “DocDB” and set a short Timeout (around 100–200 ms). Requests to shard 0 will fail fast instead of holding slots needed by shards 1–3.'),
    },
  ],
  terms: [
    {
      term: tx('Concurrency limiter'),
      plain: tx('A guard that caps how many requests may be in flight at once, rejecting new ones once all slots are busy.'),
      example: tx('A bouncer counting people inside a room and asking new arrivals to wait outside until someone leaves.'),
    },
    {
      term: tx('Cascading failure'),
      plain: tx('A chain reaction where one slow or broken part ties up shared resources until healthy parts fail too.'),
      example: tx('One blocked exit lane backing up traffic across an entire highway interchange.'),
    },
    {
      term: tx('Failure isolation'),
      plain: tx('The practice of containing a fault—for example with short timeouts or bulkheads—so a broken part cannot exhaust shared resources needed by healthy parts.'),
      example: tx('Putting a breaker on each kitchen appliance so one faulty toaster trips only its own outlet instead of darkening the whole house.'),
    },
    {
      term: tx('Fault domain'),
      plain: tx('The boundary of components or traffic slices that share a resource or failure mode and can fail together.'),
      example: tx('All lights wired to the same circuit breaker: they belong to one fault domain because a single trip turns all of them off together.'),
    },
  ],
  learn: [
    tx('Why one slow database shard can cascade and take down healthy shards'),
    tx('How missing timeouts turn a local slowdown into full concurrency-limiter exhaustion'),
    tx('Why shedding non-critical traffic alone cannot save critical traffic when shared slots hang'),
    tx('How a short dependency timeout isolates a broken shard'),
  ],
  learnAt: [2, 3, 5, 6],
  recap: [
    tx('Without a timeout, a single slow shard holds API, proxy, and concurrency-limiter slots until healthy shards are rejected too.'),
    tx('A circuit breaker only guards its own downstream path; it cannot isolate an unguarded database shard.'),
    tx('Fail fast with a short dependency timeout so one broken shard cannot exhaust shared concurrency limits.'),
  ],
  steps: [
    {
      kind: 'read',
      title: tx('The incident'),
      text: tx('Most outages look big from the start. Sometimes, though, a single small shard stalls—and drags down healthy shards right beside it. That is a cascading failure.\n\nOn July 10, 2019, Stripe’s public incident report described two periods of severe API degradation in which most API requests failed; the first ~27-minute degradation started when a database shard could not elect a primary (a second period later stemmed from remediation and configuration interactions). This simplified teaching model replays that first phase compressed into 27 seconds at 1000 requests a second: 80% from live merchant servers (critical) and 20% from test-mode scripts (batch), flowing through rate limiters and a 150-slot per-user concurrency limiter to the Payment API, DocDB proxy, and a 4-shard database.'),
      key: tx('A slow shard with no timeout ties up shared slots and drags down healthy shards.'),
    },
    {
      kind: 'read',
      title: tx('The trigger: shard 0 stalls'),
      text: tx('At second 20, the primary of shard 0 becomes 300× slower for 27 seconds (standing in for a shard that cannot elect a primary). Crucially, the connection from DocDB proxy to DocDB has no timeout.\n\nEvery slow call to shard 0 stays open for seconds, holding a shared slot in the DocDB proxy, the Payment API, and the 150-slot per-user concurrency limiter. Once those shared slots fill up, the limiter rejects new requests—even those meant for healthy shards 1–3. Guess how many requests fail across the run, and whether the card-network circuit breaker opens. Then press Run.'),
      key: tx('Missing timeouts turn a single-shard stall into a system-wide outage.'),
    },
    { kind: 'guess', title: tx('Guess: blast radius'), questions: ['shard-0-impact', 'breaker-open'] },
    {
      kind: 'run',
      title: tx('Run the incident'),
      look: { panel: 'bottom' },
      show: ['failRate', 'clientFail:merchants', 'clientFail:testmode', 'util:api', 'busiestInstance:docdb'],
    },
    {
      kind: 'try',
      title: tx('Add a proxy timeout'),
      text: tx('Set “Timeout” on the connection from DocDB proxy to DocDB to 150 ms and run again.\n\nDo live merchants on healthy shards 1–3 keep succeeding now? Why do concurrency-limiter rejections almost vanish?'),
      patch: [{ edge: 'docproxy->docdb', set: { timeoutMs: 150 } }],
      look: { node: 'docproxy' },
      show: ['failRate', 'clientFail:merchants', 'p99', 'util:api'],
    },
    {
      kind: 'try',
      title: tx('Shed test mode instead'),
      text: tx('Reset the DocDB proxy → DocDB timeout to 0 ms, and lower “Max concurrent” on “Fleet usage shedding (non-critical requests)” to 5. Run again.\n\nDoes shedding test-mode traffic save live merchants when shard 0 has no timeout? Why does “Concurrent request limit (per user)” still fill up for merchants?'),
      patch: [
        { edge: 'docproxy->docdb', set: { timeoutMs: 0 } },
        { node: 'fleetshed', params: { maxConcurrent: 5 } },
      ],
      look: { node: 'fleetshed' },
      show: ['failRate', 'clientFail:merchants', 'clientFail:testmode', 'p99'],
    },
    { kind: 'challenge', title: tx('Isolate the broken shard'), challenges: ['saas-stripe/contain-shard'] },
    {
      kind: 'practice',
      title: tx('Practice'),
      items: [
        { kind: 'oncall', id: 'gray-slow' },
        { kind: 'oncall', id: 'db-slow' },
        { kind: 'constraint', id: 'spike-budget' },
      ],
    },
  ],
};

export default stripeIncident;
