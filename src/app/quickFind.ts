// The search of "Find anything" (components/QuickFind.tsx). Pure: no DOM (tests/quick-find.test.ts).

export interface Findable {
  id: string;
  group: string;
  /** What the row says. */
  label: string;
  /** Other words it is found by: its English name, its id. */
  also?: string;
  /** A second line; found too, but after everything that matches by name. */
  about?: string;
}

/** 0: no match. Higher is better. Every word of the query must be somewhere in the item. */
export function score(item: Findable, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const label = item.label.toLowerCase();
  const names = `${label} ${(item.also ?? '').toLowerCase()}`;
  const all = `${names} ${(item.about ?? '').toLowerCase()}`;
  const words = q.split(/\s+/);
  if (!words.every((w) => all.includes(w))) return 0;
  if (label === q) return 6;
  if (label.startsWith(q)) return 5;
  if (names.split(/[\s_/()（）,、-]+/).some((w) => w.startsWith(q))) return 4;
  if (names.includes(q)) return 3;
  return words.every((w) => names.includes(w)) ? 2 : 1;
}

/**
 * The matches by group. Groups come in the order of their best match, then in the order given; in a
 * group the best match is first. At most `max` rows of each group.
 */
export function find<T extends Findable>(items: T[], query: string, max: number): { group: string; items: T[] }[] {
  const groups = new Map<string, { item: T; s: number }[]>();
  for (const item of items) {
    const s = score(item, query);
    if (!s) continue;
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group)!.push({ item, s });
  }
  return [...groups]
    .map(([group, found]) => ({ group, found: found.sort((a, b) => b.s - a.s) }))
    .sort((a, b) => b.found[0].s - a.found[0].s)
    .map(({ group, found }) => ({ group, items: found.slice(0, max).map((f) => f.item) }));
}
