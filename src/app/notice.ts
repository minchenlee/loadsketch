// One line at the bottom of the canvas that says what just happened, with at most one thing to do
// about it (components/Notice.tsx shows it). Errors have their own place in the store (`error`).
import { create } from 'zustand';

export interface Notice {
  text: string;
  action?: { label: string; run: () => void };
  /** How long it stays, in ms. Absent: until it is closed or used. */
  forMs?: number;
}

export const useNotice = create<{ notice: Notice | null }>(() => ({ notice: null }));
export const notify = (notice: Notice): void => useNotice.setState({ notice });
export const dismiss = (): void => useNotice.setState({ notice: null });
