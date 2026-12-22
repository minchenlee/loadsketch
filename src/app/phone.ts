// The phone layout: a window too narrow for the panels shows the canvas alone, and the component list, the
// settings and the charts come up from the bottom as drawers (components/Phone.tsx).
import { useSyncExternalStore } from 'react';
import type { Drawer } from './store.ts';

/**
 * The widest window that gets the phone layout. The wide layout needs about 940 px (its run bar, in English): under that its
 * top bar and run bar are cut off and the panels leave the canvas a strip. So a phone on its side
 * (wide, but too short for the panels) and a small tablet get the phone layout too.
 * A frame (?embed=1) keeps the narrow limit: the page around it picks its layout (the intro site,
 * the course page), and those frames are narrow on a wide screen too.
 */
export const PHONE_MAX = 940;
const FRAME_MAX = 480;
const framed = () => new URLSearchParams(location.search).get('embed') === '1';
// read when asked, not when the module loads: the unit tests load it without a window
const query = () => (framed() ? `(max-width: ${FRAME_MAX}px)` : `(max-width: ${PHONE_MAX}px), (max-width: 960px) and (max-height: 480px)`);
const mq = () => window.matchMedia(query());

/** The window is phone-sized now. */
export const isPhone = () => mq().matches;

export function usePhone(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = mq();
      m.addEventListener('change', onChange);
      return () => m.removeEventListener('change', onChange);
    },
    isPhone,
  );
}

/**
 * What the phone's bottom sheet shows. One source each: the find-limit panel shows while
 * `limitOpen`, the find-a-fix panel while `fixOpen` (the store; set on a phone or not), over any
 * drawer; else the drawer of the tab. A panel is mounted only while it shows, so closing the sheet
 * ends its search (the workers stop when it unmounts).
 */
export type Sheet = Exclude<Drawer, null> | 'limit' | 'fix' | null;
interface SheetState { drawer: Drawer; limitOpen: boolean; fixOpen: boolean }
export const sheetOf = (s: SheetState): Sheet => (s.limitOpen ? 'limit' : s.fixOpen ? 'fix' : s.drawer);
/** Closing the sheet (its X, a drag down, Escape) closes the panel and the drawer under it. */
export const closeSheet = (): SheetState => ({ drawer: null, limitOpen: false, fixOpen: false });
/** A tab: closes the sheet when it shows that tab, else shows the tab (ending a search). */
export const pickTab = (s: SheetState, tab: Exclude<Drawer, null>): SheetState =>
  sheetOf(s) === tab ? closeSheet() : { ...closeSheet(), drawer: tab };
