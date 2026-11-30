// 5.4 Dual writes and the outbox (order-outbox with the order-outbox scenario).
import { t, tx } from '../../i18n/index.ts';
import type { Lesson } from '../lesson.ts';
import { failShareOf, ms, pct } from '../lessonKit.ts';
import type { RunData } from '../metrics.ts';

const gaps = (run: RunData) => run.result.nodes.api?.dualWriteGaps ?? 0;
const retries = (run: RunData) => run.result.nodes.api?.outboxRetries ?? 0;
const queuePeak = (run: RunData) => (run.result.nodes.q as { queueDepthMax?: number } | undefined)?.queueDepthMax ?? 0;
const asyncP99 = (run: RunData) => (run.result.summary.asyncLatencyMs.count > 0 ? run.result.summary.asyncLatencyMs.p99 : Infinity);

const dualWritesOutbox: Lesson = {
  id: '5.4',
  title: tx('Dual writes and the outbox'),
  unit: 5,
  order: 4,
  minutes: 20,
  wave: 2,
  example: 'order-outbox',
  scenario: 'order-outbox',
  intro: tx('When a user places an order, the Order API must do two things: save the order in the database, and send an “order placed” message to the queue for the shipping worker.\n\nDoing those as two separate calls is a dual write. If the database write succeeds and the queue call fails, the database and shipping disagree.\n\nTraffic is 300 orders a second across 4 Order API servers. Each order writes to Postgres (~8 ms) and then sends a message to the Order events queue (~2 ms). At second 20, the queue goes down for 20 seconds (20 s to 40 s). Guess what happens, then press Run.'),
  questions: [
    {
      id: 'gaps',
      topic: 'recovery',
      text: tx('At second 20, the Order events queue goes down for 20 seconds. Over the 90-second run, how many orders are saved in the database without a matching message in the queue (dual-write gaps)?'),
      options: [
        { id: 'none', text: tx('None: 0 orders disagree') },
        { id: 'hundreds', text: tx('Hundreds of orders') },
        { id: 'thousands', text: tx('Thousands of orders') },
      ],
      answer: (run) => {
        const g = gaps(run);
        return g === 0 ? 'none' : g < 1000 ? 'hundreds' : 'thousands';
      },
      measured: (run) => t('{n} dual-write gaps ({p} user error rate)', { n: gaps(run), p: pct(failShareOf(run)) }),
      explain: tx('The Order API writes to Postgres first, which succeeds, and then tries to send to the Order events queue, which is down.\n\nFor 20 seconds at 300 orders a second, about 6,000 orders are saved in the database while the queue call fails. The user gets an error and may reorder, and shipping never hears about the saved orders.'),
      calc: [tx('Order rate: 300 orders/s'), tx('Queue outage: 20 s (second 20 to 40)'), tx('Orders saved while queue is down: 300/s × 20 s = 6,000 orders')],
      look: { node: 'api' },
      explainFor: {
        none: tx('Zero orders disagreed because the transactional outbox saved the message in the same database transaction and delivered it after the queue recovered.'),
        hundreds: tx('Some orders still disagreed because the queue call failed after the database commit for part of the run.'),
      },
    },
    {
      id: 'user-errors',
      topic: 'recovery',
      text: tx('When the Order events queue is down for 20 of the 90 seconds, what share of user checkout requests fail?'),
      options: [
        { id: 'none', text: tx('Under 1%: users do not wait on the queue') },
        { id: 'quarter', text: tx('About 20% to 30%: every order during the queue outage fails') },
        { id: 'most', text: tx('More than 50%') },
      ],
      answer: (run) => {
        const e = failShareOf(run);
        return e < 0.01 ? 'none' : e <= 0.5 ? 'quarter' : 'most';
      },
      measured: (run) => t('{p} of user requests failed', { p: pct(failShareOf(run)) }),
      explain: tx('Because the Order API calls the queue synchronously before replying to the user, every checkout during the 20-second queue outage fails.\n\nEven worse, those failed responses come after the database already committed the order—leaving users frustrated and the system inconsistent.'),
      calc: [tx('Measured window: 85 s (after 5 s warm-up)'), tx('Queue outage share: 20 s ÷ 85 s ≈ 23.5%')],
      look: { panel: 'bottom' },
      explainFor: {
        none: tx('Users saw almost no errors because the API replied as soon as the database committed, leaving queue delivery to the background outbox relay.'),
        most: tx('More than half of requests failed because something beyond the 20-second queue outage broke or saturated.'),
      },
    },
    {
      id: 'backlog',
      topic: 'queueing',
      text: tx('What happens to the backlog (messages waiting in Order events queue) in this run without an outbox?'),
      options: [
        { id: 'tiny', text: tx('It stays tiny (under 50): failed messages never enter the queue') },
        { id: 'hundreds', text: tx('Hundreds of messages pile up') },
        { id: 'thousands', text: tx('Thousands of messages pile up') },
      ],
      answer: (run) => {
        const d = queuePeak(run);
        return d < 50 ? 'tiny' : d < 1000 ? 'hundreds' : 'thousands';
      },
      measured: (run) => t('Peak queue depth: {n} messages (async p99: {p})', { n: Math.round(queuePeak(run)), p: ms(asyncP99(run)) }),
      explain: tx('Without an outbox, messages sent during the 20-second outage simply fail and are dropped—they never enter the queue.\n\nWhen the queue is healthy, the 4 shipping workers (32 slots, 30 ms per job ≈ 1,067 jobs/s) easily keep up with 300 orders/s, so the queue stays nearly empty.'),
      look: { node: 'q' },
      explainFor: {
        hundreds: tx('A moderate backlog built up while the queue caught up after recovery.'),
        thousands: tx('With the outbox on, thousands of buffered messages entered the queue together as soon as it recovered at second 40, creating a large catch-up backlog.'),
      },
    },
    {
      id: 'outbox-cost',
      topic: 'queueing',
      text: tx('Now you will turn on the transactional outbox while the queue still goes down for 20 seconds. After the queue recovers at second 40, what happens to the relay’s retry load and the queue-to-done time (async p99)?'),
      options: [
        { id: 'tiny', text: tx('Few retries (under 1,000) and fast queue-to-done p99 (under 500 ms)') },
        { id: 'moderate', text: tx('Thousands of retries, or queue-to-done p99 between 500 ms and 2,000 ms') },
        { id: 'heavy', text: tx('Tens of thousands of retries and queue-to-done p99 over 2,000 ms') },
      ],
      answer: (run) => {
        const r = retries(run);
        const p = asyncP99(run);
        return r < 1000 && p < 500 ? 'tiny' : r >= 10000 && p > 2000 ? 'heavy' : 'moderate';
      },
      measured: (run) => t('{r} outbox relay retries; queue-to-done async p99: {p}', { r: Math.round(retries(run)), p: ms(asyncP99(run)) }),
      explain: tx('With the outbox on, the Order API saves every order and its outbox row in Postgres and replies right away, eliminating dual-write gaps and user errors.\n\nThe trade-off moves to the background. While the queue is down for 20 seconds, the relay retries buffered rows every second, generating tens of thousands of failed relay attempts. When the queue returns at second 40, thousands of buffered events flood in together, pushing queue-to-done async p99 into several seconds.\n\nNote what async p99 measures in this simulator: its clock starts only when an event actually enters the queue—it does not include the time the event waited in the outbox table while the queue was down.'),
      look: { node: 'api' },
      explainFor: {
        tiny: tx('The queue stayed up or the outbox was off, so the relay did not have to retry buffered events during an outage.'),
        moderate: tx('A longer retry interval or shorter outage kept relay retries or queue catch-up delay moderate.'),
      },
    },
  ],
  // No judged challenge yet: judge()'s asyncDone() in src/learn/lesson.ts divides by q.arrivals
  // (which counts failed outbox relay calls while q is down) rather than q.ok (enqueued messages).
  // Reported to lead for a decision on updating asyncDone().
  challenges: [],
  terms: [
    {
      term: tx('Dual write'),
      plain: tx('Writing to two separate systems (such as a database and a queue) in two uncoordinated calls, where one can succeed while the other fails.'),
      example: tx('Updating your paper ledger and mailing an invoice separately: if the mail gets lost, the two records disagree.'),
    },
    {
      term: tx('Transactional outbox'),
      plain: tx('Saving an outgoing message in an outbox table inside the same database transaction as the business data so both succeed or both roll back together.'),
      example: tx('Writing a receipt and placing a copy in your desk outbox tray in one motion before leaving the room.'),
    },
    {
      term: tx('Outbox relay'),
      plain: tx('A background process that reads unsent messages from the outbox table and retries sending them to the queue until delivery succeeds.'),
      example: tx('A mail clerk who checks the outbox tray and keeps trying the post office until it reopens.'),
    },
  ],
  learn: [
    tx('Why two separate calls to a database and a queue create dual-write gaps'),
    tx('How a transactional outbox eliminates dual-write gaps and hides queue outages from users'),
    tx('Why queue recovery creates a catch-up backlog and raises async p99'),
    tx('How the outbox retry interval trades off relay load against catch-up delay'),
  ],
  learnAt: [2, 5, 5, 6],
  recap: [
    tx('Never rely on two separate network calls to keep a database and a queue in sync.'),
    tx('A transactional outbox commits the data and the event together, then uses a background relay to deliver the event at least once.'),
    tx('Users stay fast during a queue outage, while the outbox absorbs the delay and drains the backlog after recovery (remember async p99 counts only queue-to-done time, not wait time inside the outbox).'),
  ],
  steps: [
    {
      kind: 'read',
      title: tx('The dual-write trap'),
      text: tx('When a user places an order, the Order API must do two things: save the order in Postgres, and send an “order placed” message to the queue for shipping. Doing those as two separate calls is a dual write.\n\nIf the database write succeeds and the queue call fails, the database and shipping disagree. Here, 300 orders arrive every second across 4 Order API servers. Each order writes to Postgres (~8 ms), then sends to the Order events queue (~2 ms). At second 20, the queue goes down for 20 seconds. Guess what happens, then press Run.'),
      key: tx('Two separate writes to a database and a queue can leave them out of sync when one fails.'),
    },
    { kind: 'guess', title: tx('Guess: gaps, errors, backlog'), questions: ['gaps', 'user-errors', 'backlog'] },
    { kind: 'run', title: tx('Run the queue outage'), look: { panel: 'bottom' }, show: ['failRate', 'p99', 'queuePeak', 'asyncP99'] },
    {
      kind: 'read',
      title: tx('How the transactional outbox works'),
      text: tx('Instead of calling the queue during the user request, the API writes both the order and an outbox row into Postgres in one atomic transaction. Once Postgres commits, the user gets a success reply right away.\n\nA background outbox relay reads unsent rows from the outbox table and retries sending them to the queue until delivery succeeds. If the queue is down for 20 seconds, the outbox holds the messages safely and delivers them once the queue recovers.'),
      key: tx('A transactional outbox turns two separate calls into one atomic database commit plus a background relay.'),
    },
    { kind: 'guess', title: tx('Guess: outbox relay cost'), questions: ['outbox-cost'] },
    {
      kind: 'try',
      title: tx('Turn on the outbox'),
      text: tx('Set “Message after write (outbox)” on the Order API to “On (transactional outbox)” and run again.\n\nDo user errors and dual-write gaps drop to zero? Why does queue-to-done async p99 jump to several seconds even though user checkout stays fast?'),
      patch: [{ node: 'api', params: { outbox: 'on' } }],
      look: { node: 'api' },
      show: ['failRate', 'p99', 'queuePeak', 'asyncP99'],
    },
    {
      kind: 'try',
      title: tx('Slower relay retries'),
      text: tx('Keep the outbox on, and change “Outbox retry interval” on the Order API from 1000 ms to 5000 ms, then run again.\n\nRemember that async p99 starts timing only after an event enters the queue—not while it waits in the outbox. Check “Outbox resends” on the Order API card: how does a 5-second retry interval change relay load and queue-to-done async p99, and does a lower async p99 mean shipping receives orders earlier?'),
      patch: [{ node: 'api', params: { outbox: 'on', outboxRetryMs: 5000 } }],
      look: { node: 'api' },
      show: ['queuePeak', 'asyncP99', 'failRate'],
    },
    { kind: 'practice', title: tx('Practice'), items: [{ kind: 'brief', id: 'brief-notify' }, { kind: 'brief', id: 'brief-sale' }] },
  ],
};

export default dualWritesOutbox;
