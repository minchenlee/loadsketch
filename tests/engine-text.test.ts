// The engine hands out message ids with arguments; say() puts them into the language in use.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Simulation } from '../src/engine/index.ts';
import { msg, phrase } from '../src/engine/text.ts';
import { setLang } from '../src/i18n/index.ts';
import { say, sayResult, sayTimeline } from '../src/i18n/say.ts';
import type { Design, Scenario } from '../src/schema/design.ts';

const read = <T,>(p: string): T => JSON.parse(readFileSync(join(import.meta.dirname, '..', 'examples', p), 'utf8')) as T;
const CJK = /[\u4e00-\u9fff]/;
afterEach(() => setLang('zh-TW'));

describe('say', () => {
  it('translates the message and its message arguments, and leaves plain strings alone', () => {
    const x = msg('{name} goes down', { name: phrase([msg('Primary'), '#2'], ' ') });
    setLang('en');
    expect(say(x)).toBe('Primary #2 goes down');
    setLang('zh-TW');
    expect(say(x)).toMatch(CJK);
    // a name the user gave is not a message id
    expect(say(msg('{name} goes down', { name: 'Primary' }))).toContain('Primary');
  });
  it('joins sentences the way the language does', () => {
    setLang('en');
    expect(say(phrase(['A.', 'B.']))).toBe('A. B.');
    setLang('zh-TW');
    expect(say(phrase(['A。', 'B。']))).toBe('A。B。');
  });
});

describe('one run, any language', () => {
  it('the raw result has no translated text; the same run reads in both languages', () => {
    setLang('zh-TW');
    const d = read<Design>('designs/three-tier.json');
    // no names of its own: the default names are the engine's texts
    for (const n of d.nodes) delete n.label;
    const sim = new Simulation(d, { ...read<Scenario>('scenarios/worker-crash.json'), durationS: 20, events: [{ type: 'down', node: 'db', atS: 5, forS: 5 }] });
    sim.runUntil(Infinity);
    const raw = sim.rawResult();
    expect(raw.timeline.length).toBeGreaterThan(0);
    expect(JSON.stringify([raw.nodes, raw.timeline, raw.bottleneck])).not.toMatch(CJK);
    // a worker posts it
    const posted = structuredClone(raw);
    expect(sayResult(posted).timeline[0].text).toMatch(CJK);
    expect(sayResult(posted).bottleneck!.why).toMatch(CJK);
    setLang('en');
    const en = sayResult(posted);
    expect(JSON.stringify([en.nodes, en.timeline, en.bottleneck])).not.toMatch(CJK);
    expect(en).toEqual(sim.result());
    expect(sayTimeline(sim.rawTimeline(0))).toEqual(sim.drainTimeline(0));
  });
});
