// 3.5 Serverless cold starts and connection limits (serverless-db / spike): a function scales
// environments per request (cold starts), while every environment shares the database's fixed
// connection limit. Provisioned concurrency removes cold starts without helping the DB; capping
// function concurrency protects the DB at the cost of 429 throttles; scaling DB capacity fixes it.
import { t, tx } from '../../i18n/index.ts';
import { KINDS } from '../../schema/kinds.ts';
import { type Goal, type Lesson, type Rule } from '../lesson.ts';
import { errorsUnder, p99Under, pct } from '../lessonKit.ts';
import { givenParts } from '../lessonKit2.ts';
import type { RunData } from '../metrics.ts';

const INTRO = tx(
  'Serverless functions let you run code without managing servers. When traffic arrives, the platform gives each concurrent request its own execution environment—like opening a pop-up food stall for every customer in line.\n\nIf no warm environment is free, the platform starts a new one. That startup delay is a cold start. You can also pay to keep pre-warmed environments ready from the start (provisioned concurrency) so requests skip cold starts.\n\nBecause a serverless function can spin up hundreds of environments in seconds, it can easily overwhelm a traditional database behind it. A database has a fixed connection limit: once all connections are busy, extra queries wait in a queue.\n\nIn this design, an API Gateway routes traffic to an Orders function (up to 1000 concurrent environments, 15 ms work, 400 ms cold start) backed by Postgres with 40 connections (20 ms reads, 30 ms writes). Normal traffic is 600 requests/s (90% reads, 10% writes), then triples to 1800 requests/s at second 20 for 15 seconds. Guess what happens first, then press Run.',
);

const fnNode = (run: RunData) => run.result.nodes.fn;
const dbNode = (run: RunData) => run.result.nodes.db;

/** No new components with queues/instances may be added (blocks duplicate-copy cheats). */
const noNewStations: Rule = {
  short: tx('No new components'),
  text: tx('Do not add new components to the design'),
  check: (d, original) => {
    const was = new Set(original.nodes.map((n) => n.id));
    const out: string[] = [];
    for (const n of d.nodes) {
      if (!was.has(n.id) && KINDS[n.kind]?.station) {
        out.push(t('Added a new {kind} "{name}"', { kind: t(KINDS[n.kind].label), name: n.label ?? n.id }));
      }
    }
    return out;
  },
};

const dbPeakUnder = (limit: number, text: string): Goal => ({
  text,
  check: (run) => {
    const u = dbNode(run)?.peakUtilization ?? 1;
    return { ok: u < limit, value: pct(u) };
  },
});

const lesson: Lesson = {
  id: '3.5',
  title: tx('Serverless cold starts and connection limits'),
  unit: 3,
  order: 5,
  minutes: 20,
  wave: 2,
  learn: [
    tx('Why a serverless function scales effortlessly while a database hits its connection limit'),
    tx('Why removing cold starts with provisioned concurrency does not fix a database bottleneck'),
    tx('How lowering a function’s concurrency limit protects the database at the cost of 429 throttles'),
    tx('How scaling database capacity (connections or read replicas) fixes the bottleneck without errors'),
  ],
  learnAt: [2, 3, 4, 5],
  recap: [
    tx('Serverless functions scale environments automatically, which can flood a downstream database with more concurrent queries than its connection limit allows.'),
    tx('Provisioned concurrency saves cold starts for requests that land on a pre-warmed environment, but it does not reduce database load or queueing.'),
    tx('Capping function concurrency protects the database by trading 429 throttles for low latency; scaling database connections or read replicas handles the spike without errors.'),
  ],
  terms: [
    {
      term: tx('Serverless function'),
      plain: tx('A compute service that runs each request in its own short-lived environment and scales environments up or down automatically with traffic.'),
      example: tx('Pop-up food stalls that open one booth per customer when a crowd arrives and pack up when the street empties.'),
    },
    {
      term: tx('Provisioned concurrency'),
      plain: tx('Pre-started serverless environments kept warm from the start so requests served by those warm environments skip cold starts (traffic above the provisioned pool can still trigger cold starts).'),
      example: tx('Keeping several pre-heated ovens ready before the lunch rush so early orders cook right away while any overflow still waits for a cold oven to heat up.'),
    },
    {
      term: tx('Connection limit'),
      plain: tx('The maximum number of queries a database can run at the same time before extra queries must wait in a queue.'),
      example: tx('A restaurant with 40 tables: once all 40 are taken, new diners wait in line even if more staff are outside.'),
    },
  ],
  example: 'serverless-db',
  scenario: 'spike',
  intro: INTRO,
  questions: [
    {
      id: 'db-peak',
      topic: 'capacity',
      text: tx('During the 3× spike (1800 requests/s), the Orders function can scale up to 1000 environments, while Postgres has 40 connections and averages 21 ms per query. How busy does Postgres get at the peak?'),
      options: [
        { id: 'low', text: tx('Under 50%: plenty of connections to spare') },
        { id: 'mid', text: tx('50% to 85%: busy, with room for bursts') },
        { id: 'full', text: tx('95% to 100%: connections max out and queries queue') },
      ],
      answer: (run) => {
        const u = dbNode(run)?.peakUtilization ?? 0;
        return u < 0.5 ? 'low' : u < 0.95 ? 'mid' : 'full';
      },
      measured: (run) => t('Database {p} busy at the peak (max queue {q})', { p: pct(dbNode(run)?.peakUtilization ?? 0), q: dbNode(run)?.maxQueue ?? 0 }),
      calc: [
        tx('Spike traffic: 600 × 3 = 1800 requests/s (90% reads, 10% writes)'),
        tx('Average query time: (0.9 × 20 ms) + (0.1 × 30 ms) = 21 ms'),
        tx('Little’s Law (average): 1800 × 0.021 s ≈ 38 connections out of 40 (random bursts push it to 100%)'),
      ],
      look: { node: 'db' },
      explain: tx(
        'Postgres hits 100% peak utilization during the spike. Even though 38 connections is just under 40 on average, requests arrive at random and query times vary.\n\nBecause the Orders function scales out freely, every incoming request opens a concurrent call to Postgres. Whenever more than 40 queries arrive together, the extras wait in the database queue, pushing p99 latency up.',
      ),
      explainFor: {
        low: tx('Postgres stays lightly loaded because fewer queries reach it or it has far more connections than the spike needs.'),
        mid: tx('Postgres gets busy during the spike, but enough capacity is available that queries rarely wait in line.'),
      },
    },
    {
      id: 'fn-throttles',
      topic: 'queueing',
      text: tx('Across the whole 60-second run (including the 3× spike), what share of requests does the Orders function reject (HTTP 429 throttles) because it ran out of concurrency or scaling rate?'),
      options: [
        { id: 'none', text: tx('None: the function scales fast enough to accept every request') },
        { id: 'some', text: tx('A small share (up to 10%) of the run') },
        { id: 'many', text: tx('More than 10% of the run') },
      ],
      answer: (run) => {
        const th = fnNode(run)?.function?.throttles ?? 0;
        const off = run.result.summary.offered;
        const share = off > 0 ? th / off : 0;
        return th === 0 ? 'none' : share <= 0.1 ? 'some' : 'many';
      },
      measured: (run) =>
        t('{n} requests throttled (429); {c} cold starts; peak {e} live environments', {
          n: fnNode(run)?.function?.throttles ?? 0,
          c: fnNode(run)?.function?.coldStarts ?? 0,
          e: fnNode(run)?.function?.peakEnvs ?? 0,
        }),
      look: { node: 'fn' },
      explain: tx(
        'The Orders function rejects zero requests across the run. Its concurrency limit is 1000 and its scaling rate allows 1000 new environments every 10 seconds.\n\nNotice that the peak live environment count (see Measured above) includes busy, booting, and idle-warm environments staying alive—still well below the 1000 cap. Cold starts add 400 ms to the few requests that launch a new environment, while nothing gets throttled.',
      ),
      explainFor: {
        some: tx('Some requests were throttled with 429 because the concurrency limit or scaling rate is lower than the spike needed.'),
        many: tx('Many requests were throttled with 429 because the function hit its concurrency limit or scaling rate cap.'),
      },
    },
  ],
  challenges: [
    {
      id: 'serverless-db/protect-pool',
      title: tx('Relieve the connection bottleneck'),
      text: tx('Keep the error rate under 1%, keep p99 under 165 ms, and bring Postgres peak utilization under 75% during the spike.\n\nKeep the speed settings of existing components as given, and do not add new components.'),
      goals: [
        errorsUnder(0.01, tx('Error rate under 1% for the whole run')),
        p99Under(165, tx('p99 of successful requests under 165 ms')),
        dbPeakUnder(0.75, tx('Postgres peak utilization under 75%')),
      ],
      rules: [givenParts, noNewStations],
      hint: tx(
        'Pre-warming the function with provisioned concurrency does not reduce database queries. Capping the function’s concurrency at 40 protects the database, but causes too many 429 errors.\n\nTo serve the whole spike fast without errors, scale Postgres itself: either raise “Concurrency per instance” (connections) on Postgres, or add at least 1 “Read replica count” and set “Read source” to “Round-robin primary and replica”.',
      ),
    },
  ],
  steps: [
    {
      kind: 'read',
      title: tx('Elastic functions, fixed database'),
      text: INTRO,
      key: tx('A serverless function scales environments per request, but every environment still shares one database connection limit.'),
    },
    { kind: 'guess', title: tx('Guess: the spike'), questions: ['db-peak', 'fn-throttles'] },
    { kind: 'run', title: tx('Run the spike'), look: { panel: 'bottom' }, show: ['p99', 'failRate', 'util:db'] },
    {
      kind: 'try',
      title: tx('Pre-warm with provisioned concurrency'),
      text: tx('Set “Provisioned environments” on the Orders function to 300 (enough to keep a warm environment ready for this experiment’s spike), then run again. Do cold starts drop to 0 in this run, and do Postgres peak utilization and p99 latency improve?'),
      patch: [{ node: 'fn', params: { provisioned: 300 } }],
      look: { node: 'db' },
      show: ['p99', 'failRate', 'util:db'],
    },
    {
      kind: 'try',
      title: tx('Cap function concurrency'),
      text: tx('Reset “Provisioned environments” to 0, then lower “Concurrency limit” on the Orders function from 1000 to 40 (matching the database’s 40 connections) and run again. Does the database stop queueing, and what price do users pay?'),
      patch: [{ node: 'fn', params: { provisioned: 0, maxConcurrency: 40 } }],
      look: { node: 'fn' },
      show: ['p99', 'failRate', 'util:db'],
    },
    {
      kind: 'try',
      title: tx('Scale the database side'),
      text: tx('Restore “Concurrency limit” on the Orders function to 1000. Now add 1 read replica on Postgres and set “Read source” to “Round-robin primary and replica” (so both nodes share reads), then run again. How do database utilization, p99 latency, and error rate change?'),
      patch: [
        { node: 'fn', params: { provisioned: 0, maxConcurrency: 1000 } },
        { node: 'db', params: { replicas: 1, readFrom: 'any' } },
      ],
      look: { node: 'db' },
      show: ['p99', 'failRate', 'util:db'],
    },
    { kind: 'challenge', title: tx('Challenge: relieve the pool'), challenges: ['serverless-db/protect-pool'] },
  ],
};

export default lesson;
