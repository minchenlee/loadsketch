// Where a component added with one click goes, and what it is connected to. Pure: no DOM, no store
// (tests/place.test.ts).
import { KINDS } from '../schema/kinds.ts';

export interface Placed {
  id: string;
  kind: string;
  x: number;
  y: number;
}
export interface Link {
  from: string;
  to: string;
}

/** A card with the figures of a run on it, plus the space its line labels need. */
export const CARD = { w: 200, h: 120 };
const GAP = { x: 130, y: 30 };

/** Whether a call from one kind to another does something: a line the design check would not reject or call useless. */
export function canCall(from: string, to: string): boolean {
  if (to === 'client' || !KINDS[from] || !KINDS[to] || KINDS[from].routing === 'leaf') return false;
  // a queue hands messages to something that works on them
  if (from === 'queue') return KINDS[to].routing === 'plan' && to !== 'cache';
  return true;
}

/** Kinds that send every request on to one place: a second line out would split their traffic. */
const ONE_WAY = new Set(['client', 'cdn', 'rate_limiter', 'circuit_breaker']);

/**
 * The component a new one is called by when it is added while `selected` is selected, or null when no
 * answer is the obvious one. Usually the selected component itself. A cache or a store calls nothing
 * (a cache in front of a database is a choice the user makes by drawing the line), so what is added
 * after it goes to the component that calls it: users, load balancer, API, cache, database, one click
 * each, gives a three-tier site.
 */
export function callerFor(kind: string, selected: string | null, nodes: Pick<Placed, 'id' | 'kind'>[], links: Link[]): string | null {
  const kindOf = (id: string) => nodes.find((n) => n.id === id)?.kind;
  const takes = (id: string) => {
    const k = kindOf(id);
    if (!k || !canCall(k, kind)) return false;
    // a worker takes its work from a queue
    if (kind === 'worker' && k !== 'queue') return false;
    return !(ONE_WAY.has(k) && links.some((l) => l.from === id));
  };
  const own = selected === null ? undefined : kindOf(selected);
  if (selected === null || own === undefined) return null;
  if (own !== 'cache' && KINDS[own]?.routing !== 'leaf') return takes(selected) ? selected : null;
  const callers = links.filter((l) => l.to === selected).map((l) => l.from);
  return callers.length === 1 && takes(callers[0]) ? callers[0] : null;
}

/** The free place nearest to `want` for a card: the place itself, else below and above it, then further out. */
export function freeSpot(want: { x: number; y: number }, nodes: Pick<Placed, 'x' | 'y'>[]): { x: number; y: number } {
  const free = (x: number, y: number) => nodes.every((n) => Math.abs(n.x - x) >= CARD.w + 20 || Math.abs(n.y - y) >= CARD.h);
  const dy = CARD.h + GAP.y;
  const dx = CARD.w + GAP.x;
  for (let col = 0; col <= nodes.length; col++) {
    for (let row = 0; row <= nodes.length; row++) {
      for (const y of row ? [want.y + row * dy, want.y - row * dy] : [want.y]) {
        if (free(want.x + col * dx, y)) return { x: want.x + col * dx, y };
      }
      // two rows off is far enough to look in the next column first
      if (row === 2 && col < nodes.length) break;
    }
  }
  return want;
}

/** The place for a component called by `caller`: the next column, on its row when that is free. */
export const besideCaller = (caller: Pick<Placed, 'x' | 'y'>, nodes: Pick<Placed, 'x' | 'y'>[]) => freeSpot({ x: caller.x + CARD.w + GAP.x, y: caller.y }, nodes);
