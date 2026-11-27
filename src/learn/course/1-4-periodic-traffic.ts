// 1.4 Spikes, cron and daily cycles (periodic / daily-cycle, then cron-jitter).
// Teaches: daily wave peak vs average, synchronized cron bursts at the daily peak, cron jitter
// spreading the same requests over time, and periodic stop-the-world GC pauses in tail latency.
import { t, tx } from '../../i18n/index.ts';
import { mostMachines, onlyMachinesOf } from '../courseMachines.ts';
import type { Goal, Lesson } from '../lesson.ts';
import { errorsUnder, failShareOf, ms, p99Under, pct } from '../lessonKit.ts';

const INTRO = tx(
  'Real website traffic is never flat. It rises during busy daytime hours and falls at night in a daily (diurnal) cycle, and automated cron jobs—such as hourly syncs, billing runs, or mobile app check-ins—often fire on the exact same second.\n\nIn this design, 5 API servers with 8 slots each handle ~25 ms per request (20 ms of own work plus ~5 ms waiting on Postgres and the network), giving a ceiling of roughly 1,600 requests/s. Traffic averages 600 requests/s, cycling every 120 seconds between a 0.5× trough (300/s) and a 1.5× peak (900/s). Every 60 seconds, a scheduled cron job fires all at once for 1 second (6× traffic). In addition, each API server runs a 120 ms stop-the-world garbage collection (GC) pause every 2 seconds, staggered across instances.\n\nGuess what happens across the 4-minute run, then press Run.',
);

const apiAtMost10: Goal = {
  text: tx('At most 10 API servers'),
  check: (run) => {
    const n = mostMachines(run, 'api');
    return { ok: n > 0 && n <= 10, value: String(n) };
  },
};

const periodicTraffic: Lesson = {
  id: '1.4',
  title: tx('Spikes, cron and daily cycles'),
  unit: 1,
  order: 4,
  minutes: 20,
  wave: 2,
  example: 'periodic',
  scenario: 'daily-cycle',
  intro: INTRO,
  terms: [
    {
      term: tx('Cron job (scheduled job)'),
      plain: tx('A background or user task scheduled to run automatically on a clock, such as every minute or at the top of the hour.'),
      example: tx('Thousands of phones all ringing an alarm at exactly 9:00 AM, sending everyone through the same door at once.'),
    },
    {
      term: tx('Diurnal (daily) cycle'),
      plain: tx('The predictable rise and fall of traffic over a day between busy daytime peaks and quiet nighttime troughs.'),
      example: tx('A highway that is packed during rush hour and nearly empty at 3:00 AM.'),
    },
    {
      term: tx('Stop-the-world pause (GC pause)'),
      plain: tx('A brief freeze when a server’s memory cleaner (garbage collector) stops all request work on that instance until cleanup finishes.'),
      example: tx('A cashier closing their lane for 2 minutes to empty the cash drawer—anyone already in line waits until they reopen.'),
    },
    {
      term: tx('Cron jitter'),
      plain: tx('Staggering each scheduled task’s start time by a random offset so jobs spread out over a wider window instead of firing in the exact same second.'),
      example: tx('Telling office workers to arrive within a 10-minute window instead of everyone swiping into the elevator at 9:00:00 AM.'),
    },
  ],
  learn: [
    tx('Why daily peaks, not 24-hour averages, decide how much capacity you need'),
    tx('How synchronized cron jobs multiply onto daily peaks and overflow queues'),
    tx('How cron jitter dilutes extra arrival rate across seconds to eliminate errors'),
    tx('How stop-the-world GC pauses lift tail latency (p99) even when queue wait looks tiny'),
  ],
  learnAt: [2, 2, 5, 6],
  recap: [
    tx('Size capacity for the daily peak plus headroom, never the daily average.'),
    tx('Add cron jitter so scheduled clients stagger their start times—it dilutes peak arrival rate without needing extra servers.'),
    tx('Staggered GC pauses and least-connections load balancing soften tail latency, though in-flight requests still wait through a pause.'),
  ],
  questions: [
    {
      id: 'cron-fail',
      topic: 'capacity',
      text: tx('Over the full 4-minute run, the 5 API servers stay well under half busy on average. What share of all user requests still fail?'),
      options: [
        { id: 'none', text: tx('Almost none (under 0.5%)') },
        { id: 'some', text: tx('A few percent (0.5% to 10%)') },
        { id: 'many', text: tx('More than 10%') },
      ],
      answer: (run) => {
        const e = failShareOf(run);
        return e < 0.005 ? 'none' : e <= 0.1 ? 'some' : 'many';
      },
      measured: (run) =>
        t('{e} failed ({u} average API utilization, {p} at the peak)', {
          e: pct(failShareOf(run)),
          u: pct(run.result.nodes.api?.utilization ?? 0),
          p: pct(run.result.nodes.api?.peakUtilization ?? 0),
        }),
      calc: [
        tx('5 API servers × 8 slots = 40 slots; ~25 ms hold time per request → ~1,600 requests/s ceiling (simplified estimate)'),
        tx('Configured daily peak arrival rate: 600/s × 1.5 = 900/s (fits easily)'),
        tx('Configured cron arrival rate at the daily peak: 600/s × 1.5 × 6 = 5,400/s for 1 s → overflows the 500-slot total queue cap'),
      ],
      explain: tx(
        'Average utilization hides sharp, short bursts. Between scheduled jobs, the 5 API servers handle the 300–900/s daily cycle with room to spare.\n\nAt seconds 30 and 150, however, the cron burst (6×) lands right on top of the daily peak (1.5×), pushing the configured arrival rate to 5,400 requests/s for 1 second—more than three times the API servers’ ~1,600/s ceiling. Each server’s 100-request queue fills up immediately and rejects the rest, dropping a few percent of the whole run’s requests (see Measured above).',
      ),
      look: { panel: 'bottom' },
      explainFor: {
        none: tx('Almost no requests fail: either the burst was spread out with jitter, or the servers and queues had enough room to absorb the 1-second spike.'),
        many: tx('More than 10% fail: the system is overloaded for longer than just the brief cron seconds.'),
      },
    },
    {
      id: 'cron-jitter-p99',
      topic: 'queueing',
      scenario: 'cron-jitter',
      text: tx('Now add cron jitter: stagger each scheduled task’s start time across a 9-second random window—like telling commuters to arrive over 10 minutes instead of all at 9:00:00 AM. In the “Cron with jitter” scenario, the extra cron arrival rate spreads over 10 seconds instead of 1 second. What happens to failed requests?'),
      options: [
        { id: 'zero', text: tx('None fail (0%)') },
        { id: 'few', text: tx('Fewer fail, but still between 0.1% and 2%') },
        { id: 'same', text: tx('About the same share fail (over 2%)') },
      ],
      answer: (run) => {
        const e = failShareOf(run);
        return e === 0 ? 'zero' : e <= 0.02 ? 'few' : 'same';
      },
      measured: (run) => t('{e} failed, p99 {p}', { e: pct(failShareOf(run)), p: ms(run.result.summary.latencyMs.p99) }),
      calc: [
        tx('Without jitter: a 1 s burst at 6× adds 5× extra arrival rate for 1 s → configured cron multiplier 6×'),
        tx('With 9 s jitter: that extra arrival rate is diluted over 1 + 9 = 10 s → configured multiplier 1 + (6 − 1) × 1 ÷ 10 = 1.5×'),
        tx('Configured arrival rate at the daily peak (1.5×): 600/s × 1.5 × 1.5 = 1,350/s (below the ~1,600/s ceiling)'),
      ],
      explain: tx(
        'Cron jitter does not cut the expected total traffic—each run generates roughly the same expected volume of requests.\n\nInstead, staggering start times dilutes the extra cron arrival rate over 10 seconds, dropping the configured cron multiplier from 6× down to 1.5×. Even on top of the 1.5× daily peak, the configured arrival rate reaches only 1,350 requests/s, staying below the API servers’ ~1,600/s ceiling so queues barely grow and 0% of requests fail.',
      ),
      look: { panel: 'bottom' },
      explainFor: {
        few: tx('Fewer fail, though a few requests still hit a full queue during the peak.'),
        same: tx('About the same share fail because spreading the burst was not enough to bring traffic below the servers’ ceiling.'),
      },
    },
    {
      id: 'gc-latency',
      topic: 'queueing',
      scenario: 'cron-jitter',
      text: tx('In “Cron with jitter”, 0% of requests fail and average API queue wait stays tiny—yet each API instance still runs a 120 ms GC pause every 2 seconds (6% of the time). Where does overall p99 latency land?'),
      options: [
        { id: 'low', text: tx('Under 150 ms (close to a pause-free run)') },
        { id: 'mid', text: tx('150 to 250 ms (lifted by requests caught in a GC pause)') },
        { id: 'high', text: tx('Over 250 ms (queues are still backing up)') },
      ],
      answer: (run) => {
        const p = run.result.summary.latencyMs.p99;
        return p < 150 ? 'low' : p <= 250 ? 'mid' : 'high';
      },
      measured: (run) =>
        t('p99 {p}, average API wait {w}, Postgres peak {db}', {
          p: ms(run.result.summary.latencyMs.p99),
          w: ms(run.result.nodes.api?.waitMs ?? 0),
          db: pct(run.result.nodes.db?.peakUtilization ?? 0),
        }),
      explain: tx(
        'Each API instance runs a 120 ms stop-the-world garbage collection (GC) pause every 2 seconds (about 6% of the time). The 5 instances stagger their pauses so they do not freeze together, and least-connections load balancing steers new requests away from busy instances.\n\nHowever, any request already running on an instance when its GC pause begins stalls until the cleanup finishes. That lifts overall p99 latency above a pause-free run (compare by removing the GC pause event in an upcoming step), even when average utilization and queue wait look tiny.',
      ),
      look: { node: 'api' },
      explainFor: {
        low: tx('Without the periodic GC pauses (or with faster processing), overall p99 stays under 150 ms because nothing freezes in-flight requests.'),
        high: tx('Queues or severe slowdowns pushed overall p99 above 250 ms.'),
      },
    },
  ],
  challenges: [
    {
      id: 'periodic/survive-cron',
      title: tx('Survive the unjittered cron'),
      text: tx('You cannot change the scenario: the daily cycle and unjittered 6× cron bursts stay. Using at most 10 API servers (and without adding components, raising slots per server, or making parts faster), keep the error rate under 1% and p99 under 800 ms.'),
      goals: [
        apiAtMost10,
        errorsUnder(0.01, tx('Error rate under 1% for the whole run')),
        p99Under(800, tx('p99 of successful requests under 800 ms')),
      ],
      rules: [onlyMachinesOf('api')],
      hint: tx(
        'During the 1-second cron burst at the daily peak, traffic reaches 5,400 requests/s. Even 10 API servers (about 3,200 requests/s) cannot serve all 5,400 requests in 1 second, so a 100-request queue per server still overflows.\n\nRaise “Instances” on the API servers to 10 so they can drain a backlog quickly, and raise “Max queue” (for example to 200 or 300) so the remaining burst waits briefly instead of being rejected. Compare how much extra capacity that takes versus simply adding cron jitter!',
      ),
    },
  ],
  steps: [
    {
      kind: 'read',
      title: tx('The setup'),
      text: INTRO,
      key: tx('Averages hide sharp bursts: a 1-second cron job at the daily peak can drop requests even when average utilization is under 50%.'),
    },
    { kind: 'guess', title: tx('Guess: daily peak + cron'), questions: ['cron-fail'] },
    { kind: 'run', title: tx('Run the daily cycle'), look: { panel: 'bottom' }, show: ['failRate', 'p99', 'busiest', 'rejected'] },
    {
      kind: 'try',
      title: tx('Try a bigger queue'),
      text: tx('Raise “Max queue” on the API servers from 100 to 500 and run again.\n\nDoes a 5× larger queue stop the failures, and what happens to p99 latency?'),
      patch: [{ node: 'api', params: { queueLimit: 500 } }],
      look: { panel: 'bottom' },
      show: ['failRate', 'p99', 'rejected'],
    },
    { kind: 'guess', title: tx('Guess: cron jitter and GC'), questions: ['cron-jitter-p99', 'gc-latency'] },
    { kind: 'run', title: tx('Run cron with jitter'), scenario: 'cron-jitter', look: { panel: 'bottom' }, show: ['failRate', 'p99', 'p50', 'busiest'] },
    {
      kind: 'try',
      title: tx('Compare without GC pauses'),
      scenario: 'cron-jitter',
      text: tx('Open the Scenario tab, delete the “Pause (GC)” event on the API server, and run again.\n\nHow much does p99 latency drop next to the previous run when the periodic 120 ms pauses are gone?'),
      look: { tab: 'scenario', panel: 'bottom' },
      show: ['p99', 'p50', 'failRate'],
    },
    {
      kind: 'try',
      title: tx('Round-robin vs least-connections'),
      scenario: 'cron-jitter',
      text: tx('Re-enable or reload “Cron with jitter”, then switch the Load Balancer’s “Distribution policy” from Least connections to Round robin and run again.\n\nWith periodic 120 ms GC pauses on the API servers, what happens to p99 latency when the load balancer stops avoiding instances that are backed up?'),
      patch: [{ node: 'lb', params: { policy: 'round_robin' } }],
      look: { node: 'lb' },
      show: ['p99', 'p50', 'busiestInstance'],
    },
    { kind: 'challenge', title: tx('Survive the unjittered cron'), challenges: ['periodic/survive-cron'] },
  ],
};

export default periodicTraffic;
