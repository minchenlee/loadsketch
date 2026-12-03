// Static checks for rules that AGENTS.md used to state only in words. Each failure message says
// what is wrong, why, and what to use instead, because an agent sees the message only when it
// breaks the rule.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');

function files(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...files(p, ext));
    else if (ext.test(name)) out.push(p);
  }
  return out;
}

/** Every line in `paths` that matches `re`, as "path:line: text". */
function hits(paths: string[], re: RegExp): string[] {
  const out: string[] = [];
  for (const p of paths) {
    readFileSync(join(ROOT, p), 'utf8').split('\n').forEach((line, i) => {
      if (re.test(line)) out.push(`${relative(ROOT, join(ROOT, p))}:${i + 1}: ${line.trim()}`);
    });
  }
  return out;
}

describe('conventions', () => {
  it('the UI has no native <select> or <input type="number"> (AGENTS.md rule 4)', () => {
    const found = hits(files('src', /\.tsx$/), /<select[\s>]|\btype\s*=\s*["'{]+\s*number\b/);
    expect(found, [
      'A native <select> or number input looks different in every browser and does not match the glass menus.',
      'Use Select or NumberField from src/app/components/Select.tsx instead:',
      ...found,
    ].join('\n')).toEqual([]);
  });

  it('speed budgets in tests use CPU time, not wall-clock time (AGENTS.md rule 5)', () => {
    const found = hits(files('tests', /\.test\.ts$/), /performance\.now\(\)/);
    expect(found, [
      'Wall-clock time grows when the machine is busy (other agents, CI), so a wall-clock budget fails at random.',
      'Measure the work with cpuMs() from tests/helpers.ts and compare that to the budget:',
      ...found,
    ].join('\n')).toEqual([]);
  });
});
