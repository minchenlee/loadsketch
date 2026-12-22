// Keeps the design on the canvas (drafts.ts): writes it a moment after each edit, brings it back
// after a reload, and offers the way back when another design takes its place.
import { create } from 'zustand';
import { EMBEDDED, useApp, type AppState } from './store.ts';
import { toDesign } from './convert.ts';
import { DRAFTS_KEY, openable, putDraft, readDrafts, removeDraft, type Draft } from './drafts.ts';
import { dismiss, notify } from './notice.ts';
import { useConstraints } from './components/Constraints.tsx';
import { useOnCall } from './components/OnCall.tsx';
import { getLang, getLocaleInfo, t } from '../i18n/index.ts';

const WAIT_MS = 400;
/** Which draft this tab is editing, and the address it was opened at (sessionStorage: one tab). */
const TAB_KEY = 'loadsketch-draft';

const store = (() => {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
})();

interface Drafts {
  list: Draft[];
  /** The draft on the canvas, once it has an edit. */
  id: string | null;
  /** The last edit is in storage. False: this browser keeps nothing. */
  kept: boolean;
}
export const useDrafts = create<Drafts>(() => ({ list: readDrafts(store), id: null, kept: true }));
const refresh = () => useDrafts.setState({ list: readDrafts(store) });

/** The scenario the design came with: another one, not a preset, is an edit too. */
let came: AppState['scenario'] | null = null;
/** The practice problem of the canvas, read while it runs: by the time another design is there, it is over. */
let problem: Draft['problem'];
let timer: ReturnType<typeof setTimeout> | undefined;
/** What was written last: selecting or measuring a card is no edit. */
let written = '';

const tab = (v: { id: string; url: string } | null) => {
  try {
    if (v) sessionStorage.setItem(TAB_KEY, JSON.stringify(v));
    else sessionStorage.removeItem(TAB_KEY);
  } catch {
    /* blocked: a reload starts afresh, and the draft is still in the list */
  }
};

/** An incident that is not answered yet: its design and scenario hold the answer, so they are not kept. */
const secret = (s: AppState) => {
  const o = useOnCall.getState();
  return (o.phase === 'running' || o.phase === 'watch') && o.canvasLoads === s.loads;
};
const edited = (s: AppState) => s.dirty || (came !== null && s.scenario !== came && s.scenario.name === 'Custom');

/** Writes the canvas in `s` as this tab's draft. */
function keep(s: AppState): void {
  clearTimeout(timer);
  timer = undefined;
  const { id: had } = useDrafts.getState();
  const design = toDesign(s.doc, s.nodes, s.edges);
  if (had && JSON.stringify([had, design, s.scenario]) === written) return;
  const id = had ?? `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const kept = putDraft(store, { id, at: Date.now(), design, scenario: s.scenario, ...(s.example ? { example: s.example } : {}), ...(problem ? { problem } : {}) });
  written = JSON.stringify([id, design, s.scenario]);
  useDrafts.setState({ id, kept });
  // not kept: a reload goes back to the last edit that was
  if (kept) tab({ id, url: location.href });
  refresh();
}

/** Puts a draft on the canvas, with its lesson or practice problem. */
export function openDraft(id: string): boolean {
  const d = readDrafts(store).find((x) => x.id === id);
  if (!d || !openable(d)) return false;
  useApp.getState().loadDraft(d);
  if (d.problem) useConstraints.getState().resume(d.problem.id, d.problem.peeked);
  problem = d.problem;
  written = JSON.stringify([id, d.design, d.scenario]);
  useDrafts.setState({ id, kept: true });
  tab({ id, url: location.href });
  return true;
}

/** Empties the list, except for the design on the canvas; the notice can put it back. */
export function forgetDrafts(): void {
  const { id, list } = useDrafts.getState();
  const gone = list.filter((d) => d.id !== id);
  for (const d of gone) removeDraft(store, d.id);
  refresh();
  const undo = () => {
    // oldest first: with full storage the newest are the ones that stay
    for (const d of [...gone].reverse()) putDraft(store, d);
    refresh();
  };
  notify({ text: t('Recent designs forgotten.'), action: { label: t('Undo'), run: undo }, forMs: 12_000 });
}

/** "5 minutes ago", in the language of the page. */
export function ago(at: number, now = Date.now()): string {
  const f = new Intl.RelativeTimeFormat(getLocaleInfo(getLang()).htmlLang, { numeric: 'auto' });
  const min = Math.round((at - now) / 60_000);
  if (min >= 0) return f.format(0, 'second');
  if (min > -60) return f.format(min, 'minute');
  if (min > -60 * 24) return f.format(Math.round(min / 60), 'hour');
  return f.format(Math.round(min / 60 / 24), 'day');
}

/** After a reload: the draft this tab was editing goes back on the canvas. False: open what the address asks for. */
export function restoreAfterReload(): boolean {
  if (EMBEDDED) return false;
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (nav?.type !== 'reload' && nav?.type !== 'back_forward') return false;
  try {
    const v = JSON.parse(sessionStorage.getItem(TAB_KEY) ?? 'null') as { id?: string; url?: string } | null;
    return v?.url === location.href && !!v.id && openDraft(v.id);
  } catch {
    return false;
  }
}

/** A fresh visit with no design in the address: offer the last one edited. */
export function offerLast(): void {
  const last = useDrafts.getState().list[0];
  if (EMBEDDED || !last) return;
  notify({ text: t('You were editing “{name}” ({when}).', { name: last.design.name, when: ago(last.at) }), action: { label: t('Continue'), run: () => void openDraft(last.id) } });
}

if (!EMBEDDED) {
  useApp.subscribe((s, prev) => {
    if (s.loads !== prev.loads) {
      // another design: write the last edits of the one before it, and say where it is
      if (timer !== undefined) keep(prev);
      const { id, kept } = useDrafts.getState();
      if (id && kept) {
        notify({ text: t('Your edits to “{name}” are kept.', { name: prev.doc.name }), action: { label: t('Go back to it'), run: () => void openDraft(id) }, forMs: 12_000 });
      } else dismiss();
      problem = undefined;
      useDrafts.setState({ id: null, kept: true });
      tab(null);
      // the scenario is set right after the design, by whoever loads it
      came = null;
      queueMicrotask(() => (came = useApp.getState().scenario));
      return;
    }
    if (s.doc === prev.doc && s.nodes === prev.nodes && s.edges === prev.edges && s.scenario === prev.scenario && s.dirty === prev.dirty) return;
    const { id } = useDrafts.getState();
    if (!edited(s)) {
      // everything undone: nothing to keep
      if (id && !s.past.length && s.future.length) {
        clearTimeout(timer);
        timer = undefined;
        removeDraft(store, id);
        useDrafts.setState({ id: null });
        tab(null);
        refresh();
      }
      return;
    }
    if (secret(s)) return;
    const c = useConstraints.getState();
    problem = c.id && c.loads === s.loads ? { id: c.id, peeked: c.peeked } : undefined;
    // an offer to go on with an older design is over once this one is edited
    if (!id && timer === undefined) dismiss();
    clearTimeout(timer);
    timer = setTimeout(() => keep(useApp.getState()), WAIT_MS);
  });
  // closed or reloaded within the wait: write it now
  window.addEventListener('pagehide', () => timer !== undefined && keep(useApp.getState()));
  window.addEventListener('storage', (e) => (e.key === DRAFTS_KEY || e.key === null) && refresh());
}
