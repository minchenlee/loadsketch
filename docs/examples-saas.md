# Concept examples based on well-known services

This file explains 8 single-concept examples built from public material about well-known services (`url-shortener`, `cdn-offload`, `flash-sale`, `hot-shard`, `cache-cold-restart`, `location-writes`, `upload-tasks`, `timeline-fanout`). Each example takes one point from the public material and scales it down to a size the simulator can run. Fuller architectures are in the "Real service architectures" category of the example browser, explained in [examples-architectures.md](examples-architectures.md).

Two things first:

- These designs are **not** the companies' real architectures. They take one point from the public material and simplify everything else.
- The numbers (rps, milliseconds, machine counts) were chosen so a 60-second simulation finishes in a few seconds on a laptop. They are not real scale.

Each example has a scenario file of the same name, `examples/scenarios/<name>.json`. To run one:

```sh
node cli/loadsketch.ts run examples/designs/timeline-fanout.json --scenario examples/scenarios/timeline-fanout.json --lang en
```

All numbers below are for seed 1, 60 seconds, with the first 5 seconds as warm-up. Without `--scenario` (100 rps by default), none of the 8 designs has errors, and the busiest component in each is below 6%.

| Example | What it teaches | Scenario | Key result |
|---|---|---|---|
| [Bitly](#1-bitly-style-short-link-redirects) | The LRU cache hit rate decides the DB load | 3,000 rps, 99% reads, Zipf 1.0 | 73% hit rate, busiest DB replica 69% |
| [Netflix](#2-netflix-style-a-cdn-absorbs-the-traffic-of-a-new-season) | The CDN hit rate absorbs a spike | 2,000 rps, 4× spike | The origin gets only 250 rps, 0% errors |
| [Shopify](#3-shopify-style-a-flash-sale) | Rate limiting protects the backend | 400 rps, 10× spike | 49,870 rejected with 429, successful p99 100 ms |
| [Discord](#4-discord-style-a-hot-channel-makes-a-hot-shard) | A hot shard drags everything down | 3,500 rps, Zipf 1.2 | One shard at 100%, average 46%, 4.29% errors |
| [Instagram](#5-instagram-style-a-thundering-herd-after-the-cache-fails) | The thundering herd after a cache failure | memcache down for 5 seconds | Django saturated with 1,384 queued, p99 596 ms |
| [Uber](#6-uber-style-driver-location-updates-heavy-writes-sharding) | Only sharding spreads write load | 80% writes, climbing to 2.5× | Shard 0 primary saturated; more replicas don't help, more shards do |
| [Dropbox](#7-dropbox-style-uploads-and-async-tasks) | A slow dependency on the synchronous path | Object storage 6× slower for 20 seconds | 28.21% errors (6,638 timeouts) |
| [Twitter](#8-twitter-style-home-timeline-fan-out-on-write) | The backlog of fan-out on write | 1,500 rps, 4× spike | Read p99 57.5 ms; fan-out delay p99 9.6 seconds |

---

## 1. Bitly style: short link redirects

File: `url-shortener.json`, scenario "Reads 99%: 200k short links, clicks are very concentrated".

### What the real service does

A link shortener maps a short code to the original URL. A link is created once and then clicked many times. The system design case study below estimates a read/write ratio of about 1000:1, a redirect within 100 ms, and hot short codes kept in Redis or Memcached with LRU eviction; a miss reads the database and writes back to the cache.

This is a common system design question, not an architecture Bitly published. I found no official Bitly architecture article.

Sources:

- Hello Interview, *Design a URL Shortener Like Bit.ly*: <https://www.hellointerview.com/learn/system-design/answer-keys/bitly>

### Mapping to components

| Real system | Model |
|---|---|
| Redirect servers | `api` (API Server, 4 instances × 32) |
| Redis short code cache | `cache`, `mode: lru`, `capacityKeys: 20000` |
| URL database | `db`, 1 replica, 5 ms reads |
| Popularity | scenario `keys: { count: 200000, zipf: 1.0 }` |

### What is simplified

- No browser caching of 301/302 redirects, and no click analytics (a real system sends them to Kafka asynchronously).
- The cache starts cold, so the 60-second hit rate includes cold-start misses.

### What the scenario shows

```
Requests: 165,681 offered, 165,681 ok, 0 failed (error rate 0.00%)
Latency of successful requests (ms): mean 46.3, p50 44.9, p95 55.3, p99 63.6
cache  3,820.45 rps  hit rate 73%
db       837.35 rps  busy 27%  busiest 52%
Bottleneck: No component is near its limit right now; the busiest is URL database Replica 1 (69% at its busiest).
```

27% of reads miss and fall through to the database replica. The database still has headroom.

### Try it

- Set `cache.capacityKeys` to `2000`: the hit rate drops to 52%, the DB gets 1,457 rps, replica 1 averages 90% busy, and p99 rises from 63.6 to 94.6 ms. A slightly smaller cache makes the database carry twice the load.
- Set the scenario's `zipf` to `0` (every short code equally popular): watch how the LRU hit rate changes.

---

## 2. Netflix style: a CDN absorbs the traffic of a new season

File: `cdn-offload.json`, scenario "New season: traffic 4× from second 20".

### What the real service does

Netflix's Open Connect is its own CDN. Its cache appliances (OCAs) sit at internet exchange points and, free of charge, inside ISP data centers. Netflix can predict what members will watch, so it pushes most content to the OCAs ahead of time in an off-peak fill window. A control plane on AWS steers each client to the best OCA by file location, health and distance.

Sources:

- Netflix Open Connect: <https://openconnect.netflix.com/en/>
- *Open Connect Overview* (PDF): <https://openconnect.netflix.com/Open-Connect-Overview.pdf>

### Mapping to components

| Real system | Model |
|---|---|
| OCA (cache appliance inside the ISP) | `cdn`, `hitRatio: 0.95` |
| The origin back on AWS | `lb` → `origin` (2 instances × 32, queue limit 200) |
| Where video files are stored | `s3` (Object Storage, GET 40 ms) |

### What is simplified

- The model's CDN has unlimited capacity and no bandwidth limit. Real OCAs are limited by their network cards and disks.
- No pre-positioning: the model's CDN uses only a fixed hit rate.
- One request stands for one file fetch, not a video stream.

### What the scenario shows

```
Requests: 230,678 offered, 230,678 ok, 0 failed (error rate 0.00%)
Latency of successful requests (ms): mean 51.9, p50 44.9, p95 134, p99 186
cdn     4,194.31 rps  hit rate 95%
origin    250.31 rps  busy 21%
Bottleneck: No component is near its limit right now; the busiest is Origin service (47% at its busiest).
```

Users send 4,194 rps and the origin gets only 250 rps. The CDN absorbs almost all of the spike.

### Try it

- Set `cdn.hitRatio` to `0.8`: the origin gets 870 rps, 142 requests queue, 8,236 requests are rejected (3.57% errors), and p99 rises from 186 to 519 ms. A hit rate only 15 points lower makes the origin traffic 3.5×.
- Keep `0.8` and raise `origin.instances` to `4`: see how many machines it takes to make up for what the CDN no longer absorbs.

---

## 3. Shopify style: a flash sale

File: `flash-sale.json`, scenario "Sale opens: traffic 10× from second 15 for 20 seconds".

### What the real service does

When merchants like Kylie Cosmetics open a sale, checkout traffic spikes almost every week. A sale in February 2016 took down her store along with the other stores on the same database shard. The cause was that every checkout step changed the same MySQL row. Shopify first added a leaky bucket throttle at the Nginx/OpenResty edge: a fixed number of people get through every 5 seconds, the rest see a queue page that retries by itself, and those who get through receive a signed cookie and are not throttled again.

Sources:

- Shopify Engineering, *Surviving Flashes of High-Write Traffic Using Scriptable Load Balancers (Part I)*: <https://shopify.engineering/surviving-flashes-of-high-write-traffic-using-scriptable-load-balancers-part-i>

### Mapping to components

| Real system | Model |
|---|---|
| Leaky bucket throttle at the edge | `limiter` (Rate Limiter, 1,500 req/s, burst 300) |
| Checkout service | `checkout` (4 instances × 16) |
| Store database (MySQL) | `db`, 12 ms writes, 16 connections |

### What is simplified

- The model's rate limiter returns 429. Shopify returns a queue page and the user retries automatically; the model has no "come back after a rejection".
- No cookie that lets you through after the first pass; every request is counted on its own.
- The limit is one bucket for the whole site, not one bucket per store.

### What the scenario shows

```
Requests: 94,181 offered, 44,311 ok, 49,870 failed (error rate 52.95%)
  Failure reasons: Rate limited (429) 49,870
Latency of successful requests (ms): mean 57.9, p50 54.8, p95 81.5, p99 100
checkout  805.62 rps  busy 20%
db        805.67 rps  busy 20%  busiest 24%
Bottleneck: No component is near its limit right now.
```

Half the requests are stopped at the door. But for the people let through, checkout latency is the same as usual (p99 100 ms), and the database is not overwhelmed.

### Try it

- Set both `limiter.ratePerSec` and `burst` to `100000` (the same as removing the limit): the checkout service queues 280, 12,681 requests are rejected because the queue is full, and successful p99 rises from 100 to 363 ms. Fewer failures, but everyone gets slower, and the ones rejected are those at the back who have already waited a long time.
- Set `ratePerSec` to just what the database primary can hold, and find the point with the fewest rejections and still normal latency.

---

## 4. Discord style: a hot channel makes a hot shard

File: `hot-shard.json`, scenario "A big server makes an announcement: a few channels are very hot".

### What the real service does

Discord partitions messages by channel and time bucket. When a big server gets hot, one partition is read heavily, its node slows down, and that slows the other queries on the same node too (a hot partition). They moved from 177 Cassandra nodes to 72 ScyllaDB nodes, and added data services written in Rust between the API and the database: concurrent requests for the same row query the database only once (request coalescing), and consistent hashing sends requests for the same channel to the same data service instance.

Sources:

- Discord, *How Discord Stores Trillions of Messages*: <https://discord.com/blog/how-discord-stores-trillions-of-messages>

### Mapping to components

| Real system | Model |
|---|---|
| API | `api` (4 instances × 32) |
| Rust data service | `data` (4 instances × 32, forwarding only) |
| Message database (partitioned by channel) | `messages` (Sharded DB, 8 shards, 4 connections per shard) |
| Hot channels | scenario `keys: { count: 50000, zipf: 1.2 }` |

### What is simplified

- `data` has no request coalescing and no per-channel routing; it is just one more hop. The simulator doesn't have this feature (see "Missing components" at the end).
- Partitioning looks only at the key, with no time buckets.

### What the scenario shows

```
Requests: 193,154 offered, 184,871 ok, 8,283 failed (error rate 4.29%)
  Failure reasons: Rejected because the queue is full 8,283
Latency of successful requests (ms): mean 622, p50 639, p95 772, p99 828
api       3,512.18 rps  busy 100%  queued 1,811
messages  3,338.27 rps  average busy 46%  busiest 100%
Bottleneck: API (4 instances all busy) is saturated almost all the time… the busiest downstream is Message database (sharded) (100% at its busiest).
```

The 8 shards average only 46% busy, but the hot one is at 100%. It slows down, all the API threads get stuck waiting on it, and everyone gets slower, including people reading cold channels.

### Try it

- Set `messages.shards` to `16`: errors go to 0 and p99 drops to 84 ms, but the hot shard still averages 90% busy. More shards only spread the "other keys" more thinly; the hottest key still lives on one shard.
- Set the scenario's `zipf` to `0`: at the same 3,500 rps, see whether all 8 shards are comfortable.

---

## 5. Instagram style: a thundering herd after the cache fails

File: `cache-cold-restart.json`, scenario "memcache down for 5 seconds at second 25, cold when it comes back".

### What the real service does

From Instagram's 2016 QCon slides: users, posts and friendships live in PostgreSQL, with one primary and replicas in each region; reads are local and writes cross regions to the primary. In front is memcache, with millions of reads and writes per second. When the cache is invalidated, every Django server queries the database at once (the slides say "Cache invalidated → All djangos try to access DB"). They solved it with memcache leases: only one request goes to the database to fill the value, and the others wait or use the old value.

Sources:

- Lisa Guo, *Scaling Instagram Infrastructure* (QCon SF 2016 slides): <https://qconsf.com/sf2016/system/files/presentation-slides/scaling_instagram_infrastructure_-_qcon_sf_2016.pdf>

### Mapping to components

| Real system | Model |
|---|---|
| Django | `django` (6 instances × 32) |
| memcache | `memcache`, `mode: lru`, 3 instances, capacity 30,000 keys |
| PostgreSQL primary + replicas | `pg`, 2 replicas, 8 connections each, 6 ms reads |

### What is simplified

- "Cache down for 5 seconds" stands for "cache flushed". In the model, while the cache is down, services read the database directly; when it comes back, the cache is empty.
- This example has no stampede protection turned on. The model has leases and coalescing (the cache's `stampede` parameter, see the `cache-lease` example) that you can turn on to compare; there are no stale reads (see "Missing components").
- Only one region.

### What the scenario shows

```
Requests: 165,681 offered, 165,681 ok, 0 failed (error rate 0.00%)
Latency of successful requests (ms): mean 87.7, p50 49.6, p95 417, p99 596
memcache  hit rate 64%  component down 26,212
pg        1,341.73 rps
Bottleneck: Django is saturated around second 27 (busy 100% at that second, 1,384 queued)… the busiest downstream is PostgreSQL (peak 100%).
```

Normally p50 is about 50 ms. Once the cache stops, the database replicas reach 100% busy, all the Django threads wait on the database, and p99 rises to 596 ms. No request fails, but the whole run gets slower.

### Try it

- Set `pg.replicas` to `4`: p99 drops to 77.6 ms and the busiest replica is at 65%. More replicas can also ride out the herd, at the cost of machines that sit idle most of the time.
- Set `memcache.capacityKeys` to `60000`: the result is exactly the same. Fewer than 30,000 keys are read in 60 seconds, so capacity is not the limit; most misses are "first reads" (a cold cache). That is exactly where the herd comes from.

---

## 6. Uber style: driver location updates (heavy writes, sharding)

File: `location-writes.json`, scenario "Rush hour: traffic climbs to 2.5× over 30 seconds from second 10".

### What the real service does

Uber's driver app reports its location all the time. The geo service keeps this short-lived data in worker memory, not in a database. Ringpop uses consistent hashing to assign keys to machines: the node that receives a request works out who owns the key and forwards it there, and the SWIM gossip protocol detects members joining and failing.

Sources:

- Uber Engineering, *Ringpop: Open Source Node.js Library*: <https://www.uber.com/blog/ringpop-open-source-nodejs-library/>

### Mapping to components

| Real system | Model |
|---|---|
| Driver app | `drivers`, only 20% reads |
| Location service | `loc` (4 instances × 32) |
| Location data spread by key | `geo` (Sharded DB, 4 shards, 1 replica each, 4 connections, 5 ms writes) |
| Driver distribution | scenario `zipf: 0` (every driver equally frequent) |

### What is simplified

- Uber keeps locations in the service's memory; the simulator has no "stateful service routed by key", so a sharded database stands in for it.
- No geo queries (find nearby drivers); reads are plain key lookups.
- No rebalancing when nodes join or leave.

### What the scenario shows

```
Requests: 161,779 offered, 161,779 ok, 0 failed (error rate 0.00%)
Latency of successful requests (ms): mean 56.0, p50 51.6, p95 84.8, p99 109
geo  2,940.73 rps  busy 53%  busiest 74%  queued 20.5
Bottleneck: Location data (sharded) Shard 0 Primary is saturated around second 43 (busy 100% at that second, 85 queued).
```

As traffic climbs to 2.5×, all the writes land on the shard primaries, and the primary fills up first. Replicas only get reads and can't help.

### Try it

- Set `geo.replicas` to `3`: the primary still saturates at second 45, and p99 even rises slightly to 114 ms (every replica has to apply the writes too). Read replicas can't rescue writes.
- Set `geo.shards` to `8`: the busiest shard reaches only 56% and p99 drops to 66.8 ms. Only sharding spreads write load.

---

## 7. Dropbox style: uploads and async tasks

File: `upload-tasks.json`, scenario "Object storage 6× slower from second 20 for 20 seconds".

### What the real service does

Dropbox's ATF (Async Task Framework) lets teams schedule background tasks. The Frontend takes requests over RPC and writes them to the task store (Edgestore); the Store Consumer pulls due tasks about every 2 seconds and puts them into SQS; a Controller on each machine pulls tasks and hands them to an Executor. Execution is at-least-once; the design target is 10,000 tasks per second, and at the time of writing it ran about 9,000 per second.

Sources:

- Dropbox Tech, *How we designed Dropbox ATF: an async task framework*: <https://dropbox.tech/infrastructure/asynchronous-task-scheduling-at-dropbox>

### Mapping to components

| Real system | Model |
|---|---|
| Upload API (writes file blocks synchronously) | `api` → `blob` (Object Storage, PUT 60 ms, 2-second timeout) |
| SQS | `tasks` (Queue) |
| Executor | `exec` (Worker, 4 instances × 8, 50 ms) |
| Metadata | `meta` (Database, 1 replica) |

### What is simplified

- No 2-second polling by the Store Consumer, no priorities, no task schedule times.
- This example's queue deletes a message once it is handed out: when a worker fails, the message counts as failed and is not redelivered. The real ATF is at-least-once; set the queue's `delivery` to `at_least_once` to get redelivery (see the `async-reliable` example).
- Reads (listing files) go through the same upload API, so writes slow them down.

### What the scenario shows

```
Requests: 33,094 offered, 23,757 ok, 9,337 failed (error rate 28.21%)
  Failure reasons: Timeout 6,638, Rejected because the queue is full 2,699
Latency of successful requests (ms): mean 320, p50 80.7, p95 2048, p99 2816
Async jobs (queued to done): 15,069 jobs, p50 59.3 ms, p99 1309 ms
Bottleneck: Upload API is saturated around second 22… 2,699 requests at upstream API Gateway were rejected because its queue was full while waiting on Upload API.
```

The object storage itself is not busy (2%), only slow. All the upload API's threads are stuck waiting on PUT, even reads can't get a turn, and users see 6,638 timeouts.

### Try it

- Move the PUT to the async path (change the `api → blob` edge to `exec → blob`): front-end errors go to 0 and p99 is 69.5 ms. But the executor becomes 100% busy, 5,194 messages are still in the queue at the end, and the async delay p99 rises to 20 seconds. The slow dependency didn't go away; it changed from "users wait" to "tasks run late".
- Then raise `exec.instances` to `8`, and see whether the queue drains after the burst ends.

---

## 8. Twitter style: home timeline fan-out on write

File: `timeline-fanout.json`, scenario "Big event: traffic 4× from second 20 for 15 seconds".

### What the real service does

From 2013 figures: about 400 million tweets a day, 5K per second on average and over 12K during big events; about 300K timeline reads per second, so the system is read-heavy. When a tweet is posted, Twitter puts its ID into the timeline of every follower (stored in a Redis cluster, up to about 800 entries per person, replicated 3 times), so a read is a single lookup. The cost is fan-out on write: delivering to 1 million followers takes 3.5 seconds at the median and can take 5 minutes at p99; celebrity accounts back up the queue, and a reply can even appear before the original, so they changed to merging celebrity tweets at read time.

Sources:

- High Scalability, *The Architecture Twitter Uses To Deal With 150M Active Users*: <https://highscalability.com/the-architecture-twitter-uses-to-deal-with-150m-active-users/>
- Raffi Krikorian, *Timelines at Scale* (QCon SF 2012, InfoQ): <https://www.infoq.com/presentations/Twitter-Timeline-Scalability/>

### Mapping to components

| Real system | Model |
|---|---|
| Timeline API | `api` (6 instances × 32); reads go to the cache, writes go to the queue |
| Redis timelines | `tlcache` (97% hit rate); a miss reads `timelines` |
| Fan-out queue and service | `fanout` (Queue) → `fanworker` (4 instances × 4, 40 ms) |
| Timeline storage | `timelines` (Sharded DB, 8 shards) |

### What is simplified

- This example has no "one tweet written N times" amplification; the worker's 40 ms processing time stands for "one tweet is written to many timelines". To see a real fan-out, set `fanout` on the `fanworker → timelines` edge.
- No mixed strategy for celebrities and ordinary accounts.
- Posting and timeline reads both go 4×; in a real big event it is mostly posting that spikes.

### What the scenario shows

```
Requests: 150,475 offered, 150,475 ok, 0 failed (error rate 0.00%)
Latency of successful requests (ms): mean 45.9, p50 44.9, p95 52.1, p99 57.5
Async jobs (queued to done): 14,924 jobs, p50 3368 ms, p99 9576 ms
fanout     average backlog 1,001 messages
fanworker  271.35 rps  busy 75%
Bottleneck: Fan-out worker (4 instances all busy) is saturated around second 22.
```

People reading timelines notice nothing (p99 57.5 ms). But after a post, followers wait 3.4 seconds at the median and 9.6 seconds at p99 before they see it.

### Try it

- Set `fanworker.instances` to `8`: the async delay p99 drops from 9,576 to 186 ms, and the worker peaks at 92%.
- Set `fanworker.serviceMs` to `200` (a celebrity: one tweet goes to many more people): see how long the queue takes to drain after the spike.

---

## Missing components

The simulator has no component or parameter for the topics below yet, so they are left out of the examples or only approximated. (This list used to include request coalescing, Memcache leases, per-user rate limit buckets and concurrency limits, load shedding by priority, fan-out multipliers and at-least-once redelivery; all of these exist now, see the `cache-lease`, `tenant-limits`, `priority-shedding` and `async-reliable` examples and the edge `fanout`.)

| Topic | Appears in | What is missing |
|---|---|---|
| Routing by key to service instances | Discord, Uber (Ringpop) | A consistent hashing strategy for the Load Balancer, and a "stateful service assigned by key". |
| Stale-while-revalidate | Instagram | Return the old value when the cache entry expires, and refresh it in the background. |
| Idempotency (deduplication) | Payment APIs (Stripe) | On a retry, recognize "already done" and return the previous result. |
| Automatic retry after rejection / queue page | Shopify | Client retry behaviour (send again a while after a 429), and a first-come-first-served waiting room. |
| CDN capacity and pre-positioning | Netflix | A CDN bandwidth limit, and a hit rate that changes over time (for example, a scenario event that changes it). |
| Geo queries | Uber | Range queries across shards such as "find nearby keys". |
