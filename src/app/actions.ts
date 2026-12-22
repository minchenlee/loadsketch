// What the menus, the shortcuts and "Find anything" all do, in one place.
import { create } from 'zustand';
import { DESIGN_SCHEMA } from '../schema/design.ts';
import { t } from '../i18n/index.ts';
import { encodeShare, SHARE_WARN_CHARS } from './share.ts';
import { useApp } from './store.ts';

export type DialogName = 'examples' | 'practice' | 'paste' | 'terraform';
/** A line dropped on the empty canvas: which component it starts at (`out`: that one calls the new one), and where. */
export interface LooseLine {
  node: string;
  dir: 'out' | 'in';
  at: { x: number; y: number };
}

/** The dialog that is open, and "Find anything" (`find`; `line`: it only picks the component a loose line goes to). */
export const useDialogs = create<{ open: DialogName | null; find: boolean; line: LooseLine | null }>(() => ({ open: null, find: false, line: null }));
export const openDialog = (open: DialogName | null): void => useDialogs.setState({ open });
export const openFind = (line: LooseLine | null = null): void => useDialogs.setState({ find: true, line });

/** The course page (/learn/), next to the simulator's own /app/. */
export const COURSE_URL = '../learn/';

export const newDesign = (): void => useApp.getState().load({ schema: DESIGN_SCHEMA, name: t('Untitled design'), nodes: [], edges: [] });

/** The hidden file input of the top bar. */
export const OPEN_FILE_ID = 'open-design-file';
export const openFile = (): void => document.getElementById(OPEN_FILE_ID)?.click();

export function saveDesign(): void {
  const { exportText, doc, markSaved } = useApp.getState();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([exportText()], { type: 'application/json' }));
  a.download = `${doc.name.replace(/[\\/:*?"<>|]+/g, '-') || 'design'}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  markSaved();
}

/**
 * Puts a link that holds the design and the scenario on the clipboard. False when the clipboard is
 * not allowed: the link is in the address bar then, and an error says so.
 */
export async function shareDesign(): Promise<boolean> {
  const st = useApp.getState();
  const hash = await encodeShare({ design: st.design(), scenario: st.scenario });
  const url = `${location.origin}${location.pathname}#${hash}`;
  if (url.length > SHARE_WARN_CHARS) useApp.setState({ error: t('The share link is long ({n} characters); some chat apps cut it. For a big design, share the file from "Save as JSON".', { n: url.length }) });
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    history.replaceState(null, '', url);
    useApp.setState({ error: t('Cannot write to the clipboard: the link is in the address bar, copy it from there.') });
    return false;
  }
}

/** Run, or go to the end of the run that is playing. */
export function runOrFinish(): void {
  const { status, run, finish } = useApp.getState();
  if (status === 'running' || status === 'paused') finish();
  else run();
}
