// 2.3 Cold cache after a restart (cache-cold-restart / cache-cold-restart): when a cache
// restarts, its memory is empty (cold). The database gets flooded both during the outage and while
// the cache warms back up, saturating the read replicas and backing up Django even though average
// utilization looks moderate.
import { t, tx } from '../../i18n/index.ts';
import { noMoreCapacity, type Lesson } from '../lesson.ts';
import type { RunData } from '../metrics.ts';
import { errorsUnder, keepLru, ms, p99Under, pct } from '../lessonKit.ts';

const pg = (run: RunData) => run.result.nodes.pg;
const hitAt = (run: RunData, sec: number) => run.windows.find((w) => Math.round(w.t) === sec)?.nodes.memcache?.hitRatio ?? 0;

const INTRO = tx('A cache keeps popular data in fast memory so the database does not have to answer every read. If that cache process restarts, crashes, or gets flushed, all of its memory vanishes.\n\nWhen the cache comes back online, it starts empty — a cold cache. Even though the cache is healthy again, every read misses at first and falls back to the database until popular keys are fetched and stored again (cache warm-up).\n\nIn this design, Django uses cache-aside: it checks memcache first, and on a miss (or if memcache is unreachable) it reads from PostgreSQL and writes the value back to memcache. PostgreSQL has 1 primary (handling writes) and 2 read replicas (8 connections each, 6 ms per read) handling all reads. Users send 3,000 requests a second (95% reads). At second 25, memcache stops for 5 seconds and restarts empty at second 30. Guess what happens, then press Run.');

const lesson: Lesson = {
  id: '2.3',
  title: tx('Cold cache after a restart'),
  unit: 2,
  order: 3,
  minutes: 15,
  wave: 2,
  learn: [
    tx('See why a cache restart hurts both during the outage and during warm-up'),
    tx('Read hit-ratio recovery and database saturation behind a calm average'),
    tx('See why a lease helps hot-key bursts but cannot stop a cold-cache flood'),
    tx('Share cold-cache reads across existing database capacity'),
  ],
  learnAt: [2, 2, 4, 6],
  recap: [
    tx('When a cache restarts, its memory is empty, so database load stays high while the cache warms back up.'),
    tx('Average utilization hides short saturation: PostgreSQL hits 100% and backs up Django threads.'),
    tx('Size database read capacity — or share reads with the primary — to survive cache misses during outages and warm-up.'),
  ],
  terms: [
    {
      term: tx('Cold cache'),
      plain: tx('A cache that has just started or restarted with nothing in memory yet, so every read misses at first.'),
      example: tx('An empty desk notepad on your first morning at work — you have to look up every phone number in the filing cabinet.'),
    },
    {
      term: tx('Cache warm-up'),
      plain: tx('The period after a cache starts cold during which misses gradually refill memory with popular keys and the hit ratio climbs back up.'),
      example: tx('Slowly filling your desk notepad over the morning as callers ask for the most common numbers.'),
    },
    {
      term: tx('Cache-aside'),
      plain: tx('A caching pattern where the application checks the cache first, reads from the database on a miss, and writes the result back to the cache.'),
      example: tx('Checking your desk sticky notes first, walking to the filing cabinet if the number is missing, and jotting it down for next time.'),
    },
  ],
  example: 'cache-cold-restart',
  scenario: 'cache-cold-restart',
  intro: INTRO,
  questions: [
    {
      id: 'after-restart',
      topic: 'cache',
      text: tx('Memcache stops for 5 seconds (from second 25 to 30) and then comes back online. In the first second after it restarts (second 31), what happens to its hit ratio?'),
      options: [
        { id: 'cold', text: tx('It starts low (under 40%) and climbs back slowly') },
        { id: 'half', text: tx('It jumps straight back to 40% to 60%') },
        { id: 'full', text: tx('It returns to about 70% right away') },
      ],
      answer: (run) => {
        const h = hitAt(run, 31);
        return h < 0.4 ? 'cold' : h <= 0.6 ? 'half' : 'full';
      },
      measured: (run) =>
        t('Hit ratio at second 31: {h1}; by second 45: {h2} (before outage at second 25: {h0})', {
          h1: pct(hitAt(run, 31)),
          h2: pct(hitAt(run, 45)),
          h0: pct(hitAt(run, 25)),
        }),
      explain: tx('When memcache goes down at second 25, its in-memory LRU cache is wiped clean. When it comes back up at second 30, it holds zero keys.\n\nEvery key must miss once and be fetched from PostgreSQL before Django writes it back to memcache. Across 100,000 keys (even with popular ones skewed), the hit ratio starts low right after restart and climbs gradually toward its pre-outage level over the following seconds (see Measured above).'),
    },
    {
      id: 'pg-peak',
      topic: 'queueing',
      text: tx('Over the full 60-second run, PostgreSQL’s average utilization stays moderate (under half busy). What happens to user p99 latency because of the 5-second cache outage and warm-up?'),
      options: [
        { id: 'normal', text: tx('Stays under 100 ms') },
        { id: 'moderate', text: tx('Rises to 100 to 300 ms') },
        { id: 'high', text: tx('Jumps above 300 ms') },
      ],
      answer: (run) => {
        const p = run.result.summary.latencyMs.p99;
        return p < 100 ? 'normal' : p <= 300 ? 'moderate' : 'high';
      },
      measured: (run) =>
        t('p99 {p}; PostgreSQL {u} busy on average, {pk} at the peak; Django peak queue {q}', {
          p: ms(run.result.summary.latencyMs.p99),
          u: pct(pg(run)?.utilization ?? 0),
          pk: pct(pg(run)?.peakUtilization ?? 0),
          q: Math.round(run.result.nodes.django?.peakQueue ?? 0),
        }),
      calc: [
        tx('Before outage: high hit ratio → only a fraction of reads reach PostgreSQL'),
        tx('During outage (configured rate): 0% hit ratio → 2,850 reads/s + 150 writes/s = 3,000 req/s'),
        tx('Replica read ceiling (simplified estimate): 2 replicas × 8 connections ÷ 6 ms ≈ 2,667 reads/s (< 2,850 reads/s)'),
      ],
      explain: tx('During the 5-second outage and the first seconds of warm-up, read misses exceed the 2 read replicas’ ~2,667 reads/s ceiling.\n\nPostgreSQL saturates and builds a queue. Because Django holds a slot while waiting on PostgreSQL, Django’s own slots fill up and queue requests behind it. That drives p99 latency well above 300 ms (see Measured above) even though the 60-second average utilization looks calm.'),
      explainFor: {
        normal: tx('User p99 stays under 100 ms because PostgreSQL has enough read capacity to absorb the miss flood without queueing.'),
        moderate: tx('User p99 rises moderately because PostgreSQL queues briefly during the peak miss flood without backing up Django for long.'),
      },
    },
  ],
  challenges: [
    {
      id: 'cold-cache/survive-restart',
      title: tx('Survive the cold restart'),
      text: tx('Keep user p99 latency under 120 ms and the error rate under 0.5% across the whole 60-second run, without adding machines, replicas, or connections.'),
      goals: [
        p99Under(120, tx('p99 of successful requests under 120 ms')),
        errorsUnder(0.005, tx('Error rate under 0.5% for the whole run')),
      ],
      rules: [noMoreCapacity, keepLru],
      hint: tx('You cannot add read replicas or connections here, and memcache is already down for 5 seconds. Look at PostgreSQL: its 2 read replicas are saturated at 100% during the outage and warm-up, while the primary database only handles 150 writes/s and sits mostly idle.\n\nSelect PostgreSQL and change “Read source” so reads can use both the primary and the replicas.'),
    },
  ],
  steps: [
    {
      kind: 'read',
      title: tx('When the cache restarts empty'),
      text: INTRO,
      key: tx('A restarted cache starts cold: the database takes the full flood during the outage and keeps taking heavy misses while the cache warms up.'),
    },
    { kind: 'guess', title: tx('Hit ratio and tail latency'), questions: ['after-restart', 'pg-peak'] },
    {
      kind: 'run',
      title: tx('Run the restart'),
      look: { panel: 'bottom' },
      show: ['hitRatio', 'p99', 'util:pg'],
    },
    {
      kind: 'try',
      title: tx('A smaller cache'),
      text: tx('Lower memcache “Capacity (keys, LRU)” to 5000 and run again. Does the hit ratio recover as high after the restart, and what happens to p99?'),
      patch: [{ node: 'memcache', params: { capacityKeys: 5000 } }],
      show: ['hitRatio', 'p99', 'util:pg'],
      look: { node: 'memcache' },
    },
    {
      kind: 'try',
      title: tx('Try a lease'),
      text: tx('Set memcache “Capacity (keys, LRU)” back to 30000 and set “Stampede protection” to “Lease (cache-aside)”. Run again: does a lease alone stop PostgreSQL from saturating during the outage and warm-up?'),
      patch: [{ node: 'memcache', params: { capacityKeys: 30000, stampede: 'lease' } }],
      show: ['hitRatio', 'p99', 'util:pg'],
      look: { node: 'memcache' },
    },
    {
      kind: 'try',
      title: tx('Add a read replica'),
      text: tx('Reset memcache “Stampede protection” to “None”, and increase PostgreSQL “Read replica count” to 3. Run again: how much does the extra read replica lower p99?'),
      patch: [
        { node: 'memcache', params: { stampede: 'none' } },
        { node: 'pg', params: { replicas: 3 } },
      ],
      show: ['p99', 'util:pg', 'failRate'],
      look: { node: 'pg' },
    },
    { kind: 'challenge', title: tx('Survive the cold restart'), challenges: ['cold-cache/survive-restart'] },
    { kind: 'practice', title: tx('Practice'), items: [{ kind: 'oncall', id: 'cache-down' }] },
  ],
};

export default lesson;
