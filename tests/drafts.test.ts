// Designs being edited, kept in the browser (src/app/drafts.ts).
import { describe, expect, it } from 'vitest';
import { DRAFTS_KEY, MAX_DRAFTS, openable, putDraft, readDrafts, removeDraft, type Draft } from '../src/app/drafts.ts';
import type { Design, Scenario } from '../src/schema/design.ts';

const design = (name: string): Design => ({ schema: 'loadsketch/design@1', name, nodes: [], edges: [] });
const scenario: Scenario = { schema: 'loadsketch/scenario@1', name: 'Custom', durationS: 60, traffic: { rps: 5 } };
const draft = (id: string, at: number, name = id): Draft => ({ id, at, design: design(name), scenario });
/** A storage that takes at most `max` characters. */
function fake(max = Infinity) {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > max) throw new Error('QuotaExceededError');
      m.set(k, v);
    },
  };
}
const ids = (s: ReturnType<typeof fake>) => readDrafts(s).map((d) => d.id);

describe('drafts', () => {
  it('writes over the older self of a draft, newest first, and keeps the newest', () => {
    const s = fake();
    for (let i = 0; i < MAX_DRAFTS + 3; i++) putDraft(s, draft(`d${i}`, i));
    expect(ids(s)).toHaveLength(MAX_DRAFTS);
    expect(ids(s)[0]).toBe(`d${MAX_DRAFTS + 2}`);
    putDraft(s, draft('d5', 99, 'renamed'));
    expect(ids(s)[0]).toBe('d5');
    expect(readDrafts(s)[0].design.name).toBe('renamed');
    expect(ids(s)).toHaveLength(MAX_DRAFTS);
    removeDraft(s, 'd5');
    expect(ids(s)).not.toContain('d5');
  });
  it('full storage: the oldest go, the one being edited stays', () => {
    const one = JSON.stringify(draft('d0', 0)).length;
    const s = fake(one * 2 + 100);
    for (let i = 0; i < 5; i++) expect(putDraft(s, draft(`d${i}`, i))).toBe(true);
    expect(ids(s)).toEqual(['d4', 'd3']);
  });
  it('a draft too big to fit does not cost the ones already kept', () => {
    const s = fake(1000);
    putDraft(s, draft('a', 1));
    expect(putDraft(s, draft('big', 2, 'x'.repeat(2000)))).toBe(false);
    expect(ids(s)).toEqual(['a']);
  });
  it('says so when nothing can be kept', () => {
    expect(putDraft(undefined, draft('a', 1))).toBe(false);
    expect(putDraft(fake(10), draft('a', 1))).toBe(false);
  });
  it('leaves out what is damaged', () => {
    const s = fake();
    s.setItem(DRAFTS_KEY, JSON.stringify({ schema: 'loadsketch/drafts@1', drafts: [draft('a', 1), { id: 'x' }, null] }));
    expect(ids(s)).toEqual(['a']);
    s.setItem(DRAFTS_KEY, '{');
    expect(ids(s)).toEqual([]);
    expect(openable(draft('a', 1))).toBe(true);
    expect(openable({ ...draft('a', 1), design: { ...design('a'), nodes: [{ id: 'n' }] as never } })).toBe(false);
  });
});
