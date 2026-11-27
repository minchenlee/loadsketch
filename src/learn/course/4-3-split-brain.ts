// 4.3 Failover, partitions and split brain (split-brain).
import { t, tx } from '../../i18n/index.ts';
import { noMoreCapacity, type Goal, type Lesson } from '../lesson.ts';
import { errorsUnder, failShareOf, pct } from '../lessonKit.ts';
import { keepParam, paramAtMost } from '../lessonKit2.ts';
import type { RunData } from '../metrics.ts';

const divergent = (run: RunData) => run.result.nodes.db?.divergentWrites ?? 0;
const lost = (run: RunData) => run.result.nodes.db?.lostWrites ?? 0;

const noDivergence: Goal = {
  text: tx('Zero divergent writes'),
  check: (run) => ({ ok: divergent(run) === 0, value: String(divergent(run)) }),
};

const INTRO = tx('When a primary database crashes, automatic failover promotes a read replica to take its place. But what if the primary has not crashed—the network cable between two regions is simply cut?\n\nA network partition leaves both sides running, unable to talk to each other. If the replica side thinks the primary is down and promotes a new primary while the old primary keeps taking writes, you get split brain: two primaries accepting conflicting writes at the same time.\n\nHere, users split traffic evenly between an east API and a west API (400 requests a second, 30% writes). The database primary sits in the east and its replica in the west, with automatic failover after 10 seconds and fencing turned off. From second 20 to 60, the network between east and west is cut.');

const splitBrain: Lesson = {
  id: '4.3',
  title: tx('Failover, partitions and split brain'),
  unit: 4,
  order: 3,
  minutes: 25,
  wave: 2,
  example: 'split-brain',
  scenario: 'split-brain',
  intro: INTRO,
  terms: [
    {
      term: tx('Network partition'),
      plain: tx('A break in network links that splits a system into isolated regions that can still run on their own, but cannot talk to each other.'),
      example: tx('A storm cutting the phone lines between two store branches while both stores stay open.'),
    },
    {
      term: tx('Failover'),
      plain: tx('Automatically promoting a standby replica to become the new primary when the old primary appears unreachable or down.'),
      example: tx('An assistant manager stepping in as acting manager when the main manager stops answering the phone.'),
    },
    {
      term: tx('Split brain'),
      plain: tx('A failure where two sides of a partitioned system both believe they are the primary and accept conflicting writes at the same time.'),
      example: tx('Two store branches both booking the last item in stock while the phone line between them is dead.'),
    },
    {
      term: tx('Fencing (STONITH)'),
      plain: tx('Blocking or shutting down an old primary so it cannot accept writes once a new primary takes over.'),
      example: tx('Canceling the old manager’s keycard the moment a new manager is appointed, so only one person can approve orders.'),
    },
  ],
  questions: [
    {
      id: 'split-brain-writes',
      topic: 'recovery',
      text: tx('The network between east and west breaks from second 20 to 60. After 10 seconds, the west replica promotes to primary, while the east primary keeps running with fencing off.\n\nUsers send 400 requests a second (30% writes, split evenly between east and west). Roughly how many divergent writes happen on the old east primary after west promotes?'),
      options: [
        { id: 'none', text: tx('0: east stops accepting writes on its own') },
        { id: 'hundreds', text: tx('About 600: only during the 10-second wait') },
        { id: 'thousands', text: tx('About 1,800: 30 seconds of east writes after failover') },
      ],
      answer: (run) => {
        const d = divergent(run);
        return d === 0 ? 'none' : d < 1000 ? 'hundreds' : 'thousands';
      },
      measured: (run) => t('{d} divergent writes and {l} lost writes', { d: divergent(run), l: lost(run) }),
      calc: [
        tx('East writes per second: 400/s × 30% writes × 1/2 east = 60/s'),
        tx('Split-brain window: 40 s partition − 10 s failover time = 30 s'),
        tx('Simplified estimate: 60/s × 30 s ≈ 1,800 divergent writes'),
      ],
      explain: tx('Because fencing is off, the old east primary never learns that west promoted a new primary. It keeps accepting east writes for the remaining 30 seconds of the partition.\n\nThose east writes never reach the new west primary, so the two copies diverge (see Measured above). Meanwhile, east writes committed during the first 10 seconds before failover were not replicated before west promoted, so they are lost.'),
      explainFor: {
        none: tx('Zero divergent writes happened because fencing stopped the old primary, or failover did not fire during the partition.'),
        hundreds: tx('Fewer divergent writes happened because failover waited longer, leaving a shorter split-brain window.'),
      },
      look: { node: 'db' },
    },
    {
      id: 'fencing-errors',
      topic: 'recovery',
      text: tx('Suppose you turn on "Fence the old primary" on the database. Once west promotes at second 30, the old east primary refuses writes instead of letting them diverge.\n\nAcross the measured run (85 seconds after the 5-second warm-up), what share of all requests fail now?'),
      options: [
        { id: 'low', text: tx('Under 3%: only the brief failover wait fails') },
        { id: 'mid', text: tx('3% to 12%: west wait plus 30 seconds of fenced east writes') },
        { id: 'high', text: tx('Over 12%: far more of the run fails') },
      ],
      answer: (run) => {
        const e = failShareOf(run);
        return e < 0.03 ? 'low' : e <= 0.12 ? 'mid' : 'high';
      },
      measured: (run) => t('{p} of requests failed ({d} divergent writes)', { p: pct(failShareOf(run)), d: divergent(run) }),
      calc: [
        tx('West failures (10 s failover wait): ~60 writes/s × 10 s ≈ 600'),
        tx('East write failures (30 s fenced): ~60 writes/s × 30 s ≈ 1,800'),
        tx('Simplified estimate: ~2,400 of ~34,000 measured requests (400/s × 85 s) ≈ 7%'),
      ],
      explain: tx('Fencing eliminates all divergent writes, but it cannot heal the broken network. East users still cannot reach the new west primary, so the fenced east primary rejects their writes.\n\nThis is the core CAP trade-off during a partition: choose consistency (reject writes on the isolated side to avoid data corruption) or availability (keep taking writes and deal with split brain).'),
      explainFor: {
        low: tx('Few requests failed because fencing is off, so the old primary kept accepting writes silently—creating divergent writes instead of visible errors.'),
        high: tx('Over 12% failed because another bottleneck or failure mode is dropping requests.'),
      },
      look: { node: 'db' },
    },
  ],
  challenges: [
    {
      id: 'split-brain/stop-divergence',
      title: tx('Stop the split brain'),
      text: tx('Eliminate divergent writes while keeping failed requests under 15%, automatic failover enabled, failover time at most 30 s, and no extra machines.'),
      goals: [
        noDivergence,
        errorsUnder(0.15, tx('Failed requests under 15%')),
        paramAtMost('db', 'failoverS', 30, tx('Failover time at most 30 s')),
      ],
      rules: [
        noMoreCapacity,
        keepParam('db', 'failover', tx('Keep automatic failover'), tx('Automatic failover on the database stays enabled')),
      ],
      hint: tx('Turning automatic failover off or setting failover time past the 40-second partition avoids promoting a second primary, but leaves west writes failing for the whole outage.\n\nClick the Database and turn "Fence the old primary" to "On": west promotes after 10 seconds, and the old east primary rejects writes instead of silently diverging.'),
    },
  ],
  learn: [
    tx('How a network partition triggers automatic failover on the isolated side'),
    tx('The difference between lost writes before failover and divergent writes after failover'),
    tx('How fencing stops split brain by rejecting writes on the old primary (consistency vs. availability)'),
    tx('How delaying failover behaves differently during a partition versus a true primary crash'),
  ],
  learnAt: [1, 3, 5, 6],
  recap: [
    tx('Automatic failover during a network partition creates two primaries unless the old primary is fenced.'),
    tx('Fencing trades availability on the isolated side (rejected writes) for data consistency (zero divergent writes).'),
    tx('Delaying failover reduces false failovers, but the cost differs by failure mode: during a partition the old primary keeps taking writes (so more committed writes stay on the old side and are lost on promotion), whereas during a true primary crash it extends write unavailability (while lost writes depend only on replication lag at the moment of the crash).'),
  ],
  steps: [
    {
      kind: 'read',
      title: tx('Two regions, one primary'),
      text: INTRO,
      key: tx('A network partition splits a system into working halves that cannot reach each other.'),
    },
    {
      kind: 'read',
      title: tx('When failover splits the brain'),
      text: tx('During the partition, west API servers cannot reach the east primary, so west writes time out. After 10 seconds (the failover time), the west replica assumes the primary is dead and promotes itself.\n\nWrites committed on east during those 10 seconds never reached west, so they are lost when west promotes. Worse, the old east primary is still running and keeps taking east writes for the next 30 seconds—causing divergent writes.'),
      key: tx('Automatic failover without fencing creates two primaries that both accept writes.'),
    },
    { kind: 'guess', title: tx('Guess: divergent writes'), questions: ['split-brain-writes'] },
    { kind: 'run', title: tx('Run the partition'), look: { node: 'db' }, show: ['failRate', 'timedOut', 'rejected'] },
    { kind: 'guess', title: tx('Guess: the cost of fencing'), questions: ['fencing-errors'] },
    {
      kind: 'try',
      title: tx('Turn on fencing'),
      text: tx('Turn on "Fence the old primary" on the database (or use the button below) and run again.\n\nInspect the Database card and timeline: what happened to divergent writes, and why did failed requests jump?'),
      patch: [{ node: 'db', params: { fencing: 'on' } }],
      look: { node: 'db' },
      show: ['failRate', 'rejected', 'timedOut'],
    },
    {
      kind: 'try',
      title: tx('Wait longer before failover'),
      text: tx('Reset "Fence the old primary" to "Off" and raise "Failover time" from 10 s to 30 s (or use the button below), then run again.\n\nBecause this is a partition (the east primary is still alive and taking writes), waiting 30 s lets more committed east writes pile up on the old side before west promotes—whereas if the primary had truly crashed, it would stop accepting writes immediately and waiting longer would mainly extend write unavailability. How does raising failover time to 30 s change divergent writes, lost writes, and west timeouts?'),
      patch: [{ node: 'db', params: { fencing: 'off', failoverS: 30 } }],
      look: { node: 'db' },
      show: ['failRate', 'timedOut', 'rejected'],
    },
    { kind: 'challenge', title: tx('Stop the split brain'), challenges: ['split-brain/stop-divergence'] },
  ],
};

export default splitBrain;
