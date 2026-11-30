// 5.3 FIFO and head-of-line blocking (fifo-poison).
import { t, tx } from '../../i18n/index.ts';
import { noMoreCapacity, type Lesson } from '../lesson.ts';
import { failUnder1, ms, pct } from '../lessonKit.ts';
import { keepParam } from '../lessonKit2.ts';
import type { RunData } from '../metrics.ts';

type QueueStats = { arrivals: number; holBlocked?: number; dlq?: number; queueDepthMax?: number };
const qStats = (run: RunData) => (run.result.nodes.q ?? { arrivals: 0 }) as QueueStats;
const holBlocked = (run: RunData) => qStats(run).holBlocked ?? 0;
const ledgerUtil = (run: RunData) => run.result.nodes.ledger?.utilization ?? 0;
const asyncP99 = (run: RunData) => (run.result.summary.asyncLatencyMs.count > 0 ? run.result.summary.asyncLatencyMs.p99 : Infinity);

const fifoHolBlocking: Lesson = {
  id: '5.3',
  title: tx('FIFO and head-of-line blocking'),
  unit: 5,
  order: 3,
  minutes: 15,
  wave: 2,
  example: 'fifo-poison',
  scenario: 'fifo-poison',
  intro: tx('Some background jobs must run in order. If a user deposits $100 and then withdraws $50, running the withdrawal first would wrongly reject it.\n\nTo preserve order, a FIFO (first in, first out) queue splits messages into message groups by key (such as account ID) and delivers at most one message per group at a time. That keeps each account in order, but creates a hidden trap: if one message gets stuck, every later message in its group waits behind it.\n\nHere, users send 200 account changes a second across 1,000 accounts (with hot accounts getting more traffic). The queue is FIFO with 8 message groups, at-least-once delivery, a 10 s (10,000 ms) visibility timeout, and 5 max receives before the DLQ. The Ledger worker has 4 machines × 8 slots (32 slots, ~5 ms per job), and 0.1% of messages (1 in 1,000) are poison messages that fail every time. Guess what happens, then press Run.'),
  questions: [
    {
      id: 'worker-busy',
      topic: 'capacity',
      text: tx('Traffic is 200 account changes a second, and the Ledger worker has 32 slots (4 machines × 8 slots, ~5 ms per job). During the run, how busy is the Ledger worker?'),
      options: [
        { id: 'idle', text: tx('Mostly idle (under 10% busy)') },
        { id: 'half', text: tx('Moderately busy (10% to 70% busy)') },
        { id: 'full', text: tx('Saturated (over 70% busy)') },
      ],
      answer: (run) => {
        const u = ledgerUtil(run);
        return u < 0.1 ? 'idle' : u <= 0.7 ? 'half' : 'full';
      },
      measured: (run) => t('Ledger worker utilization: {u}', { u: pct(ledgerUtil(run)) }),
      explain: tx('The Ledger worker has plenty of capacity. At 200 changes a second and ~5 ms per job, it needs only about 1 busy slot on average out of 32.\n\nYet the queue still piles up, because the bottleneck is not worker speed—it is waiting in line behind stuck messages.'),
      calc: [
        tx('Offered load: 200 changes/s × 0.005 s per job = 1 busy slot on average'),
        tx('Available worker slots: 4 machines × 8 slots = 32 slots'),
        tx('Estimated utilization: 1 ÷ 32 ≈ 3.1% (lower when blocked messages sit in the queue)'),
      ],
      look: { node: 'ledger' },
      explainFor: {
        half: tx('The worker is busier than 10%, meaning something is keeping its slots occupied longer than 5 ms per message.'),
        full: tx('The worker is saturated because jobs are taking much longer or arriving far faster than 32 slots can handle.'),
      },
    },
    {
      id: 'async-p99',
      topic: 'queueing',
      text: tx('Only 0.1% of messages (1 in 1,000) are poison messages that fail every time. Each poison message fails 5 deliveries (1 initial try plus 4 retries) with a 10 s visibility timeout before moving to the DLQ. What happens to async p99 (queued to done)?'),
      options: [
        { id: 'fast', text: tx('Under 1 second: 99.9% of messages are healthy') },
        { id: 'seconds', text: tx('A few seconds (1 to 15 seconds)') },
        { id: 'huge', text: tx('Tens of seconds (over 15 seconds)') },
      ],
      answer: (run) => {
        const p = asyncP99(run);
        return p < 1000 ? 'fast' : p <= 15000 ? 'seconds' : 'huge';
      },
      measured: (run) => t('Async p99: {v} ({h} messages waited behind their group across the run)', { v: ms(asyncP99(run)), h: Math.round(holBlocked(run)) }),
      explain: tx('In a FIFO queue, only one message per group can run at a time. When a poison message fails its first delivery, it stays hidden for the 10 s visibility timeout and comes back up to 4 more times—5 deliveries total before moving to the DLQ.\n\nA single poison message can freeze its group for roughly 50 seconds (simplified estimate). With only 8 groups across 1,000 accounts (and popular accounts getting most of the traffic), multiple poison messages across the run stall thousands of healthy messages behind them and push async p99 even higher (see Measured above).'),
      calc: [
        tx('Single poison message lifetime (simplified estimate): 5 deliveries (1 initial + 4 retries) × 10 s visibility timeout ≈ 50 s'),
        tx('With 8 groups: each poison message blocks roughly 1/8 of accounts (or more for hot accounts)'),
        tx('Back-to-back poison hits in the same group stack wait times beyond 50 s (see Measured async p99 above)'),
      ],
      look: { node: 'q' },
      explainFor: {
        fast: tx('Async p99 stayed under 1 second because poison messages either cleared quickly or only blocked tiny, isolated groups without stalling healthy traffic.'),
        seconds: tx('Async p99 grew to several seconds because some healthy messages waited behind failing messages, though not long enough to stall the queue for tens of seconds.'),
      },
    },
  ],
  challenges: [
    {
      id: 'fifo-poison/unblock',
      title: tx('Unblock the FIFO queue'),
      text: tx('Account changes still require FIFO ordering, at-least-once delivery, and the same 0.1% poison messages—and you cannot add more worker machines or slots.\n\nKeep async p99 under 1000 ms and the error rate under 1%.'),
      goals: [
        { text: tx('Async p99 (queued to done) under 1000 ms'), check: (run) => ({ ok: asyncP99(run) < 1000, value: ms(asyncP99(run)) }) },
        failUnder1,
      ],
      rules: [
        noMoreCapacity,
        keepParam('q', 'ordering', tx('Keep FIFO ordering'), tx('The queue must stay in FIFO ordering')),
        keepParam('q', 'delivery', tx('At-least-once delivery'), tx('The queue’s delivery stays at-least-once')),
        keepParam('ledger', 'poisonRate', tx('Keep poison messages'), tx('The worker’s poison message ratio stays as it is')),
      ],
      hint: tx('Two levers work together: isolate each poison message to fewer accounts by raising “Message groups” (for example to 256), and move poison messages to the DLQ sooner by lowering “Visibility timeout” (to 2000 ms) and “Max receive count (DLQ)” (to 2).'),
    },
  ],
  terms: [
    {
      term: tx('FIFO (first in, first out)'),
      plain: tx('A queue rule that preserves arrival order; in this example’s grouped FIFO queue, order is guaranteed within each message group while different groups run in parallel.'),
      example: tx('A single-lane drive-through where cars in the same lane are served strictly in the order they pulled in.'),
    },
    {
      term: tx('Message group'),
      plain: tx('A label (such as an account ID) that groups related messages so a FIFO queue runs one at a time per group while running different groups in parallel.'),
      example: tx('Separate checkout lines for different customer groups: each line moves in order, while all lines move at the same time.'),
    },
    {
      term: tx('Head-of-line blocking'),
      plain: tx('When one stuck message at the front of a group forces every later message in that same group to wait behind it.'),
      example: tx('One customer arguing over a coupon at the front of a single-lane checkout holds up everyone behind them, even when other registers sit empty.'),
    },
  ],
  learn: [
    tx('Why a FIFO queue can pile up thousands of messages even when workers are mostly idle'),
    tx('How raising message groups shrinks the blast radius of a stuck message'),
    tx('How a shorter visibility timeout and lower max receives evict poison messages sooner'),
    tx('The trade-off between FIFO ordering and head-of-line blocking'),
  ],
  learnAt: [2, 3, 4, 5],
  recap: [
    tx('FIFO queues process one message at a time per group, so one failing message freezes its whole group (head-of-line blocking).'),
    tx('Use more message groups (ideally per account or key) to limit how many healthy messages share a line with a poison message.'),
    tx('Pair a tight visibility timeout and low max receive count so poison messages move to the DLQ quickly instead of blocking for minutes.'),
  ],
  steps: [
    {
      kind: 'read',
      title: tx('Why FIFO queues block'),
      text: tx('Some background jobs must run in order. If a user deposits $100 and then withdraws $50, running the withdrawal first would wrongly reject it.\n\nTo preserve order, a FIFO (first in, first out) queue splits messages into message groups by key (such as account ID) and delivers at most one message per group at a time. That keeps each account in order, but creates a hidden trap: if one message gets stuck, every later message in its group waits behind it.\n\nHere, users send 200 account changes a second across 1,000 accounts (with hot accounts getting more traffic). The queue is FIFO with 8 message groups, at-least-once delivery, a 10 s (10,000 ms) visibility timeout, and 5 max receives before the DLQ. The Ledger worker has 4 machines × 8 slots (32 slots, ~5 ms per job), and 0.1% of messages (1 in 1,000) are poison messages that fail every time. Guess what happens, then press Run.'),
      key: tx('In a FIFO queue, one stuck message freezes its entire message group—leaving healthy workers idle while healthy messages wait.'),
    },
    { kind: 'guess', title: tx('Guess: worker load and wait time'), questions: ['worker-busy', 'async-p99'] },
    { kind: 'run', title: tx('Run the FIFO queue'), look: { panel: 'bottom' }, show: ['asyncP99', 'queuePeak', 'dlq', 'busiest'] },
    {
      kind: 'try',
      title: tx('More message groups'),
      text: tx('Raise “Message groups” on the queue from 8 to 256 so each poison message blocks a much smaller slice of accounts, then run again.\n\nHow much do the queue peak and async p99 drop? Why is async p99 still tens of seconds?'),
      patch: [{ node: 'q', params: { groups: 256 } }],
      look: { node: 'q' },
      show: ['asyncP99', 'queuePeak', 'dlq'],
    },
    {
      kind: 'try',
      title: tx('Fail poison messages faster'),
      text: tx('Set “Message groups” back to 8, lower “Visibility timeout” to 2000 ms (2 s), and lower “Max receive count (DLQ)” to 2 so each poison message reaches the DLQ in ~4 s instead of ~50 s. Run again.\n\nHow much does async p99 drop compared with the baseline run above? Why is it still a few seconds with only 8 groups?'),
      patch: [{ node: 'q', params: { groups: 8, visibilityTimeoutMs: 2000, maxReceives: 2 } }],
      look: { node: 'q' },
      show: ['asyncP99', 'queuePeak', 'dlq'],
    },
    {
      kind: 'try',
      title: tx('Drop ordering (standard queue)'),
      text: tx('Reset “Visibility timeout” to 10000 ms and “Max receive count (DLQ)” to 5, and switch “Ordering” from FIFO to Standard (no order). Run again.\n\nWhat happens to async p99 and the queue peak now? What guarantee do you give up when you leave FIFO?'),
      patch: [{ node: 'q', params: { ordering: 'standard', groups: 8, visibilityTimeoutMs: 10000, maxReceives: 5 } }],
      look: { node: 'q' },
      show: ['asyncP99', 'queuePeak', 'dlq'],
    },
    { kind: 'challenge', title: tx('Unblock the FIFO queue'), challenges: ['fifo-poison/unblock'] },
    { kind: 'practice', title: tx('Practice'), items: [{ kind: 'brief', id: 'brief-notify' }, { kind: 'oncall', id: 'db-errors' }] },
  ],
};

export default fifoHolBlocking;
