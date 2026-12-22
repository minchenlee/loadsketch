// Puts the engine's texts (src/engine/text.ts) into the current language, where they are shown.
import type { NodeResult, SimResult, TheoryRow, TimelineEvent } from '../engine/sim.ts';
import type { EngineText } from '../engine/text.ts';
import { getLocaleInfo, t } from './index.ts';

export function say(x: EngineText): string {
  if (typeof x === 'string') return x;
  if ('parts' in x) return x.parts.map(say).join(x.sep ?? getLocaleInfo().wordSeparator);
  if (!x.args) return t(x.id);
  return t(x.id, Object.fromEntries(Object.entries(x.args).map(([k, v]) => [k, typeof v === 'number' ? v : say(v)])));
}

export const sayTimeline = (list: TimelineEvent<EngineText>[]): TimelineEvent[] => list.map((e) => ({ ...e, text: say(e.text) }));

const sayTheory = (r: TheoryRow<EngineText>): TheoryRow => ({ ...r, note: r.note === undefined ? undefined : say(r.note) });

/** Only the fields that hold text change; the order of the fields stays. */
function sayNode(n: NodeResult<EngineText>): NodeResult {
  const out = { ...n, label: say(n.label) } as NodeResult;
  if (n.instances) {
    out.instances = n.instances.map((i) => {
      const row = { ...i, role: say(i.role) } as NonNullable<NodeResult['instances']>[number];
      if (i.theory) row.theory = sayTheory(i.theory);
      return row;
    });
  }
  if (n.theory) out.theory = sayTheory(n.theory);
  return out;
}

/** A result with its texts in the current language (a copy). */
export function sayResult(r: SimResult<EngineText>): SimResult {
  return {
    ...r,
    bottleneck: r.bottleneck && { ...r.bottleneck, label: say(r.bottleneck.label), why: say(r.bottleneck.why) },
    nodes: Object.fromEntries(Object.entries(r.nodes).map(([id, n]) => [id, sayNode(n)])),
    timeline: sayTimeline(r.timeline),
  };
}
