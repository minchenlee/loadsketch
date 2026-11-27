// 3.4 Load shedding by priority (priority-shedding with spike).
import { t, tx } from '../../i18n/index.ts';
import { noMoreCapacity, type Goal, type Lesson } from '../lesson.ts';
import { errorsUnder, p99Under, pct } from '../lessonKit.ts';
import { clientFailShare } from '../lessonKit2.ts';
import type { RunData } from '../metrics.ts';

/** Share of all offered requests rejected by priority load shedding (`shed`). */
const shedShare = (run: RunData): number => {
  const n = run.result.summary.offered;
  return n > 0 ? (run.result.summary.fail.shed ?? 0) / n : 0;
};

const clientUnder = (client: string, limit: number, text: string): Goal => ({
  text,
  check: (run) => ({ ok: clientFailShare(run, client) < limit, value: pct(clientFailShare(run, client)) }),
});

const INTRO = tx(
  'Not every request hitting your site is worth the same. A shopper paying at checkout makes you money, while a background crawler bot can wait and try again later.\n\nWhen a sudden traffic spike pushes a server past its capacity, treating every request equally hurts everyone. Instead, you can tag each traffic source with a priority class: critical (checkout), normal (browsing), or batch (crawlers and background jobs).\n\nIn this example’s priority load shedding, when all slots on an API instance are busy, the shed threshold is enabled, and its queue reaches that fraction of its limit, the instance immediately rejects new batch requests with “shed” while letting normal and critical requests keep entering.\n\nHere, Checkout (critical), Browse (normal), and Crawler bot (batch) share 2 API servers with 10 slots each and a 300-request queue. The shed threshold is 0.2 (20% full, or 60 queued requests). From second 20 to 35, traffic triples from 600 to 1,800 requests/s. Guess who fails and who stays fast, then press Run.',
);

const loadShedding: Lesson = {
  id: '3.4',
  title: tx('Load shedding by priority'),
  unit: 3,
  order: 4,
  minutes: 15,
  wave: 2,
  example: 'priority-shedding',
  scenario: 'spike',
  intro: INTRO,
  terms: [
    {
      term: tx('Priority class (critical / normal / batch)'),
      plain: tx('A label on each kind of request that marks how important it is to protect when the system is overloaded.'),
      example: tx('Emergency patients, regular appointments, and routine paperwork at a hospital desk.'),
    },
    {
      term: tx('Shed threshold'),
      plain: tx('The queue fill level where a server starts rejecting low-priority batch requests on arrival so room remains for normal and critical traffic.'),
      example: tx('A ferry dock that stops loading cargo trucks once the waiting lane is 20% full so ambulances and cars can still board.'),
    },
    {
      term: tx('Graceful degradation'),
      plain: tx('Keeping core features fast and working under heavy load by intentionally dropping or simplifying less important work.'),
      example: tx('An online store pausing background analytics during a sale so shoppers can still check out.'),
    },
  ],
  questions: [
    {
      id: 'who-fails',
      topic: 'capacity',
      text: tx('During the 3× spike (1,800 requests/s), the API servers can handle about 1,200 requests/s. With the shed threshold at 0.2 (20% of the 300-request queue), what share of Checkout (critical) requests fail over the whole run?'),
      options: [
        { id: 'none', text: tx('Almost none fail (under 1%)') },
        { id: 'some', text: tx('Some fail (1% to 10%)') },
        { id: 'many', text: tx('Many fail (over 10%)') },
      ],
      answer: (run) => {
        const s = clientFailShare(run, 'shop');
        return s < 0.01 ? 'none' : s <= 0.1 ? 'some' : 'many';
      },
      measured: (run) => t('Checkout: {s} failed; Crawler bot: {b} failed', { s: pct(clientFailShare(run, 'shop')), b: pct(clientFailShare(run, 'bots')) }),
      explain: tx('When an API instance’s slots are all busy and its queue reaches 20% of 300 (60 requests), it rejects new batch requests on arrival. Checkout (critical) and Browse (normal) requests are never shed by this threshold—they only fail if the queue fills all the way to 300.\n\nTurning away the 600/s of bot traffic keeps Checkout and Browse right around the API’s 1,200/s capacity, so Checkout sees 0% errors.'),
      calc: [
        tx('API capacity: 2 × 10 slots ÷ ~16.7 ms ≈ 1,200 requests/s'),
        tx('3× spike: 1,800/s total (300/s Checkout + 900/s Browse + 600/s Crawler bot)'),
        tx('Simplified estimate: shedding the 600/s bot traffic leaves 1,200/s of core traffic, matching capacity'),
      ],
      look: { node: 'api' },
      explainFor: {
        some: tx('A small share of Checkout requests failed because the queue filled all the way to its cap during brief bursts.'),
        many: tx('Without priority shedding (or with a threshold too close to 1.0), the queue fills up and rejects Checkout, Browse, and Crawler bot equally.'),
      },
    },
    {
      id: 'bots-fail',
      topic: 'queueing',
      text: tx('Over the whole 60-second run (45 seconds at 600/s and 15 seconds at 1,800/s), what share of all requests are rejected by priority load shedding (“shed”)?'),
      options: [
        { id: 'few', text: tx('Under 5%') },
        { id: 'some', text: tx('5% to 25%') },
        { id: 'most', text: tx('Over 25%') },
      ],
      answer: (run) => {
        const s = shedShare(run);
        return s < 0.05 ? 'few' : s <= 0.25 ? 'some' : 'most';
      },
      measured: (run) =>
        t('{s} of all requests were shed (Crawler bot total failures: {f})', {
          s: pct(shedShare(run)),
          f: pct(clientFailShare(run, 'bots')),
        }),
      explain: tx('The simulator counts “shed” rejections across all batch traffic combined. In this design, Crawler bot is the only batch client (1/3 of all traffic).\n\nDuring the 45 calm seconds, the queue stays short so no requests are shed. During the 15-second spike, almost every bot request arrives while all slots are busy and the queue is at or above 20%, so it is rejected with “shed” right away—shedding roughly one-sixth of all requests (about half of Crawler bot’s own traffic) so shoppers stay unaffected. If priority shedding is turned off, 0% are shed—instead, queue-full rejections hit Checkout, Browse, and bots alike.'),
      calc: [
        tx('Calm 45 s: 600 requests/s × 45 s = 27,000 (none shed)'),
        tx('Spike 15 s: 1,800 requests/s × 15 s = 27,000 (~600/s batch requests shed ≈ 9,000)'),
        tx('Simplified estimate: ~9,000 of 54,000 total requests shed ≈ 17% (about half of Crawler bot’s requests)'),
      ],
      look: { node: 'bots' },
      explainFor: {
        few: tx('Under 5% of all requests were shed because priority shedding was off or started too late, spreading queue-full failures across all clients instead.'),
        most: tx('Over 25% of all requests were shed because a larger share of traffic was tagged as batch or overload lasted longer.'),
      },
    },
  ],
  challenges: [
    {
      id: 'priority-shedding/fast-checkout',
      title: tx('Fast checkout under spike'),
      text: tx('Keep Checkout errors under 0.5%, total error rate under 25%, and p99 latency under 200 ms, without adding capacity.'),
      goals: [
        clientUnder('shop', 0.005, tx('Checkout: under 0.5% fail')),
        errorsUnder(0.25, tx('Error rate under 25% for the whole run')),
        p99Under(200, tx('p99 of successful requests under 200 ms')),
      ],
      rules: [noMoreCapacity],
      hint: tx('Click the API server and look at both "Load-shedding threshold (drop batch)" and "Max queue".\n\nWith Max queue at 300, even a 20% threshold lets 60+ requests pile up in line before bots are shed, pushing p99 above 300 ms. Tightening Max queue (around 80) and lowering the shed threshold cuts the queue wait while still absorbing short bursts for Checkout.'),
    },
  ],
  learn: [
    tx('Why dropping low-priority batch traffic protects critical user requests'),
    tx('What happens when overload hits every request equally without priority shedding'),
    tx('Why starting to shed too late still leaves queues long and p99 high'),
    tx('How to tune the shed threshold and queue limit together for low tail latency'),
  ],
  learnAt: [2, 3, 4, 5],
  recap: [
    tx('Tag traffic as critical, normal, or batch so the system knows what to protect during overload.'),
    tx('A shed threshold turns away batch requests once the queue reaches that fill level, keeping critical traffic fast.'),
    tx('Pair an early shed threshold with a tight queue limit so surviving requests do not wait in a long line.'),
  ],
  steps: [
    {
      kind: 'read',
      title: tx('Not all traffic is equal'),
      text: INTRO,
      key: tx('Under overload, drop low-priority batch work early so critical user traffic stays fast.'),
    },
    { kind: 'guess', title: tx('Guess: who gets dropped'), questions: ['who-fails', 'bots-fail'] },
    {
      kind: 'run',
      title: tx('Run with priority shedding'),
      look: { panel: 'bottom' },
      show: ['clientFail:shop', 'clientFail:browse', 'clientFail:bots', 'p99', 'failRate'],
    },
    {
      kind: 'try',
      title: tx('Turn priority shedding off'),
      text: tx('Set "Load-shedding threshold (drop batch)" to 0 on the API server (or use the button below) and run again.\n\nDo Checkout and Browse still stay at 0% errors, and what happens to p99 latency?'),
      patch: [{ node: 'api', params: { shedAt: 0 } }],
      look: { node: 'api' },
      show: ['clientFail:shop', 'clientFail:browse', 'clientFail:bots', 'p99', 'failRate'],
    },
    {
      kind: 'try',
      title: tx('Shed too late'),
      text: tx('Turn priority shedding back on, but set "Load-shedding threshold (drop batch)" to 0.8 (80% of the queue) and run again.\n\nDoes Checkout still mostly survive, and what happens to p99 latency when shedding starts that late?'),
      patch: [{ node: 'api', params: { shedAt: 0.8 } }],
      look: { node: 'api' },
      show: ['clientFail:shop', 'clientFail:browse', 'clientFail:bots', 'p99', 'failRate'],
    },
    { kind: 'challenge', title: tx('Fast checkout under spike'), challenges: ['priority-shedding/fast-checkout'] },
  ],
};

export default loadShedding;
