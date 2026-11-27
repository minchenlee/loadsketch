// 4.4 Multi-region cutover and DNS (region-cutover / region-cutover): shifting traffic from
// us-east to us-west at 30 s with cross-region cache replication keeping cache_w warm, and why
// cross-region database calls and DNS caching shape latency.
import { t, tx } from '../../i18n/index.ts';
import type { Lesson } from '../lesson.ts';
import type { RunData } from '../metrics.ts';
import { hitRatio, ms, pct } from '../lessonKit.ts';

const dbArrivals = (run: RunData) => run.result.nodes.db?.arrivals ?? 0;

const INTRO = tx(
  'Running your service in more than one region (data center) protects users when a whole data center has a problem or needs maintenance. During a region cutover, DNS shifts incoming user traffic from the active region to the standby region.\n\nIf the standby region’s cache starts empty (a cold cache), reads miss at first and fall back to the database—adding extra load right when you are switching regions (and on a database already near its limit, that miss surge can push it into overload). To keep the standby cache warm ahead of time, caches can use cross-region cache replication: every cache write or delete in one region is copied asynchronously to the other region’s cache.\n\nHere, both us-east and us-west have 4 API servers and a 2-instance LRU cache holding 20,000 keys, while the single database lives in us-east (35 ms one-way across regions). Users send 400 requests/s (90% reads, 10% writes) over 60 seconds (5 s warmup, 55 s measured) across 5,000 popular-skewed (Zipf) keys—so a 20,000-key cache can hold the entire working set. During the first 30 seconds, API (east) runs ~10,800 reads through Cache (east) and replicates fills to Cache (west). At second 30, DNS shifts 100% of traffic from API (east) to API (west). Guess what happens, then press Run.',
);

const lesson: Lesson = {
  id: '4.4',
  title: tx('Multi-region cutover and DNS'),
  unit: 4,
  order: 4,
  minutes: 20,
  wave: 2,
  learn: [
    tx('See how cross-region cache replication keeps the standby region warm before a cutover'),
    tx('Read what happens to database load and latency when the standby cache cannot hold hot keys'),
    tx('Understand why cross-region database calls raise tail latency even with a warm cache'),
    tx('Know how DNS caching (resolver hit rate and DNS TTL) shapes lookup latency and failover speed'),
  ],
  learnAt: [2, 3, 4, 5],
  recap: [
    tx('Moving traffic to a cold region pushes extra cache-miss reads onto the database (dangerous when the database has little headroom); cross-region cache replication warms the standby cache ahead of time.'),
    tx('Even with a warm standby cache, cache misses and writes that cross regions to a single database pay the inter-region network delay.'),
    tx('Clients cache DNS answers: a high resolver cache hit rate skips lookup delays, whereas during unplanned DNS health-check failover (when DNS failover is enabled and a region goes down), cutover takes detection time plus DNS TTL.'),
  ],
  terms: [
    {
      term: tx('Region (data center)'),
      plain: tx('A separate geographic location where servers, caches, and databases run, separated from other regions by tens of milliseconds of network delay.'),
      example: tx('Two branch offices in New York and San Francisco — walking inside one office is instant, but sending a package between them takes hours.'),
    },
    {
      term: tx('Traffic shift (region cutover)'),
      plain: tx('Moving the share of user traffic sent to each region—either all at once or gradually—using DNS or an edge router.'),
      example: tx('Redirecting all callers from the east coast call center to the west coast call center at noon.'),
    },
    {
      term: tx('Cross-region cache replication'),
      plain: tx('Copying cache updates and deletes from one region’s cache to another region’s cache in the background so the standby cache stays warm.'),
      example: tx('Syncing your New York desk notepad to your San Francisco desk notepad whenever you write a new number down.'),
    },
    {
      term: tx('DNS TTL'),
      plain: tx('How many seconds a client or resolver caches a DNS answer before asking DNS again, which sets how long old answers linger during DNS failover.'),
      example: tx('Writing a store’s phone number on a card good for 60 seconds — if the store moves, you keep calling the old number until the card expires.'),
    },
  ],
  example: 'region-cutover',
  scenario: 'region-cutover',
  intro: INTRO,
  questions: [
    {
      id: 'west-hit',
      topic: 'cache',
      text: tx('There are 5,000 Zipf-skewed keys (most reads hit hot keys), and Cache (west) can store 20,000 keys. During the first 30 seconds, API (east) runs ~10,800 reads through Cache (east) and replicates every cache update and delete to Cache (west). When all 400 requests/s move to API (west) at second 30, what hit ratio does Cache (west) achieve over the run?'),
      options: [
        { id: 'cold', text: tx('Under 40%: it starts cold after the cutover') },
        { id: 'half', text: tx('40% to 70%: it warms up part way') },
        { id: 'warm', text: tx('Over 70%: it is already warm when traffic arrives') },
      ],
      answer: (run) => {
        const h = hitRatio(run, 'cache_w');
        return h < 0.4 ? 'cold' : h <= 0.7 ? 'half' : 'warm';
      },
      measured: (run) =>
        t('West cache hit ratio: {hw}; east cache hit ratio: {he}; database arrivals: {db}', {
          hw: pct(hitRatio(run, 'cache_w')),
          he: pct(hitRatio(run, 'cache_e')),
          db: dbArrivals(run).toLocaleString('en-US'),
        }),
      explain: tx('During the first 30 seconds, API (east) fills Cache (east) with popular keys, and the replication edge from Cache (east) to Cache (west) copies each set and delete to Cache (west) after the 35 ms inter-region delay.\n\nWhen traffic cuts over to API (west) at second 30, Cache (west) already holds the working set, so its hit ratio starts high right away and database arrivals stay calm (see Measured above).'),
      look: { node: 'cache_w' },
      explainFor: {
        cold: tx('Cache (west) achieved under 40% because it could not keep the working set—for example, its key capacity was too small.'),
        half: tx('Cache (west) warmed up part way (40% to 70%) because replication was missing or its capacity only held part of the popular keys.'),
      },
    },
    {
      id: 'cutover-p99',
      topic: 'other',
      text: tx('Even with Cache (west) warm, the single database sits in us-east (35 ms one-way across regions). What is the user p99 latency over the measured run?'),
      options: [
        { id: 'fast', text: tx('Under 60 ms') },
        { id: 'medium', text: tx('60 ms to 150 ms') },
        { id: 'slow', text: tx('Over 150 ms') },
      ],
      answer: (run) => {
        const p = run.result.summary.latencyMs.p99;
        return p < 60 ? 'fast' : p <= 150 ? 'medium' : 'slow';
      },
      measured: (run) =>
        t('p99 {p99} (median p50 {p50}); {err} failed', {
          p99: ms(run.result.summary.latencyMs.p99),
          p50: ms(run.result.summary.latencyMs.p50),
          err: pct(run.result.summary.errorRate),
        }),
      calc: [
        tx('Local cache hit in us-west: client edge delay + 2 ms API + 0.3 ms cache (stays well below 60 ms)'),
        tx('Cache miss or write from us-west to us-east DB: adds 35 ms each way (70 ms round-trip)'),
        tx('Tail (p99) combines cross-region DB calls plus a 20 ms DNS lookup on the 5% of requests that miss the client DNS cache'),
      ],
      explain: tx('A warm cache keeps median latency low because most reads in us-west hit Cache (west) locally (see Measured above).\n\nEvery cache miss and every write (10% of all traffic) still travels from API (west) in us-west to Database (east) in us-east, paying 35 ms each way (70 ms round-trip). Those cross-region database trips push p99 into the 60–150 ms range.'),
      look: { node: 'db' },
      explainFor: {
        fast: tx('p99 stayed under 60 ms because almost no requests crossed regions to the database.'),
        slow: tx('p99 climbed over 150 ms because extra cache misses or DNS lookups added delay on top of cross-region database calls.'),
      },
    },
  ],
  // No judged challenge: the region-cutover example already has cross-region cache replication
  // enabled with 0% errors, and dns.ttlS only applies to DNS health-check failover (down/up events),
  // whereas the region-cutover scenario uses a live traffic shift event.
  challenges: [],
  steps: [
    {
      kind: 'read',
      title: tx('Why regions and cutovers matter'),
      text: INTRO,
      key: tx('Cross-region cache replication warms the standby cache ahead of a cutover so the database does not take a sudden miss flood.'),
    },
    { kind: 'guess', title: tx('Guess: warm cutover and tail latency'), questions: ['west-hit', 'cutover-p99'] },
    {
      kind: 'run',
      title: tx('Run the region cutover'),
      look: { panel: 'bottom' },
      show: ['hitRatio:cache_w', 'p99', 'util:db'],
    },
    {
      kind: 'try',
      title: tx('Shrink the west cache'),
      text: tx('Lower Cache (west) “Capacity (keys, LRU)” from 20000 to 500 and run again. Even with replication on, what happens to Cache (west) hit ratio, database load, and p99 when Cache (west) cannot hold the hot keys?'),
      patch: [{ node: 'cache_w', params: { capacityKeys: 500 } }],
      show: ['hitRatio:cache_w', 'p99', 'util:db'],
      look: { node: 'cache_w' },
    },
    {
      kind: 'read',
      title: tx('Cold-cache load vs. database overload'),
      text: tx('Look at Database (east) in us-east. Even with a 20,000-key warm cache in us-west, every write (10% of traffic) and every cache miss still crosses from us-west to us-east—adding 35 ms each way (70 ms round-trip).\n\nNotice two separate effects of a cold cache. If you delete the two connections between Cache (east) and Cache (west) on the canvas and run again, Cache (west) starts cold at second 30 and sends extra miss reads to Database (east). In this lightly loaded example, Database (east) still has ample headroom (peak utilization stays around 4–5%), so extra cold-cache load alone does not overload it. On a tighter database already running near its limit, however, that same miss surge is what tips the database into overload.'),
      look: { node: 'db' },
    },
    {
      kind: 'try',
      title: tx('More DNS cache misses'),
      text: tx('Reset Cache (west) “Capacity (keys, LRU)” to 20000, and lower DNS “Client cache hit rate” from 95% to 50%. Run again: how much do extra 20 ms DNS lookups raise median (p50) and p99 latency?\n\nNote the difference: “Client cache hit rate” sets how many requests pay a DNS lookup. By contrast, during an unplanned outage with DNS health-check failover enabled (off by default here), total failover time equals health-check detection time plus DNS “TTL” (how long clients keep cached answers)—whereas a planned traffic shift updates weights live.'),
      patch: [
        { node: 'cache_w', params: { capacityKeys: 20000 } },
        { node: 'dns', params: { resolverCacheHit: 0.5 } },
      ],
      show: ['p50', 'p99', 'failRate'],
      look: { node: 'dns' },
    },
  ],
};

export default lesson;
