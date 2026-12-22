# Real service architectures: Instagram, Uber, Netflix

This file explains the 3 examples in the "Real service architectures" category of the example browser. They differ from the [concept examples](examples-saas.md): a concept example takes one point, while these 3 draw the whole architecture (14–17 components) and use one scenario to show how a failure spreads between components.

| Example | Year | Components | Scenario | Scenario result | After the change |
|---|---|---|---|---|---|
| [`saas-instagram`](#instagram-2011) | 2011 | 16 | A deploy restarts 3 Memcached nodes, which come back cold | 7.30% errors, p99 853 ms | PostgreSQL connections 2: 0% errors |
| [`saas-uber`](#uber-2015) | 2015 | 14 | Traffic climbs to 3×, one geo index replica gets 5× slower | 3,403 failures (0.79%) | Max acceptable lag 500 ms: about 50 failures |
| [`saas-netflix`](#netflix-2016) | 2016 | 17 | Chaos Kong: us-east off for 60 seconds | 9.15% errors, 27.5% of browse API calls fail | Fallback + TTL 5 s + 4 recommendation machines: 1.9% errors |

Two things first:

- Components and edges are drawn from public sources, but machine counts, rps and milliseconds are scaled down so a run finishes in a few seconds on a laptop.
- Each example's "Simplified" sticky note says which parts are not simulated.

To run one:

```sh
node cli/loadsketch.ts run examples/designs/saas-netflix.json --scenario examples/scenarios/saas-netflix.json
```

All numbers below use seed 1. In the app, the "Try it" sticky note has the same steps.

---

## Instagram 2011

File: `saas-instagram.json`, scenario "A deploy restarts 3 Memcached nodes at second 30, and they come back cold" (3,000 rps, 90 seconds). App requests are split by API: feed 81%, geo search 9%, upload 10%; "load photo" users go only through CloudFront.

### Architecture

App → Route53 → Amazon ELB (terminates SSL) → NGINX → a pool of Django. Django calls different downstreams per API: feed reads Memcached, PostgreSQL and Redis; geo search queries Solr; upload writes PostgreSQL and S3, then queues work in Gearman. Data lives in PostgreSQL with 12 shards, behind 6 Memcached nodes; Redis holds feeds and sessions; geo search uses Solr; photos are in S3 + CloudFront; sharing and fan-out go into Gearman and are handled by Python workers.

Sources:

- Instagram Engineering, *What Powers Instagram: Hundreds of Instances, Dozens of Technologies*: <https://instagram-engineering.com/what-powers-instagram-hundreds-of-instances-dozens-of-technologies-adf2e22da2ad>
- Instagram Engineering, *Sharding & IDs at Instagram*: <https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c>
- Nishtala et al., *Scaling Memcache at Facebook* (NSDI 2013, leases): <https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala>

### What the scenario shows

Without events there are no errors and the hit rate is about 81%. At second 30 half of Memcached comes back empty: over the run the hit rate drops to 66%, the misses hit PostgreSQL, and the shards are saturated. Django's threads all wait on the database. The error rate is 7.30%, p99 853 ms. Per API: feed and upload each fail about 13% (1,692 failed uploads), because they share the database; geo search goes to Solr and doesn't fail, but its p99 also reaches about 0.9 seconds, because it shares the same Django threads as feed. Photo loads go through CloudFront and are not affected.

### Try it

1. Set PostgreSQL's "connections" to 2 (like a bigger pgbouncer pool): errors go to zero.
2. Set it back to 1 and change Memcached's stampede protection to lease: that doesn't solve it. Errors drop to about 3.9%, but p99 stretches to about 1.8 seconds. A lease solves "many requests read the same key at once"; here half the cache is empty and each request reads its own key, so requests waiting on a lease only hold their threads longer.

---

## Uber 2015

File: `saas-uber.json`, scenario "New Year's Eve: traffic climbs to 3×, and at second 60 one geo index replica gets 5× slower" (2,000 rps, 90 seconds, 30% reads).

### Architecture

Driver and rider apps → API gateway. Location updates are written to a geo index sharded by S2 cell (8 shards, 2 replicas each). For a ride request, DISCO reads the geo index to find nearby cars, asks for route/ETA, dispatches through Supply, records the request in Demand, and keeps state in Riak. Work after a trip goes into a queue, and post-trip workers handle ratings, email and payment.

Sources:

- High Scalability, *How Uber Scales Their Real-Time Market Platform* (Matt Ranney, QCon London 2015): <https://highscalability.com/how-uber-scales-their-real-time-market-platform/>
- InfoQ talk video: <https://www.infoq.com/presentations/uber-market-platform/>
- Uber Engineering, *Ringpop*: <https://www.uber.com/blog/ringpop-open-source-nodejs-library/>

### What the scenario shows

At 3× traffic the busiest shard reaches about 92%. At second 60 one replica of shard 0 gets 5× slower: it has to answer reads and also apply every replicated write, and it soon falls behind. Requests that read from it time out or are rejected: 3,403 failures (0.79%).

### Try it

1. Delete the event at second 60 and set the shard count to 16: the busiest shard drops to about 50%. Only more shards can spread the write load.
2. Go back to 8 shards and set replicas to 4: the busiest is still about 91%. More replicas only spread reads.
3. Put the event back and set the geo index's "max acceptable lag" to 500 ms: DISCO skips the lagging replica, and failures drop to about 50.

---

## Netflix 2016

File: `saas-netflix.json`, scenario "Chaos Kong: us-east off for 60 seconds from second 30" (3,000 rps, 120 seconds, 90% reads).

### Architecture

Video streaming (two thirds of the traffic) goes through Open Connect; the caches in ISP data centers go back to the S3 masters only on a miss. Browse and pre-play APIs are split between us-east and us-west by DNS. Each region has Zuul → API service → EVCache/Cassandra, with the recommendation service wrapped in Hystrix. DNS failover is on: 10 seconds to detect, TTL 60 seconds.

Sources:

- Netflix Tech Blog, *Caching for a Global Netflix*: <https://netflixtechblog.com/caching-for-a-global-netflix-7bcc457012f1>
- Zuul wiki: <https://github.com/Netflix/zuul/wiki>
- Hystrix wiki: <https://github.com/Netflix/Hystrix/wiki>
- Open Connect: <https://openconnect.netflix.com/>

### What the scenario shows

Without events the error rate is 0.02%. With us-east off, video streaming does not fail; 27.5% of browse API calls fail, and the error rate over the run is 9.15%. The failures are of three kinds:

- Sent to the dead region (18,160): DNS takes 10 seconds to detect, and after that devices' DNS caches still send to us-east until the TTL expires.
- Timeouts (7,511) and open breakers (4,577): all traffic piles into us-west, the recommendation service is saturated, and it goes past Hystrix's 300 ms.

### Try it

Change these in order, keeping each previous step:

| Step | Error rate | p99 | Notes |
|---|---|---|---|
| Original scenario | 9.15% | 961 ms | |
| 1. Turn on "fallback" on both API→Hystrix edges | 5.49% | 1,197 ms | A failed recommendation returns a default list, about 12,000 fallback responses |
| 2. Set the DNS TTL to 5 seconds | 2.81% | 2,761 ms | Requests to the dead region drop to 6,194; traffic moves to us-west sooner and queues grow |
| 3. Set the recommendation service to 4 machines in both regions | 1.87% | 202 ms | Each region has the capacity to take all the traffic; what is left is the 10 seconds of detection |

Changing only the TTL, without fallback, gives a 9.95% error rate, which is worse: traffic reaches us-west sooner and the recommendation service saturates earlier.

### What is simplified

- Only two regions are drawn (Netflix has three).
- Cross-region replication of EVCache and Cassandra is not simulated. The thundering herd from caches going cold on a region switch can't be simulated, and that is exactly why the original article replicates across regions.
- A real region evacuation moves traffic gradually with Zuul and DNS together; here there is only DNS failover.
