// "Find a fix": which single change to the design would have helped this run? Not advice from a table:
// every candidate change is run again in the simulator, on the same scenario and seed, and judged by
// what came out. So the list also says which sensible-looking changes do nothing, or make it worse.
//
//   1. candidates(): the settings an engineer could change on the parts of the design that were in
//      trouble (hot parts first, at most MAX_CANDIDATES). Never what the world decides: processing
//      times, error rates, a fixed hit ratio, network latency, the traffic.
//   2. every candidate runs once; compareRuns() says fixed / helps / same / worse.
//   3. no single change fixes it: pairs. Changes that belong together (a bulkhead and a fallback on
//      the same call), and the best one with the others, those on
//      the parts that are now in trouble first.
//   4. the best few run again with other seeds, next to the design as it is: a result that only
//      holds for one seed is said to be one.
//
// Pure functions plus searchFixes(), which gets the run as a function: the app gives it a pool of
// workers (src/app/fixSearch.ts), a test runs it in place.
import type { SimResult } from '../engine/index.ts';
import { edgeId, parseDesign, parseScenario, sideEdge, type Design, type DesignEdge, type ParamValue, type Scenario } from '../schema/design.ts';
import { KINDS, STORE_KINDS, resolveParams, type ResolvedParams } from '../schema/kinds.ts';
import { tx } from '../i18n/index.ts';
import { costOf } from './cost.ts';
import { recoveryS, type RunData } from './metrics.ts';

// ---------------------------------------------------------------------------------------------
// What a run came to

/** Shares are of the requests sent in the measured time (0..1). */
export interface Outcome {
  /** Requests that failed. */
  failed: number;
  /** Writes or messages lost, or on one side only: failover, split brain, dual write, dead letters. */
  lost: number;
  /** Queue messages still waiting when the run ended. */
  backlog: number;
  /** Reads that did not see the same user's own write. */
  stale: number;
  /** All of the above together: what a fix has to bring down. */
  wrong: number;
  /** Requests answered with a fallback: a success, but not the real answer. */
  degraded: number;
  p99: number;
  /** Seconds after which fewer than 5% fail for good; null: still failing at the end. */
  healthyFromS: number | null;
  costPerMonth: number;
  /** How much trouble each component was in, 0..1 (heatOf()): where a second change should go. */
  hot: Record<string, number>;
}

export function outcomeOf(run: RunData): Outcome {
  const { summary, nodes } = run.result;
  const fails = Object.values(summary.fail).reduce((a, b) => a + b, 0);
  const n = Math.max(1, summary.ok + fails);
  let lost = 0;
  let backlog = 0;
  let stale = 0;
  for (const x of Object.values(nodes)) {
    lost += (x.lostWrites ?? 0) + (x.divergentWrites ?? 0) + (x.dualWriteGaps ?? 0) + (x.asyncFail ?? 0);
    backlog += x.queueDepthEnd ?? 0;
    stale += x.rywMisses ?? 0;
  }
  const o = { failed: fails / n, lost: lost / n, backlog: backlog / n, stale: stale / n };
  const back = recoveryS(run, 0);
  return {
    ...o,
    wrong: o.failed + o.lost + o.backlog + o.stale,
    degraded: (summary.degraded ?? 0) / n,
    p99: summary.latencyMs.p99,
    healthyFromS: Number.isFinite(back) ? back : null,
    costPerMonth: costOf(run.design, run).perMonth,
    hot: Object.fromEntries(heatOf(run.result)),
  };
}

/** At most this share of requests may go wrong, and p99 may be this slow: the same limits as Find limit. */
export const OK_SHARE = 0.01;
export const OK_P99_MS = 1000;

/** What the search tries to bring down: what goes wrong, or, in a run where nothing does, the slowest requests. */
export type Goal = 'wrong' | 'slow';
export const goalOf = (base: Outcome): Goal => (base.wrong > OK_SHARE ? 'wrong' : 'slow');

export type Verdict = 'fixed' | 'helps' | 'same' | 'worse';

/** A helpful change takes away at least this share of the trouble. */
const HELPS = 0.25;

/**
 * How a changed design did next to the design as it is. `fixed` needs the limits met, at least half
 * of the trouble gone (1.1% → 0.9% is noise, not a fix), and p99 not traded away. A latency goal has
 * no limit to meet, so its best verdict is `helps`.
 */
export function compareRuns(base: Outcome, o: Outcome, goal: Goal = goalOf(base)): Verdict {
  if (goal === 'slow') {
    if (o.wrong > Math.max(OK_SHARE, base.wrong * 1.5)) return 'worse';
    if (o.p99 <= base.p99 * (1 - HELPS)) return 'helps';
    return o.p99 >= base.p99 * (1 + HELPS) ? 'worse' : 'same';
  }
  if (o.wrong <= OK_SHARE && o.wrong <= base.wrong / 2 && o.p99 <= Math.max(OK_P99_MS, base.p99 * (1 + HELPS))) return 'fixed';
  if (o.wrong <= base.wrong * (1 - HELPS)) return 'helps';
  // an error the user sees instead of data lost without a word (fencing, a dead-letter queue)
  if (base.lost > OK_SHARE && o.lost <= base.lost / 2 && o.wrong < base.wrong * 1.1) return 'helps';
  return o.wrong >= base.wrong * 1.1 + 0.005 ? 'worse' : 'same';
}

// ---------------------------------------------------------------------------------------------
// Candidate changes

/** Settings to change, by node id and by edge id (edgeId()). */
export interface FixPatch {
  nodes?: Record<string, Record<string, ParamValue>>;
  edges?: Record<string, Partial<DesignEdge>>;
}

export interface Candidate {
  /** Stable within a design: the lever and where it is applied. */
  id: string;
  lever: keyof typeof LEVERS;
  patch: FixPatch;
}

/** Each kind of change: what it is called, and why it could help (message ids). */
export const LEVERS = {
  retryBudget: { title: tx('Give retries a budget'), why: tx('Retries may add at most 10% to the calls, so they cannot multiply an overload.') },
  retryOff: { title: tx('Do not retry'), why: tx('A failed call fails once. No extra load, but a random error reaches the user.') },
  timeoutAdd: { title: tx('Add a timeout'), why: tx('A caller stops waiting for a slow dependency and gets its thread back.') },
  timeoutShort: { title: tx('Shorter timeout'), why: tx('Threads come back sooner when a dependency is slow.') },
  timeoutLong: { title: tx('Longer timeout'), why: tx('Work that is nearly done is not thrown away and sent again.') },
  throttle: { title: tx('Adaptive throttling at the caller'), why: tx('When most calls fail, the caller holds some back, so the callee can recover.') },
  bulkhead: { title: tx('Bulkhead on the call'), why: tx('A slow dependency can hold only a quarter of the threads, not all of them.') },
  fallback: { title: tx('Fallback answer'), why: tx('When the call fails, the caller answers without it. Only for a dependency the answer can do without.') },
  hedge: { title: tx('Hedged reads'), why: tx('A read with no answer yet goes to a second instance as well; the first answer wins.') },
  instances: { title: tx('Twice the instances'), why: tx('More machines share the load.') },
  slots: { title: tx('Bigger instances'), why: tx('Each instance works on twice as many requests at once. The machine needs the CPU and memory for it.') },
  replicas: { title: tx('Two more read replicas'), why: tx('Reads leave the primary. Writes do not get faster.') },
  shards: { title: tx('Twice the shards'), why: tx('Each shard holds fewer keys. One very hot key still lands on one shard.') },
  autoscale: { title: tx('Turn on autoscaling'), why: tx('Adds instances when they are busy. A new one takes minutes to boot, so a short spike is over first.') },
  shortQueue: { title: tx('Shorter queue'), why: tx('Requests that would wait too long are turned away at once, so the work done is still wanted.') },
  codel: { title: tx('Drop requests that queued too long'), why: tx('Under overload the oldest requests have given up already; CoDel does not spend work on them.') },
  lifo: { title: tx('Newest first when congested'), why: tx('The newest request still has a user waiting for it.') },
  shed: { title: tx('Shed batch requests first'), why: tx('Batch jobs are turned away first, and people keep their capacity.') },
  leastBusy: { title: tx('Send to the less busy instance'), why: tx('A slow instance gets fewer requests than the others.') },
  outlier: { title: tx('Eject failing instances'), why: tx('An instance that fails several requests in a row gets no traffic for a while.') },
  deepCheck: { title: tx('Deep health check'), why: tx('The check runs a real request, so it also finds an instance that is up but broken.') },
  parallel: { title: tx('Call dependencies in parallel'), why: tx('The request waits for the slowest call, not for the sum of all of them.') },
  outbox: { title: tx('Transactional outbox'), why: tx('The message is saved with the data and sent later, so the two cannot disagree.') },
  lease: { title: tx('Stampede protection'), why: tx('When a hot key expires, one request reads the database and the others wait for it.') },
  jitter: { title: tx('Spread the expiry times'), why: tx('Keys written together no longer expire together.') },
  cacheSize: { title: tx('A cache four times as big'), why: tx('Fewer keys are evicted, so fewer reads reach the database.') },
  failover: { title: tx('Automatic failover'), why: tx('A replica takes over when the primary goes down. Writes not copied yet are lost.') },
  fencing: { title: tx('Fence the old primary'), why: tx('After a failover the old primary refuses writes, so the data cannot split in two.') },
  readOwnWrites: { title: tx('Read your own writes from the primary'), why: tx('For a moment after a write, that user does not read a replica that lags behind.') },
  dnsFailover: { title: tx('DNS failover'), why: tx('DNS stops sending users to a target that is down.') },
  redeliver: { title: tx('Delete messages only after the work is done'), why: tx('A message comes back when its worker crashes. The work may then run twice.') },
  deadLetter: { title: tx('Move poison messages aside'), why: tx('A message that failed 5 times goes to a dead-letter queue and stops blocking the others.') },
  groups: { title: tx('More message groups'), why: tx('A stuck message blocks fewer of the others.') },
  functionLimit: { title: tx('Higher concurrency limit'), why: tx('More executions may run at once. The database behind them sees more calls too.') },
  provisioned: { title: tx('Keep environments warm'), why: tx('Requests do not wait for a cold start.') },
  rateLimit: { title: tx('Raise the rate limit'), why: tx('Fewer requests are turned away at the door, and more reach the parts behind it.') },
  perClient: { title: tx('A rate limit for each user'), why: tx('A big customer that uses up its share no longer uses up everyone else\'s.') },
  deadline: { title: tx('Pass the deadline along'), why: tx('No component works on a request whose user has given up.') },
} as const;

/**
 * Two changes on the same call that belong together: each can do nothing, or harm, on its own. A
 * bulkhead fails calls to save threads, and the fallback turns those failures into answers.
 */
const PARTNERS: [keyof typeof LEVERS, keyof typeof LEVERS][] = [
  ['bulkhead', 'fallback'],
  ['timeoutAdd', 'fallback'],
  ['timeoutShort', 'fallback'],
];

/** At most this many single changes are tried: a big design has hundreds, and most touch idle parts. */
export const MAX_CANDIDATES = 28;
/** At most this many pairs are tried. */
export const MAX_PAIRS = 12;
/** The best results run again with this many other seeds. */
export const CONFIRM_TOP = 3;
export const CONFIRM_SEEDS = 2;

/** The design with a patch applied. A patch names nodes and edges that exist. */
export function applyFix(d: Design, p: FixPatch): Design {
  return {
    ...d,
    nodes: d.nodes.map((n) => (p.nodes && Object.hasOwn(p.nodes, n.id) ? { ...n, params: { ...n.params, ...p.nodes[n.id] } } : n)),
    edges: d.edges.map((e) => (p.edges && Object.hasOwn(p.edges, edgeId(e)) ? { ...e, ...p.edges[edgeId(e)] } : e)),
  };
}

const mergeInto = <T extends object>(a: Record<string, T> = {}, b: Record<string, T> = {}): Record<string, T> => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = { ...out[k], ...v };
  return out;
};
export const mergePatches = (a: FixPatch, b: FixPatch): FixPatch => ({ nodes: mergeInto(a.nodes, b.nodes), edges: mergeInto(a.edges, b.edges) });

/** Both patches set the same setting: they are not two changes. */
function clash(a: FixPatch, b: FixPatch): boolean {
  const over = (x: Record<string, object> = {}, y: Record<string, object> = {}) =>
    Object.entries(x).some(([id, s]) => Object.hasOwn(y, id) && Object.keys(s).some((k) => Object.hasOwn(y[id], k)));
  return over(a.nodes, b.nodes) || over(a.edges, b.edges);
}

/** How much trouble each node was in, 0..1: failures that started there, a full queue, no free capacity. */
function heatOf(result: SimResult): Map<string, number> {
  const total = Math.max(1, Object.values(result.summary.fail).reduce((a, b) => a + b, 0));
  const heat = new Map<string, number>();
  for (const [id, n] of Object.entries(result.nodes)) {
    const own = Object.values(n.origin).reduce((a, b) => a + b, 0) / total;
    const busy = Math.max(0, ((n.peakUtilization ?? n.utilization ?? 0) - 0.5) * 1.6);
    const harm = (n.lostWrites ?? 0) + (n.divergentWrites ?? 0) + (n.dualWriteGaps ?? 0) + (n.asyncFail ?? 0) + (n.rywMisses ?? 0) + (n.queueDepthEnd ?? 0) > 0 ? 1 : 0;
    heat.set(id, Math.min(1, Math.max(own, busy, harm)));
  }
  return heat;
}

/**
 * The changes worth trying on this run, the parts in most trouble first. Every one gives a design
 * that passes the checks of a run and fits the scenario.
 */
export function candidates(design: Design, scenario: Scenario, result: SimResult, max = MAX_CANDIDATES): { list: Candidate[]; left: number } {
  const heat = heatOf(result);
  const found: (Candidate & { heat: number })[] = [];
  const add = (lever: keyof typeof LEVERS, at: string, h: number, patch: FixPatch) => found.push({ id: `${lever}@${at}`, lever, patch, heat: h });
  const node = new Map(design.nodes.map((n) => [n.id, n]));
  const params = new Map(design.nodes.map((n) => [n.id, resolveParams(n.kind, n.params)]));
  const calls = design.edges.filter((e) => !sideEdge(e));
  const outs = (id: string) => calls.filter((e) => e.from === id);
  const kindOf = (id: string) => node.get(id)?.kind ?? '';
  const clients = design.nodes.filter((n) => n.kind === 'client');
  const batch = clients.some((c) => params.get(c.id)!.priority === 'batch');

  // settings of a call; a queue hands its messages out and ignores them
  const live = calls.filter((e) => kindOf(e.from) !== 'queue' && (result.edges[edgeId(e)]?.calls ?? 0) > 0);
  const edgeHeat = (e: DesignEdge) => {
    const r = result.edges[edgeId(e)];
    return Math.min(1, Math.max(r ? r.fail / Math.max(1, r.calls) : 0, (heat.get(e.to) ?? 0) * 0.9));
  };
  const one = (lever: keyof typeof LEVERS, e: DesignEdge, set: Partial<DesignEdge>, bonus = 0) => add(lever, edgeId(e), Math.min(1, edgeHeat(e)) + bonus, { edges: { [edgeId(e)]: set } });
  const retrying = live.filter((e) => (e.retries ?? 0) > 0);
  // retries multiply along a path, so the change that matters is usually on every call at once
  if (retrying.length > 1) {
    const h = Math.max(...retrying.map(edgeHeat)) + 0.5;
    const all = (set: Partial<DesignEdge>): FixPatch => ({ edges: Object.fromEntries(retrying.map((e) => [edgeId(e), set])) });
    if (retrying.some((e) => !e.retryBudget)) add('retryBudget', '*', h, all({ retryBudget: 0.1 }));
    add('retryOff', '*', h, all({ retries: 0 }));
  }
  for (const e of live) {
    const to = node.get(e.to)!;
    const p = params.get(e.to)!;
    const from = kindOf(e.from);
    const working = KINDS[from]?.routing === 'plan';
    if ((e.retries ?? 0) > 0) {
      if (!e.retryBudget) one('retryBudget', e, { retryBudget: 0.1 }, retrying.length > 1 ? 0 : 0.5);
      one('retryOff', e, { retries: 0 }, retrying.length > 1 ? 0 : 0.5);
    }
    if (!e.timeoutMs) {
      if (from !== 'client') one('timeoutAdd', e, { timeoutMs: 500 });
    } else {
      if (e.timeoutMs >= 100) one('timeoutShort', e, { timeoutMs: Math.round(e.timeoutMs / 3) }, -0.1);
      one('timeoutLong', e, { timeoutMs: e.timeoutMs * 3 }, -0.1);
    }
    if (!e.throttleK && from !== 'client') one('throttle', e, { throttleK: 2 });
    const threads = slotsOf(params.get(e.from)!);
    if (!e.bulkhead && working && outs(e.from).length > 1 && threads >= 4) one('bulkhead', e, { bulkhead: Math.ceil(threads / 4) }, 0.1);
    // a store or a queue has no stand-in, and a write "answered" by a fallback did not happen
    if (e.fallback !== 'on' && e.on !== 'write' && working && !STORE_KINDS.has(to.kind) && to.kind !== 'queue' && to.kind !== 'cache') one('fallback', e, { fallback: 'on' });
    const copies = Number(p.instances ?? 0) || (Number(p.replicas ?? 0) + 1);
    if (!e.hedgeMs && !e.fanout && KINDS[to.kind].station && copies > 1 && to.kind !== 'cache' && from !== 'client' && e.on !== 'write') {
      const usual = result.nodes[e.to]?.holdMs ?? 0;
      one('hedge', e, { hedgeMs: Math.max(5, Math.round(usual * 3)) }, -0.1);
    }
  }

  for (const n of design.nodes) {
    const p = params.get(n.id)!;
    const h = heat.get(n.id) ?? 0;
    if (!result.nodes[n.id]?.arrivals) continue;
    const set = (lever: keyof typeof LEVERS, s: Record<string, ParamValue>, bonus = 0) => add(lever, n.id, h + bonus, { nodes: { [n.id]: s } });
    const twice = (k: string) => Math.min(Number(p[k]) * 2, maxOf(n.kind, k));
    if (p.instances !== undefined) set('instances', { instances: twice('instances'), ...(p.autoscale === 'on' ? { maxInstances: Math.max(Number(p.maxInstances), twice('instances')) } : {}) }, 0.2);
    if (p.concurrency !== undefined && n.kind !== 'object_storage') set('slots', { concurrency: twice('concurrency') }, 0.1);
    if (p.connections !== undefined) set('slots', { connections: twice('connections') }, 0.2);
    if (p.autoscale === 'off') set('autoscale', { autoscale: 'on', maxInstances: Math.min(1000, Number(p.instances) * 4) });
    // two slots' worth of waiting: enough for the randomness of arrivals, too short to serve the departed
    if (Number(p.queueLimit) > slotsOf(p) * 4 && KINDS[n.kind].routing !== 'leaf' && n.kind !== 'cache') set('shortQueue', { queueLimit: slotsOf(p) * 2 });
    if (p.codelTargetMs === 0) set('codel', { codelTargetMs: 5 });
    if (p.queueOrder === 'fifo') set('lifo', { queueOrder: 'adaptive_lifo' });
    if (batch && p.shedAt === 0) set('shed', { shedAt: 0.5 }, 0.2);

    switch (n.kind) {
      case 'load_balancer': {
        // it does no work itself: as hot as the instances behind it
        const near = Math.max(h, ...outs(n.id).map(edgeHeat));
        // the engine balances over the instances of every service behind it, as one pool
        const behind = outs(n.id).reduce((sum, e) => sum + Number(params.get(e.to)?.instances ?? 0), 0);
        const lb = (lever: keyof typeof LEVERS, s: Record<string, ParamValue>) => add(lever, n.id, near, { nodes: { [n.id]: s } });
        if (behind < 2) break;
        if (p.policy === 'round_robin' || p.policy === 'random') lb('leastBusy', { policy: 'least_conn' });
        if (p.outlier === 'off') lb('outlier', { outlier: 'on' });
        if (p.healthCheck !== 'deep') lb('deepCheck', { healthCheck: 'deep' });
        break;
      }
      case 'database':
      case 'sharded_db': {
        if (n.kind === 'sharded_db') set('shards', { shards: twice('shards') }, 0.2);
        const replicas = Number(p.replicas);
        set('replicas', { replicas: Math.min(15, replicas + 2) }, 0.1);
        if (p.failover === 'off') set('failover', { failover: 'auto', ...(replicas ? {} : { replicas: 1 }) });
        else if (p.fencing === 'off') set('fencing', { fencing: 'on' });
        if (replicas && p.readYourWrites === 'off' && result.nodes[n.id].rywMisses) set('readOwnWrites', { readYourWrites: 'primary' });
        break;
      }
      case 'cache': {
        if (p.mode !== 'lru') break;
        // the cache's own trouble shows at the store behind it, or beside it
        const store = Math.max(h, ...design.edges.filter((e) => e.to === n.id || e.from === n.id).flatMap((e) => (e.from === n.id ? [e.to] : outs(e.from).map((x) => x.to))).map((id) => heat.get(id) ?? 0));
        const c = (lever: keyof typeof LEVERS, s: Record<string, ParamValue>) => add(lever, n.id, store, { nodes: { [n.id]: s } });
        if (p.stampede === 'none') c('lease', { stampede: outs(n.id).some((e) => STORE_KINDS.has(kindOf(e.to))) ? 'coalesce' : 'lease' });
        if (Number(p.ttlS) > 0 && p.ttlJitter === 0) c('jitter', { ttlJitter: 0.3 });
        c('cacheSize', { capacityKeys: Math.min(maxOf('cache', 'capacityKeys'), Number(p.capacityKeys) * 4) });
        break;
      }
      case 'queue':
        if (p.delivery === 'at_most_once') set('redeliver', { delivery: 'at_least_once', maxReceives: 5 });
        else if (Number(p.maxReceives) === 0) set('deadLetter', { maxReceives: 5 });
        if (p.ordering === 'fifo') set('groups', { groups: Math.min(100000, Number(p.groups) * 8) });
        break;
      case 'function':
        set('functionLimit', { maxConcurrency: twice('maxConcurrency') });
        if (p.provisioned === 0) set('provisioned', { provisioned: Math.max(1, Math.min(Number(p.maxConcurrency), Math.ceil(((result.nodes[n.id].rps ?? 0) * (result.nodes[n.id].holdMs ?? 50)) / 1000))) });
        break;
      case 'rate_limiter':
        if (p.limit !== 'concurrency') set('rateLimit', { ratePerSec: Number(p.ratePerSec) * 2 });
        if (p.scope === 'global' && clients.length > 1) set('perClient', { scope: 'per_client' });
        break;
      case 'dns':
        if (p.failover === 'off' && outs(n.id).length > 1) add('dnsFailover', n.id, 1, { nodes: { [n.id]: { failover: 'on' } } });
        break;
    }
    const down = outs(n.id).map((e) => kindOf(e.to));
    if (p.outbox === 'off' && down.includes('queue') && down.some((k) => STORE_KINDS.has(k))) set('outbox', { outbox: 'on' });
    if (p.calls === 'sequential' && down.filter((k) => k !== 'queue' && k !== 'cache').length > 1 && !down.includes('cache')) set('parallel', { calls: 'parallel' });
  }
  const loose = clients.filter((c) => params.get(c.id)!.deadline === 'off');
  if (loose.length) add('deadline', '*', Math.max(0, ...heat.values()), { nodes: Object.fromEntries(loose.map((c) => [c.id, { deadline: 'propagate' }])) });

  const valid = found.filter((c) => {
    const r = parseDesign(applyFix(design, c.patch));
    return r.ok && parseScenario(scenario, r.value).ok && changes(design, c.patch, params);
  });
  // a stable sort: parts in the same trouble keep the order above. Idle parts (heat 0) come last.
  valid.sort((a, b) => b.heat - a.heat);
  // one kind of change on many parts must not push every other kind out: its later uses wait
  const uses = new Map<string, number>();
  const first: typeof valid = [];
  const later: typeof valid = [];
  for (const c of valid) {
    const k = uses.get(c.lever) ?? 0;
    uses.set(c.lever, k + 1);
    (k < 2 ? first : later).push(c);
  }
  const all = [...first, ...later];
  return { list: all.slice(0, max).map(({ heat: _h, ...c }) => c), left: Math.max(0, all.length - max) };
}

/** Slots one instance has (threads, connections). */
const slotsOf = (p: ResolvedParams): number => Number(p.concurrency ?? p.connections ?? 1);
const maxOf = (kind: string, k: string): number => {
  const s = KINDS[kind].params[k];
  return 'max' in s ? s.max : Infinity;
};
/** The patch sets something to another value than it has (a doubled value can be at its maximum already). */
function changes(d: Design, p: FixPatch, params: Map<string, ResolvedParams>): boolean {
  return Object.entries(p.nodes ?? {}).some(([id, s]) => Object.entries(s).some(([k, v]) => params.get(id)?.[k] !== v))
    || d.edges.some((e) => Object.entries(p.edges?.[edgeId(e)] ?? {}).some(([k, v]) => (e as unknown as Record<string, unknown>)[k] !== v));
}

// ---------------------------------------------------------------------------------------------
// The search

export interface Tried {
  id: string;
  /** One change, or the two of a pair. */
  parts: Candidate[];
  patch: FixPatch;
  outcome: Outcome;
  verdict: Verdict;
  /** With other seeds: how many runs, this one included, and in how many it did as well. */
  seeds?: { held: number; of: number };
}

export interface FixReport {
  goal: Goal;
  base: Outcome;
  /** Best first. */
  tried: Tried[];
  /** Candidates not tried: the design has more than MAX_CANDIDATES. */
  left: number;
  /** No single change was enough, so pairs were tried. */
  paired: boolean;
}

export type Phase = 'single' | 'pairs' | 'confirm';
export interface FixProgress { phase: Phase; done: number; of: number; report: FixReport }

const ORDER: Record<Verdict, number> = { fixed: 0, helps: 1, same: 2, worse: 3 };

/**
 * Best first. Among the fixes: one that gives real answers before one that degrades them, then the
 * cheapest. Among the rest: what gets closest to the goal.
 */
export function rank(list: Tried[], goal: Goal): Tried[] {
  const shaky = (x: Tried) => (x.seeds && x.seeds.held < x.seeds.of ? 1 : 0);
  const left = (x: Tried) => (goal === 'slow' ? x.outcome.p99 : x.outcome.wrong);
  // differences below this are noise: the cheaper one wins
  const step = (x: Tried) => (goal === 'slow' ? Math.round(Math.log(Math.max(1, left(x))) / 0.1) : Math.round(left(x) / 0.01));
  return [...list].sort((a, b) =>
    ORDER[a.verdict] - ORDER[b.verdict]
    || shaky(a) - shaky(b)
    || (a.verdict === 'fixed' ? Number(a.outcome.degraded > OK_SHARE) - Number(b.outcome.degraded > OK_SHARE) || a.parts.length - b.parts.length : step(a) - step(b))
    || Math.round(a.outcome.costPerMonth) - Math.round(b.outcome.costPerMonth)
    || left(a) - left(b));
}

/**
 * Tries the changes on a finished run. `evaluate` runs a design on a scenario; the calls of a phase
 * are made together, so it can run them side by side. `onProgress` sees the list grow.
 */
export async function searchFixes(
  run: RunData,
  evaluate: (d: Design, s: Scenario) => Promise<Outcome>,
  onProgress?: (p: FixProgress) => void,
  max = MAX_CANDIDATES,
): Promise<FixReport> {
  const base = outcomeOf(run);
  const goal = goalOf(base);
  const { list, left } = candidates(run.design, run.scenario, run.result, max);
  let tried: Tried[] = [];
  let paired = false;
  const report = (): FixReport => ({ goal, base, tried: rank(tried, goal), left, paired });

  const tryAll = async (phase: Phase, jobs: { parts: Candidate[]; patch: FixPatch }[], keep: (x: Tried) => boolean) => {
    let done = 0;
    onProgress?.({ phase, done, of: jobs.length, report: report() });
    await Promise.all(jobs.map(async ({ parts, patch }) => {
      const outcome = await evaluate(applyFix(run.design, patch), run.scenario);
      const x: Tried = { id: parts.map((c) => c.id).join(' + '), parts, patch, outcome, verdict: compareRuns(base, outcome, goal) };
      if (keep(x)) tried = [...tried, x];
      onProgress?.({ phase, done: ++done, of: jobs.length, report: report() });
    }));
  };

  await tryAll('single', list.map((c) => ({ parts: [c], patch: c.patch })), () => true);

  // no single change is enough: changes that belong together, then the best one with the others
  const ranked = rank(tried, goal);
  const best = ranked[0];
  if (goal === 'wrong' && best && best.verdict !== 'fixed') {
    const pairs: [Candidate, Candidate][] = [];
    const at = (c: Candidate) => c.id.slice(c.id.indexOf('@'));
    for (const [a, b] of PARTNERS) for (const x of list) for (const y of list) if (x.lever === a && y.lever === b && at(x) === at(y)) pairs.push([x, y]);
    if (best.verdict === 'helps') {
      // with the first problem out of the way the trouble moves on: the parts that are hot in the best
      // run come first, not those that were hot in the run as it is
      const target = new Map(run.design.edges.map((e) => [edgeId(e), e.to]));
      const heat = (x: Tried) => Math.max(0, ...[...Object.keys(x.patch.nodes ?? {}), ...Object.keys(x.patch.edges ?? {}).map((e) => target.get(e)!)].map((id) => best.outcome.hot[id] ?? 0));
      const others = ranked
        .filter((x) => x !== best && !clash(x.patch, best.patch) && x.verdict !== 'worse')
        .sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || heat(b) - heat(a))
        .slice(0, MAX_PAIRS);
      for (const x of others) if (!pairs.some((p) => p.includes(best.parts[0]) && p.includes(x.parts[0]))) pairs.push([best.parts[0], x.parts[0]]);
    }
    const alone = new Map(tried.map((x) => [x.id, x.outcome.wrong]));
    paired = pairs.length > 0;
    // a pair is worth showing only when it does clearly better than either of its changes alone
    if (paired) await tryAll('pairs', pairs.slice(0, MAX_PAIRS).map((p) => ({ parts: p, patch: mergePatches(p[0].patch, p[1].patch) })), (x) =>
      (x.verdict === 'fixed' || x.verdict === 'helps') && x.outcome.wrong <= Math.min(...x.parts.map((c) => alone.get(c.id)!)) * (1 - HELPS));
  }

  // the best few with other seeds, each next to the design as it is with that seed
  const top = rank(tried, goal).filter((x) => x.verdict === 'fixed' || x.verdict === 'helps').slice(0, CONFIRM_TOP);
  if (top.length) {
    const seed = run.scenario.seed ?? 1;
    const seeds = Array.from({ length: CONFIRM_SEEDS }, (_, i) => ({ ...run.scenario, seed: (seed + 101 * (i + 1)) % 2 ** 31 }));
    const of = seeds.length * (top.length + 1);
    let done = 0;
    const tick = <T>(x: T): T => (onProgress?.({ phase: 'confirm', done: ++done, of, report: report() }), x);
    onProgress?.({ phase: 'confirm', done, of, report: report() });
    const bases = seeds.map((s) => evaluate(run.design, s).then(tick));
    await Promise.all(top.map(async (x) => {
      const again = await Promise.all(seeds.map((s) => evaluate(applyFix(run.design, x.patch), s).then(tick)));
      const b = await Promise.all(bases);
      // as good as the verdict says, with this seed too
      const held = again.filter((o, i) => ORDER[compareRuns(b[i], o, goal)] <= ORDER[x.verdict]).length;
      tried = tried.map((y) => (y.id === x.id ? { ...y, seeds: { held: held + 1, of: seeds.length + 1 } } : y));
    }));
  }
  return report();
}

