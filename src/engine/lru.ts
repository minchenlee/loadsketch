// The keys of an LRU cache and when each one expires, from the least to the most recently used.
//
// A Map alone can do this (delete and set again moves a key to the end), but that rewrites its hash
// table on every hit. Here the order is a linked list in number arrays: a hit is one lookup.

const FIRST_CAP = 256;
const NONE = -1;

export class LruCache {
  private slots = new Map<number, number>();
  private cap: number;
  /** Per slot: its key, when it expires (ms), and its neighbours in order of use. */
  private keys = new Int32Array(FIRST_CAP);
  private until = new Float64Array(FIRST_CAP);
  private older = new Int32Array(FIRST_CAP);
  private newer = new Int32Array(FIRST_CAP);
  private oldest = NONE;
  private newest = NONE;
  private free: number[] = [];
  private used = 0;

  /** `cap`: the most keys it keeps. */
  constructor(cap: number) {
    this.cap = cap;
  }

  /** Read a key: true when it is there and has not expired (it is now the most recently used). An expired one is dropped. */
  hit(key: number, now: number): boolean {
    const i = this.slots.get(key);
    if (i === undefined) return false;
    if (this.until[i] <= now) {
      this.drop(key, i);
      return false;
    }
    this.toNewest(i);
    return true;
  }

  /** Put a key (again), as the most recently used; the least recently used one makes room when it is full. */
  put(key: number, until: number): void {
    let i = this.slots.get(key);
    if (i === undefined) {
      if (this.slots.size >= this.cap) this.drop(this.keys[this.oldest], this.oldest);
      i = this.free.length ? this.free.pop()! : this.used++;
      if (i === this.keys.length) this.grow();
      this.slots.set(key, i);
      this.keys[i] = key;
      this.link(i);
    } else this.toNewest(i);
    this.until[i] = until;
  }

  delete(key: number): void {
    const i = this.slots.get(key);
    if (i !== undefined) this.drop(key, i);
  }

  clear(): void {
    this.slots.clear();
    this.free = [];
    this.used = 0;
    this.oldest = NONE;
    this.newest = NONE;
  }

  private drop(key: number, i: number): void {
    this.slots.delete(key);
    this.unlink(i);
    this.free.push(i);
  }

  private toNewest(i: number): void {
    if (i === this.newest) return;
    this.unlink(i);
    this.link(i);
  }

  private link(i: number): void {
    this.older[i] = this.newest;
    this.newer[i] = NONE;
    if (this.newest === NONE) this.oldest = i;
    else this.newer[this.newest] = i;
    this.newest = i;
  }

  private unlink(i: number): void {
    const o = this.older[i];
    const n = this.newer[i];
    if (o === NONE) this.oldest = n;
    else this.newer[o] = n;
    if (n === NONE) this.newest = o;
    else this.older[n] = o;
  }

  private grow(): void {
    const size = this.keys.length * 2;
    const ints = (a: Int32Array): Int32Array<ArrayBuffer> => {
      const b = new Int32Array(size);
      b.set(a);
      return b;
    };
    this.keys = ints(this.keys);
    this.older = ints(this.older);
    this.newer = ints(this.newer);
    const until = new Float64Array(size);
    until.set(this.until);
    this.until = until;
  }
}
