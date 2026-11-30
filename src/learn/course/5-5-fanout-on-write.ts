// 5.5 Fan-out on write (timeline-fanout with the timeline-fanout scenario).
import { t, tx } from '../../i18n/index.ts';
import type { Goal, Lesson } from '../lesson.ts';
import { failUnder1, ms, p99Under } from '../lessonKit.ts';
import { givenParts, keepParam, slotsAtMost } from '../lessonKit2.ts';
import { spikeEnd, type RunData } from '../metrics.ts';

const SPIKE_FROM = 20;

const windowP99 = (run: RunData, from: number, to: number) => {
  const ws = run.windows.filter((w) => w.t > from && w.t <= to && w.latency.count > 0);
  return ws.length ? Math.max(...ws.map((w) => w.latency.p99)) : 0;
};
const userRatio = (run: RunData) => {
  const before = windowP99(run, 5, SPIKE_FROM);
  return before > 0 ? windowP99(run, SPIKE_FROM, spikeEnd(run.scenario)) / before : 0;
};
const peakDepth = (run: RunData) => (run.result.nodes.fanout as { queueDepthMax?: number } | undefined)?.queueDepthMax ?? 0;
const asyncP99 = (run: RunData) => (run.result.summary.asyncLatencyMs.count > 0 ? run.result.summary.asyncLatencyMs.p99 : Infinity);
const depthOf = (run: RunData, sec: number) => (run.windows.find((w) => w.t === sec)?.nodes.fanout as { depth?: number } | undefined)?.depth ?? 0;
const drainS = (run: RunData) => {
  const end = spikeEnd(run.scenario);
  const w = run.windows.find((x) => x.t > end && depthOf(run, x.t) < 5);
  return w ? w.t - end : Infinity;
};

/** Fan-out work completes cleanly: no failed/expired messages, empty queue at end, and <=0.05% boundary gap. */
const everyMessageDone: Goal = {
  text: tx('Fan-out work completes cleanly: no failed or expired messages and at most 0.05% still in flight at the end'),
  check: (run) => {
    const q = run.result.nodes.fanout as { arrivals?: number; asyncOk?: number; asyncFail?: number; dlq?: number; queueDepthEnd?: number } | undefined;
    if (!q || !run.design.nodes.some((n) => n.id === 'fanout')) return { ok: false, value: '—' };
    const arr = q.arrivals ?? 0;
    const unfinished = Math.max(0, arr - ((q.asyncOk ?? 0) + (q.dlq ?? 0)));
    const fail = q.asyncFail ?? 0;
    const endDepth = q.queueDepthEnd ?? 0;
    const ok = arr > 0 && fail === 0 && endDepth === 0 && unfinished / arr <= 0.0005;
    return { ok, value: t('{u} unfinished ({f} failed/expired)', { u: unfinished, f: fail }) };
  },
};

const fanoutOnWrite: Lesson = {
  id: '5.5',
  title: tx('Fan-out on write'),
  unit: 5,
  order: 5,
  minutes: 15,
  wave: 2,
  example: 'timeline-fanout',
  scenario: 'timeline-fanout',
  intro: tx('When someone opens a social feed, they expect their timeline to load right away. Doing the work at read time—fetching posts from hundreds of followed accounts and merging them—would be too slow.\n\nInstead, this design uses fan-out on write. When a user posts, the Timeline API drops one message into a fan-out queue and replies right away. A background worker pool picks up the message and spends 40 ms doing the fan-out work (representing pushing that post into followers’ timelines) plus ~3 ms writing to sharded timeline storage. Reading a timeline then hits the Timeline cache (97% hit rate).\n\nNormal traffic is 1,500 requests a second: 90% reads and 10% posts (about 150 posts/s). The worker pool has 4 machines × 4 slots (16 slots total). From second 20 to 35, a big event multiplies traffic by 4 (6,000 requests/s, about 600 posts/s). Guess what happens to users and to the background queue, then press Run.'),
  terms: [
    {
      term: tx('Fan-out on write'),
      plain: tx('Pushing a new post into every follower’s prebuilt timeline when it is written, so reading a timeline is a single fast lookup.'),
      example: tx('Printing and delivering a newspaper to every subscriber’s mailbox overnight so morning readers only open their door.'),
    },
    {
      term: tx('Write amplification'),
      plain: tx('When one user write triggers many storage writes or heavy background work downstream.'),
      example: tx('One celebrity sending a single post that forces the system to update millions of follower feeds.'),
    },
    {
      term: tx('Fan-out on read'),
      plain: tx('Building a user’s timeline only when they ask to read it, by fetching and merging recent posts from accounts they follow.'),
      example: tx('Cooking a meal to order when a guest sits down instead of preparing boxes in advance.'),
    },
  ],
  questions: [
    {
      id: 'reads-stay-fast',
      topic: 'queueing',
      text: tx('During the 4× spike (6,000 requests/s), how does users’ p99 latency compare with before the spike?'),
      options: [
        { id: 'same', text: tx('About the same') },
        { id: 'double', text: tx('About twice as slow') },
        { id: 'worse', text: tx('More than three times as slow') },
      ],
      answer: (run) => {
        const r = userRatio(run);
        return r < 1.5 ? 'same' : r < 3 ? 'double' : 'worse';
      },
      measured: (run) => t('Highest p99 in one second: {a} before the spike, {b} during it', { a: ms(windowP99(run, 5, SPIKE_FROM)), b: ms(windowP99(run, SPIKE_FROM, spikeEnd(run.scenario))) }),
      explain: tx('Reads hit the Timeline cache 97% of the time, and posts only drop a ticket into the fan-out queue and reply right away.\n\nBecause the slow fan-out work sits behind the queue, users who read or post during the spike still get fast replies.'),
      look: { panel: 'bottom' },
      explainFor: {
        double: tx('Users felt the spike because a component on their synchronous path got busy.'),
        worse: tx('Users felt the spike badly because a component on their synchronous path saturated. The queue only protects work behind it.'),
      },
    },
    {
      id: 'fanout-backlog',
      topic: 'queueing',
      text: tx('At the peak of the 4× spike, how many messages are waiting in the fan-out queue?'),
      options: [
        { id: 'few', text: tx('Fewer than 100: the workers keep up') },
        { id: 'hundreds', text: tx('100 to 1,000') },
        { id: 'thousands', text: tx('More than 1,000') },
      ],
      answer: (run) => {
        const d = peakDepth(run);
        return d < 100 ? 'few' : d < 1000 ? 'hundreds' : 'thousands';
      },
      measured: (run) => t('At most {n} messages waiting', { n: Math.round(peakDepth(run)) }),
      explain: tx('Each worker job holds a slot for about 44 ms (40 ms of worker processing plus ~3 ms writing to Timeline storage and ~1 ms network round trip). With 16 slots, the worker pool finishes at most ~364 posts/s.\n\nDuring the 15-second spike, posts arrive at 600/s. That leaves ~236 extra posts every second, building a backlog of over 3,500 messages.'),
      calc: [
        tx('Hold time per post ≈ 44 ms (40 ms worker + ~3 ms DB write + ~1 ms network)'),
        tx('Worker ceiling (simplified estimate): 16 slots ÷ 0.044 s ≈ 364 posts/s'),
        tx('Spike arrivals: 6,000 × 10% = 600 posts/s'),
        tx('Backlog growth (simplified estimate): (600 − 364) posts/s × 15 s ≈ 3,540 messages'),
      ],
      look: { node: 'fanout' },
      explainFor: {
        few: tx('The backlog stayed tiny because the workers have enough slots to finish 600 posts/s as they arrive.'),
        hundreds: tx('The workers fell slightly behind during the spike, building a moderate backlog.'),
      },
    },
    {
      id: 'fanout-drain',
      topic: 'recovery',
      text: tx('After the spike ends at second 35, how long does the fan-out queue take to drain?'),
      options: [
        { id: 'fast', text: tx('Within 5 seconds') },
        { id: 'medium', text: tx('5 to 20 seconds') },
        { id: 'slow', text: tx('More than 20 seconds') },
      ],
      answer: (run) => {
        const s = drainS(run);
        return s <= 5 ? 'fast' : s <= 20 ? 'medium' : 'slow';
      },
      measured: (run) => {
        const s = drainS(run);
        return s === Infinity ? t('Still not empty at the end') : t('Empty {s} seconds after the spike', { s: Math.round(s) });
      },
      explain: tx('After second 35, posts drop back to 150/s while workers still finish ~364/s. That leaves ~214/s of spare capacity to chew through a backlog of ~3,500 messages—taking about 16–18 seconds.\n\nDuring that time, users post fine, but followers see new posts many seconds late.'),
      calc: [
        tx('Post-spike spare capacity (simplified estimate): 364 − 150 = 214 posts/s'),
        tx('Drain time (simplified estimate): 3,540 messages ÷ 214 posts/s ≈ 17 s'),
      ],
      look: { panel: 'bottom' },
      explainFor: {
        fast: tx('The queue drained quickly because the backlog was small or spare capacity was large.'),
        slow: tx('The queue took longer than 20 seconds to clear because the backlog grew large or spare capacity was small.'),
      },
    },
  ],
  challenges: [
    {
      id: 'timeline-fanout/keep-up',
      title: tx('Keep timelines fresh during the event'),
      text: tx('Across the whole run (including the 4× spike), keep background fan-out p99 under 1,500 ms so followers see posts within about a second and a half.\n\nKeep users’ p99 under 100 ms, error rate under 1%, the Timeline cache hit ratio unchanged, and use at most 28 worker slots in total (instances × concurrency).'),
      goals: [
        { text: tx('Async p99 (queued to done, whole run) under 1,500 ms'), check: (run) => ({ ok: asyncP99(run) < 1500, value: ms(asyncP99(run)) }) },
        slotsAtMost('fanout', 28, tx('Worker slots (instances × concurrency) ≤ 28'), tx('Fan-out queue')),
        p99Under(100, tx('p99 of successful requests under 100 ms')),
        failUnder1,
        everyMessageDone,
      ],
      rules: [
        givenParts,
        keepParam('tlcache', 'hitRatio', tx('Same cache hit ratio'), tx('The Timeline cache hit ratio stays at 97%')),
      ],
      hint: tx('At 600 posts/s and ~44 ms per job, keeping up needs 600 × 0.044 ≈ 26.4 slots—or 24 slots if a small ~1.4 s queue is acceptable.\n\nIncrease “Instances” or “Concurrency per instance” on the Fan-out worker to 24–28 slots total (for example, 6 or 7 instances × 4 concurrency).'),
    },
  ],
  learn: [
    tx('Why fan-out on write keeps timeline reads fast'),
    tx('How write amplification turns a post spike into a worker backlog'),
    tx('How worker capacity controls how late followers see new posts'),
    tx('How multi-shard fan-out multiplies storage writes'),
  ],
  learnAt: [0, 2, 3, 4],
  recap: [
    tx('Fan-out on write makes reads fast by pushing the work to post time behind a queue.'),
    tx('Users do not feel the spike, but an undersized worker pool delays timeline updates for seconds.'),
    tx('Size worker slots for peak post rate × job hold time, and watch out for multi-shard write amplification.'),
  ],
  steps: [
    {
      kind: 'read',
      title: tx('Why prebuild timelines'),
      text: tx('If a user follows 500 accounts, building their home feed at read time means querying 500 timelines and merging them on every page load.\n\nFan-out on write flips that trade-off. When someone posts, the API writes one message to the Fan-out queue and replies at once. A background worker pool spends 40 ms doing the fan-out work (representing pushing to followers) and writes to sharded Timeline storage. Reads hit the Timeline cache (97% hit ratio) and return in milliseconds.\n\nNormal traffic is 1,500 requests/s (10% posts = 150 posts/s), and workers have 16 slots (4 machines × 4 concurrency). From second 20 to 35, traffic jumps 4× to 600 posts/s. Guess what happens, then press Run.'),
      key: tx('Fan-out on write trades fast reads for heavy background write work when posts arrive.'),
    },
    { kind: 'guess', title: tx('Guess: reads, backlog, drain'), questions: ['reads-stay-fast', 'fanout-backlog', 'fanout-drain'] },
    { kind: 'run', title: tx('Run the big event'), look: { panel: 'bottom' }, show: ['p99', 'asyncP99', 'queuePeak', 'failRate'] },
    {
      kind: 'try',
      title: tx('Add worker instances'),
      text: tx('Increase “Instances” on the Fan-out worker from 4 to 6 (24 slots total) and run again.\n\nHow much do the queue peak and background async p99 drop? Does user p99 change?'),
      patch: [{ node: 'fanworker', params: { instances: 6 } }],
      look: { node: 'fanworker' },
      show: ['asyncP99', 'queuePeak', 'p99'],
    },
    {
      kind: 'try',
      title: tx('Fan out across all 8 shards'),
      text: tx('In the base design, each worker job sends one write to Timeline storage while its 40 ms service time models the fan-out cost. Set “Instances” back to 4 on the Fan-out worker, and set “Fan-out (copies sent at once)” to 8 on the connection from the Fan-out worker to Timeline storage.\n\nRun again: what happens to Timeline storage utilization and background async p99 when every post writes to all 8 shards?'),
      patch: [
        { node: 'fanworker', params: { instances: 4 } },
        { edge: 'fanworker->timelines', set: { fanout: 8 } },
      ],
      look: { node: 'timelines' },
      show: ['asyncP99', 'queuePeak', 'util:timelines'],
    },
    { kind: 'challenge', title: tx('Keep timelines fresh during the event'), challenges: ['timeline-fanout/keep-up'] },
    { kind: 'practice', title: tx('Practice'), items: [{ kind: 'brief', id: 'brief-notify' }, { kind: 'brief', id: 'brief-sale' }, { kind: 'oncall', id: 'traffic-spike' }] },
  ],
};

export default fanoutOnWrite;
