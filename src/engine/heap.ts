// The queue of timed events: the earliest first, ties in insertion order, so runs are deterministic.
//
// An event is an action and its argument, so a hot path needs no closure per event. Most events are
// due a fixed time after they were added (a network trip, a timeout), so they are already in order:
// they go to a lane, a plain first-in first-out ring, and only the head of each lane is in the heap.
// The heap stays as small as the number of lanes plus the work in progress, however many timeouts wait.

/** What to do when an event is due. Its argument is what was given to push(). */
export type Action = (arg: unknown) => void;

const FIRST_CAP = 64;

/** Events that are added in time order. Made by EventQueue.lane(). */
export class Lane {
  t = new Float64Array(FIRST_CAP);
  s = new Float64Array(FIRST_CAP);
  f: (Action | null)[] = new Array<Action | null>(FIRST_CAP).fill(null);
  a: unknown[] = new Array<unknown>(FIRST_CAP).fill(null);
  /** Positions of the first event and after the last one; they only grow (index = position & mask). */
  head = 0;
  tail = 0;
  /** Time of the newest event: an earlier one cannot join. */
  last = -Infinity;

  grow(): void {
    const cap = this.f.length;
    const t = new Float64Array(cap * 2);
    const s = new Float64Array(cap * 2);
    const f = new Array<Action | null>(cap * 2).fill(null);
    const a = new Array<unknown>(cap * 2).fill(null);
    for (let p = this.head; p < this.tail; p++) {
      const from = p & (cap - 1);
      const to = p & (cap * 2 - 1);
      t[to] = this.t[from];
      s[to] = this.s[from];
      f[to] = this.f[from];
      a[to] = this.a[from];
    }
    this.t = t;
    this.s = s;
    this.f = f;
    this.a = a;
  }
}

export class EventQueue {
  // the heap: time, insertion number, and the slot that holds the action (numbers only, cheap to move)
  private ht = new Float64Array(FIRST_CAP);
  private hs = new Float64Array(FIRST_CAP);
  private hk = new Int32Array(FIRST_CAP);
  private n = 0;
  private seq = 0;
  /** Per slot: its action and argument; for the head of a lane, the lane. */
  private f: (Action | null)[] = [];
  private a: unknown[] = [];
  private lanes: (Lane | null)[] = [];
  private free: number[] = [];
  private byDelay = new Map<number, Lane>();
  /** The event next() took: its action (null: it was cancelled) and argument. */
  action: Action | null = null;
  arg: unknown = null;

  /** The lane for events due `delay` ms after they are added. */
  lane(delay: number): Lane {
    let l = this.byDelay.get(delay);
    if (!l) this.byDelay.set(delay, (l = new Lane()));
    return l;
  }

  push(t: number, f: Action, a: unknown = null): void {
    this.add(t, this.seq++, this.slot(f, a, null));
  }

  /**
   * Add an event to a lane. Returns its position, for cancel(). An event earlier than the lane's
   * newest one goes to the heap instead (-1: it cannot be cancelled, only ignored when it is due).
   */
  pushLane(l: Lane, t: number, f: Action, a: unknown): number {
    if (t < l.last) {
      this.push(t, f, a);
      return -1;
    }
    l.last = t;
    if (l.tail - l.head === l.f.length) l.grow();
    const p = l.tail++;
    const i = p & (l.f.length - 1);
    const s = this.seq++;
    l.t[i] = t;
    l.s[i] = s;
    l.f[i] = f;
    l.a[i] = a;
    if (p === l.head) this.add(t, s, this.slot(null, null, l));
    return p;
  }

  /** The event is not needed any more: it still passes (and counts as an event), but holds nothing and does nothing. */
  cancel(l: Lane, p: number): void {
    if (p < l.head) return;
    const i = p & (l.f.length - 1);
    l.f[i] = null;
    l.a[i] = null;
  }

  peekTime(): number {
    return this.n ? this.ht[0] : Infinity;
  }

  /** Take the earliest event into `action` and `arg`; returns its time. The queue must not be empty. */
  next(): number {
    const t = this.ht[0];
    const k = this.hk[0];
    const l = this.lanes[k];
    if (l === null) {
      this.action = this.f[k];
      this.arg = this.a[k];
      this.f[k] = null;
      this.a[k] = null;
      this.free.push(k);
      this.dropTop();
      return t;
    }
    const mask = l.f.length - 1;
    const i = l.head++ & mask;
    this.action = l.f[i];
    this.arg = l.a[i];
    l.f[i] = null;
    l.a[i] = null;
    if (l.head < l.tail) {
      const j = l.head & mask;
      this.sink(l.t[j], l.s[j], k);
    } else {
      this.lanes[k] = null;
      this.free.push(k);
      this.dropTop();
    }
    return t;
  }

  private slot(f: Action | null, a: unknown, l: Lane | null): number {
    if (this.free.length) {
      const k = this.free.pop()!;
      this.f[k] = f;
      this.a[k] = a;
      this.lanes[k] = l;
      return k;
    }
    this.f.push(f);
    this.a.push(a);
    this.lanes.push(l);
    return this.f.length - 1;
  }

  private add(t: number, s: number, k: number): void {
    let i = this.n++;
    if (i === this.ht.length) this.growHeap();
    const { ht, hs, hk } = this;
    while (i > 0) {
      const p = (i - 1) >> 1;
      // the new event has the highest insertion number, except a lane's next head: compare both
      if (ht[p] < t || (ht[p] === t && hs[p] < s)) break;
      ht[i] = ht[p];
      hs[i] = hs[p];
      hk[i] = hk[p];
      i = p;
    }
    ht[i] = t;
    hs[i] = s;
    hk[i] = k;
  }

  private growHeap(): void {
    const ht = new Float64Array(this.ht.length * 2);
    const hs = new Float64Array(ht.length);
    const hk = new Int32Array(ht.length);
    ht.set(this.ht);
    hs.set(this.hs);
    hk.set(this.hk);
    this.ht = ht;
    this.hs = hs;
    this.hk = hk;
  }

  private dropTop(): void {
    const m = --this.n;
    if (m > 0) this.sink(this.ht[m], this.hs[m], this.hk[m]);
  }

  /** Put an event at the top and move it down to its place. */
  private sink(t: number, s: number, k: number): void {
    const { ht, hs, hk, n } = this;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      const r = c + 1;
      if (r < n && (ht[r] < ht[c] || (ht[r] === ht[c] && hs[r] < hs[c]))) c = r;
      if (t < ht[c] || (t === ht[c] && s < hs[c])) break;
      ht[i] = ht[c];
      hs[i] = hs[c];
      hk[i] = hk[c];
      i = c;
    }
    ht[i] = t;
    hs[i] = s;
    hk[i] = k;
  }
}
