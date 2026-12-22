// Where a component added with one click goes, and what it is connected to (src/app/place.ts).
import { describe, expect, it } from 'vitest';
import { besideCaller, CARD, callerFor, canCall, freeSpot, type Link, type Placed } from '../src/app/place.ts';

/** Clicks one kind after another, each time with the last one selected, as the palette does. */
function click(kinds: string[]) {
  const nodes: Placed[] = [];
  const links: Link[] = [];
  let selected: string | null = null;
  for (const kind of kinds) {
    const from = callerFor(kind, selected, nodes, links);
    const caller = nodes.find((n) => n.id === from);
    const at = caller ? besideCaller(caller, nodes) : freeSpot({ x: 0, y: 0 }, nodes);
    const id = `${kind}${nodes.length}`;
    nodes.push({ id, kind, ...at });
    if (from) links.push({ from, to: id });
    selected = id;
  }
  return { nodes, links: links.map((l) => `${l.from}>${l.to}`) };
}
const apart = (nodes: Placed[]) => nodes.every((a, i) => nodes.every((b, j) => i === j || Math.abs(a.x - b.x) >= CARD.w || Math.abs(a.y - b.y) >= CARD.h));

describe('clicking components one after another', () => {
  it('users, load balancer, API, cache, database, queue, worker: a connected site with no card on another', () => {
    const { nodes, links } = click(['client', 'load_balancer', 'service', 'cache', 'database', 'queue', 'worker']);
    expect(links).toEqual(['client0>load_balancer1', 'load_balancer1>service2', 'service2>cache3', 'service2>database4', 'service2>queue5', 'queue5>worker6']);
    expect(apart(nodes)).toBe(true);
  });
  it('connects nothing when the answer is not plain', () => {
    expect(click(['client', 'worker']).links).toEqual([]); // a worker takes its work from a queue
    expect(click(['service', 'client']).links).toEqual([]); // nothing calls the users
    expect(click(['queue', 'database']).links).toEqual([]); // a queue feeds what works on messages
    expect(callerFor('service', null, [{ id: 'c', kind: 'client' }], [])).toBeNull();
  });
  it('does not split the traffic of a component that sends everything one way', () => {
    const nodes = [{ id: 'c', kind: 'client' }, { id: 'a', kind: 'service' }];
    expect(callerFor('service', 'c', nodes, [{ from: 'c', to: 'a' }])).toBeNull();
  });
  it('after a store with two callers, it does not guess which one', () => {
    const nodes = [{ id: 'a', kind: 'service' }, { id: 'b', kind: 'service' }, { id: 'd', kind: 'database' }];
    expect(callerFor('cache', 'd', nodes, [{ from: 'a', to: 'd' }, { from: 'b', to: 'd' }])).toBeNull();
  });
});

it('canCall: no line the design check rejects or calls useless', () => {
  expect(canCall('database', 'service')).toBe(false);
  expect(canCall('service', 'client')).toBe(false);
  expect(canCall('queue', 'worker')).toBe(true);
  expect(canCall('cache', 'database')).toBe(true); // read-through: drawn by hand, not guessed
});

it('freeSpot: the place asked for when it is free, always a free one on a crowded canvas', () => {
  expect(freeSpot({ x: 5, y: 7 }, [])).toEqual({ x: 5, y: 7 });
  const nodes: Placed[] = [];
  for (let i = 0; i < 40; i++) nodes.push({ id: `${i}`, kind: 'service', ...freeSpot({ x: 0, y: 0 }, nodes) });
  expect(apart(nodes)).toBe(true);
});
