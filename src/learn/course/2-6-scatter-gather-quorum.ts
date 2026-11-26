// 2.6 Scatter-gather and quorum (scatter-gather / slow-shard; extra example quorum / slow-replica):
// waiting for all 16 shards amplifies tail latency when one shard slows down; a quorum of 15 cuts
// p99 by ignoring the straggler. In a 3-copy quorum store (2 of 3), waiting for 2 hides a 20x
// slower copy, while all 3 copies still execute the work.
import { t, tx } from '../../i18n/index.ts';
import { noMoreCapacity, type Lesson, type Rule } from '../lesson.ts';
import { errorsUnder, ms, p99Under } from '../lessonKit.ts';
import { keepParam } from '../lessonKit2.ts';
import type { RunData } from '../metrics.ts';

const INTRO = tx('Search engines often split an index across many shards so each machine searches a small slice of data fast. To answer one user query, the API uses scatter-gather: it sends the query to all 16 shards at once (fan-out 16) and merges the results when every shard replies.\n\nEach shard read takes 8 ms on average. When you wait for all 16 shards, though, the slowest single reply decides how long the user waits—a problem called tail latency amplification.\n\nIn this design, users send 300 search queries a second with a 40 ms internet round trip. From second 20 to 60, shard 5 becomes 10× slower. Guess what happens to overall p99 latency, then press Run.');

const p99Of = (run: RunData) => run.result.summary.latencyMs.p99;
const p50Of = (run: RunData) => run.result.summary.latencyMs.p50;

/** Average copies sent per call over an edge (1 when fan-out is off). */
export function copiesPerCall(run: RunData, edgeKey: string): number {
  const e = run.result.edges[edgeKey];
  if (!e || e.calls <= 0) return 0;
  return (e.copies ?? e.calls) / e.calls;
}

/** The Search API must still fan out to all 16 shards so the query searches the whole index. */
const keepFanout: Rule = {
  short: tx('Keep fan-out 16'),
  text: tx('The connection from Search API to Search index must keep fan-out at 16'),
  check: (d) => {
    const e = d.edges.find((x) => x.from === 'api' && x.to === 'index');
    if (!e) return [t('Removed the connection "{id}"', { id: 'api->index' })];
    const f = e.fanout ?? 0;
    return f === 16 ? [] : [t('“{id}” fan-out changed from 16 to {f}', { id: 'api->index', f })];
  },
};

const lesson: Lesson = {
  id: '2.6',
  title: tx('Scatter-gather and quorum'),
  unit: 2,
  order: 6,
  minutes: 20,
  wave: 2,
  learn: [
    tx('See why asking many shards at once amplifies tail latency'),
    tx('Cut tail latency in scatter-gather by answering with a quorum'),
    tx('Hide a slow database copy using quorum reads and writes'),
    tx('See the cost of quorum: every copy still does the work'),
  ],
  learnAt: [2, 3, 6, 7],
  recap: [
    tx('In scatter-gather, waiting for all shards means every query moves at the speed of the slowest shard.'),
    tx('Setting a quorum below the fan-out cuts tail latency by ignoring slow stragglers, trading completeness for speed.'),
    tx('Quorum reads and writes (such as 2 of 3 copies) hide a slow replica, but all copies still execute the work.'),
  ],
  terms: [
    {
      term: tx('Scatter-gather'),
      plain: tx('Sending one request to many shards or servers at the same time and combining their replies into one answer.'),
      example: tx('Asking 16 librarians to each check one aisle of books and waiting until all 16 bring back their lists.'),
    },
    {
      term: tx('Tail latency amplification'),
      plain: tx('When waiting for many parallel calls makes a request much slower because the slowest single reply sets the wait time.'),
      example: tx('A group project where nobody can turn in the report until the slowest teammate finishes their page.'),
    },
    {
      term: tx('Quorum'),
      plain: tx('The minimum number of copies that must reply before a request succeeds, allowing the system to ignore stragglers.'),
      example: tx('Asking 3 judges for a score and moving on as soon as any 2 of them hold up their cards.'),
    },
  ],
  example: 'scatter-gather',
  scenario: 'slow-shard',
  extraExamples: ['quorum'],
  intro: INTRO,
  questions: [
    {
      id: 'tail-amp',
      topic: 'queueing',
      look: { node: 'index' },
      text: tx('Only 1 of the 16 shards slows down by 10× for half of the 80-second run. What happens to the overall p99 latency?'),
      options: [
        { id: 'low', text: tx('Under 120 ms: only 1/16 of queries touch shard 5') },
        { id: 'mid', text: tx('120 to 250 ms: it adds a small bump') },
        { id: 'high', text: tx('More than 250 ms: every query waits for shard 5') },
      ],
      answer: (run) => {
        const p = p99Of(run);
        return p < 120 ? 'low' : p <= 250 ? 'mid' : 'high';
      },
      measured: (run) => t('p99 {p}, median {m}', { p: ms(p99Of(run)), m: ms(p50Of(run)) }),
      calc: [
        tx('1 shard read: 8 ms average; 10× slower = 80 ms average (much longer in the tail)'),
        tx('Fan-out 16, quorum 0 (wait for all): 100% of queries touch shard 5'),
      ],
      explain: tx('Because every search query fans out to all 16 shards and waits for all 16 replies, 100% of queries hit shard 5.\n\nEven though the other 15 shards finish in milliseconds, the API holds every request open until shard 5 replies. That tail latency amplification pushes p99 far above normal.'),
      explainFor: {
        low: tx('Overall p99 stayed low because the API answered before waiting on the slowest shard (using a quorum below 16).'),
        mid: tx('Overall p99 rose moderately because only some requests waited on the slow shard or a quorum skipped it.'),
      },
    },
    {
      id: 'quorum-work',
      example: 'quorum',
      scenario: 'slow-replica',
      topic: 'capacity',
      look: { node: 'store' },
      text: tx('Next, we open a database stored on 3 copies (1 primary and 2 replicas). Every read and write fans out to all 3 copies and answers as soon as 2 reply (quorum 2 of 3). From second 20 to 60, copy 3 becomes 20× slower.\n\nEven though the API stops waiting after 2 replies, how much work do all 3 database copies together still do compared with a single-copy query?'),
      options: [
        { id: 'one', text: tx('About 1×: only the fastest copy does the work') },
        { id: 'two', text: tx('About 2×: the 2 copies in the quorum do the work') },
        { id: 'three', text: tx('About 3×: all 3 copies still run every query') },
      ],
      answer: (run) => {
        const r = copiesPerCall(run, 'api->store');
        return r < 1.5 ? 'one' : r < 2.5 ? 'two' : 'three';
      },
      measured: (run) =>
        t('{c} copies per API call ({n} database arrivals for {m} API calls)', {
          c: copiesPerCall(run, 'api->store').toFixed(1),
          n: run.result.nodes.store?.arrivals ?? 0,
          m: run.result.edges['api->store']?.calls ?? 0,
        }),
      calc: [
        tx('Fan-out 3: each API call sends 3 copies at once (1 to each database instance)'),
        tx('Quorum 2: the API answers after 2 replies, while copy 3 still finishes its query'),
      ],
      explain: tx('Waiting for 2 of 3 replies hides the slow copy from user latency, so p99 stays near normal.\n\nHowever, the API still sends every request to all 3 copies, and the unwaited-for third copy still runs its query to completion. Quorum trades 3× database work for fast tail latency and fault tolerance.'),
      explainFor: {
        one: tx('Fan-out is off, so each API call sends only 1 copy to the database.'),
        two: tx('Only 2 copies were sent per call because fan-out was set to 2.'),
      },
    },
  ],
  challenges: [
    {
      id: 'scatter-gather/quorum',
      title: tx('Cut the tail'),
      text: tx('Keep p99 of successful requests under 120 ms and the error rate under 1%. Keep all 16 shards and fan-out 16, and add no machines or capacity.'),
      goals: [
        p99Under(120, tx('p99 of successful requests under 120 ms')),
        errorsUnder(0.01, tx('Error rate under 1% for the whole run')),
      ],
      rules: [
        noMoreCapacity,
        keepParam('index', 'shards', tx('Keep 16 shards'), tx('Search index keeps all 16 shards')),
        keepFanout,
      ],
      hint: tx('Adding database connections does not speed up shard 5, and lowering fan-out skips parts of the search index.\n\nClick the connection from Search API to Search index and set “Quorum (copies to wait for)” to 15 so the API answers without waiting for the one slow shard.'),
    },
  ],
  steps: [
    {
      kind: 'read',
      title: tx('The slowest shard wins'),
      text: INTRO,
      key: tx('When you wait for all 16 shards, every query is as slow as the slowest shard.'),
    },
    { kind: 'guess', title: tx('Guess: one slow shard'), questions: ['tail-amp'] },
    { kind: 'run', title: tx('Run the slow shard'), show: ['p99', 'p50', 'busiestInstance:index'], look: { panel: 'bottom' } },
    {
      kind: 'try',
      title: tx('Answer with 15 of 16'),
      text: tx('Select the connection from Search API to Search index and set “Quorum (copies to wait for)” to 15 (or use the button below), then run again.\n\nThe API now answers as soon as 15 of the 16 shards reply. How much does p99 drop, and what does the response give up?'),
      patch: [{ edge: 'api->index', set: { quorum: 15 } }],
      show: ['p99', 'p50', 'failRate'],
      look: { node: 'api' },
    },
    { kind: 'challenge', title: tx('Cut the tail'), challenges: ['scatter-gather/quorum'] },
    { kind: 'guess', title: tx('Guess: quorum on 3 copies'), questions: ['quorum-work'] },
    {
      kind: 'run',
      title: tx('Run quorum 2 of 3'),
      example: 'quorum',
      scenario: 'slow-replica',
      show: ['p99', 'p50', 'busiestInstance:store'],
      look: { node: 'store' },
    },
    {
      kind: 'try',
      title: tx('Wait for all 3'),
      example: 'quorum',
      scenario: 'slow-replica',
      text: tx('Set “Quorum (copies to wait for)” on the connection to the database back to 0 (wait for all 3 copies) and run again.\n\nHow high does p99 climb when the API must wait for the 20× slower copy?'),
      patch: [{ edge: 'api->store', set: { quorum: 0 } }],
      show: ['p99', 'p50', 'busiestInstance:store'],
      look: { node: 'api' },
    },
    { kind: 'practice', title: tx('Practice'), items: [{ kind: 'oncall', id: 'db-slow' }, { kind: 'oncall', id: 'slow-dependency' }] },
  ],
};

export default lesson;
