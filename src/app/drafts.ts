// Designs being edited, kept in this browser so that a reload, a closed tab or another example does
// not lose them. Each design that is opened and then edited is one draft; every edit writes it again
// (session.ts decides when). The newest MAX_DRAFTS are kept.
//
// Pure functions: no React. Storage goes through a `Store` argument so tests can pass a fake one.
import { DesignSchema, ScenarioSchema, type Design, type Scenario } from '../schema/design.ts';
import type { Store } from './versions.ts';

export const DRAFTS_SCHEMA = 'loadsketch/drafts@1';
export const DRAFTS_KEY = 'loadsketch-drafts';
export const MAX_DRAFTS = 8;

export interface Draft {
  id: string;
  /** The last edit, ms since 1970. */
  at: number;
  design: Design;
  scenario: Scenario;
  /** The example it was opened from: its lesson comes back with it. */
  example?: string;
  /** The practice problem it answers, and whether its reference design was shown. */
  problem?: { id: string; peeked: boolean };
}

const isDraft = (v: unknown): v is Draft => {
  const d = v as Partial<Draft> | null;
  return !!d && typeof d.id === 'string' && typeof d.at === 'number' && typeof d.design?.name === 'string' && Array.isArray(d.design.nodes) && !!d.scenario;
};

/** The drafts, newest first. Entries that are not drafts are left out. */
export function readDrafts(store: Store | undefined): Draft[] {
  try {
    const f = JSON.parse(store?.getItem(DRAFTS_KEY) ?? 'null') as { schema?: unknown; drafts?: unknown } | null;
    if (f?.schema !== DRAFTS_SCHEMA || !Array.isArray(f.drafts)) return [];
    return f.drafts.filter(isDraft).sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

/** Saves the list; with full storage the oldest go until it fits. False: not even the newest fits, and storage stays as it was. */
function write(store: Store | undefined, drafts: Draft[]): boolean {
  if (!store) return false;
  for (let keep = drafts.slice(0, MAX_DRAFTS); ; keep = keep.slice(0, -1)) {
    // an empty list always fits, and would cost every draft there is
    if (!keep.length && drafts.length) return false;
    try {
      store.setItem(DRAFTS_KEY, JSON.stringify({ schema: DRAFTS_SCHEMA, drafts: keep }));
      return true;
    } catch {
      if (!keep.length) return false;
    }
  }
}

/** Writes one draft, over its older self, on the list as another tab may have left it. */
export function putDraft(store: Store | undefined, d: Draft): boolean {
  return write(store, [d, ...readDrafts(store).filter((x) => x.id !== d.id)].sort((a, b) => b.at - a.at));
}

export function removeDraft(store: Store | undefined, id: string): void {
  const all = readDrafts(store);
  if (all.some((x) => x.id === id)) write(store, all.filter((x) => x.id !== id));
}

/** The draft can go on the canvas: its design and scenario have the right shape (they may still have design errors). */
export const openable = (d: Draft): boolean => DesignSchema.safeParse(d.design).success && ScenarioSchema.safeParse(d.scenario).success;
