// Which built-in scenario the current one is, by name. The built-in names are English now; an old
// share link or a saved version still has the Traditional Chinese name, so that matches too.
import type { Scenario } from '../schema/design.ts';
import { scenarioNameFromZh } from '../i18n/index.ts';

export function presetOf(scenarios: Record<string, Scenario>, name: string | undefined): string | undefined {
  if (!name) return undefined;
  const en = scenarioNameFromZh(name) ?? name;
  return Object.entries(scenarios).find(([, s]) => s.name === name || s.name === en)?.[0];
}
