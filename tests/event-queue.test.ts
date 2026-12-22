// The event queue (src/engine/heap.ts) and the LRU cache (src/engine/lru.ts) against the plain
// versions they stand for: a sorted list, and a Map.
import { describe, expect, it } from 'vitest';
import { EventQueue } from '../src/engine/heap.ts';
import { LruCache } from '../src/engine/lru.ts';
import { makeRng } from '../src/engine/rng.ts';

describe('event queue', () => {
  it('takes events by time, ties in the order they were added, from the heap and the lanes; a cancelled one passes empty', () => {
    const r = makeRng(1, 'queue');
    const q = new EventQueue();
    const delays = [0, 5, 5, 40, 300];
    const act = (): void => {};
    /** The plain version: every event, sorted by time then number. */
    const all: { t: number; s: number; off: boolean }[] = [];
    let now = 0;
    for (let i = 0; i < 40_000; i++) {
      // more in than out at first, then the other way, so the rings grow, wrap and empty
      if (r() < (i < 20_000 ? 0.6 : 0.4) || !all.length) {
        const e = { t: 0, s: i, off: false };
        if (r() < 0.3) {
          e.t = now + Math.floor(r() * 50);
          q.push(e.t, act, e);
        } else {
          const d = delays[Math.floor(r() * delays.length)];
          e.t = now + d;
          const lane = q.lane(d);
          const at = q.pushLane(lane, e.t, act, e);
          if (r() < 0.4) {
            q.cancel(lane, at);
            e.off = true;
          }
        }
        all.push(e);
      } else {
        const first = all.reduce((a, b) => (b.t < a.t || (b.t === a.t && b.s < a.s) ? b : a));
        all.splice(all.indexOf(first), 1);
        expect(q.peekTime()).toBe(first.t);
        now = q.next();
        expect(now).toBe(first.t);
        expect(q.action).toBe(first.off ? null : act);
        expect(q.arg).toBe(first.off ? null : first);
      }
    }
  });

  it('an event earlier than the newest one of its lane still comes at its time', () => {
    const q = new EventQueue();
    const lane = q.lane(10);
    const act = (): void => {};
    q.pushLane(lane, 10, act, 'a');
    expect(q.pushLane(lane, 4, act, 'b')).toBe(-1);
    expect([q.next(), q.arg, q.next(), q.arg]).toEqual([4, 'b', 10, 'a']);
    expect(q.peekTime()).toBe(Infinity);
    // the position of an event that is gone cancels nothing
    q.pushLane(lane, 20, act, 'c');
    q.cancel(lane, 0);
    q.next();
    expect(q.arg).toBe('c');
  });
});

describe('LRU cache', () => {
  it('keeps and drops the same keys as a Map whose keys move to the end when they are used', () => {
    const r = makeRng(2, 'lru');
    const cap = 300;
    const c = new LruCache(cap);
    const m = new Map<number, number>();
    for (let now = 0; now < 60_000; now++) {
      const key = Math.floor(r() * 900);
      const what = r();
      if (what < 0.5) {
        const until = m.get(key);
        const hit = until !== undefined && until > now;
        m.delete(key);
        if (hit) m.set(key, until);
        expect(c.hit(key, now)).toBe(hit);
      } else if (what < 0.95) {
        const until = r() < 0.2 ? Infinity : now + Math.floor(r() * 2000);
        m.delete(key);
        m.set(key, until);
        if (m.size > cap) m.delete(m.keys().next().value!);
        c.put(key, until);
      } else if (what < 0.9999) {
        m.delete(key);
        c.delete(key);
      } else {
        m.clear();
        c.clear();
      }
    }
  });
});
