// EngineText the engine writes into a result: message ids with their arguments, never translated sentences.
// The simulation runs in a worker with no language; the page (or the CLI) puts it into words with
// say() (src/i18n/say.ts). A plain string is shown as it is: a name the user gave, a number, "#2".

export type EngineText = string | Msg | Phrase;
/** A message id (English) and its arguments. An argument can be a text itself: a component's default name, a role. */
export interface Msg {
  id: string;
  args?: Record<string, EngineText | number>;
}
/** Texts one after another. `sep` left out: what the language puts between sentences. */
export interface Phrase {
  parts: EngineText[];
  sep?: string;
}

/** scripts/i18n-extract.ts collects the ids given to msg() as it does for t() and tx(). */
export const msg = (id: string, args?: Msg['args']): Msg => (args ? { id, args } : { id });
export const phrase = (parts: EngineText[], sep?: string): Phrase => (sep === undefined ? { parts } : { parts, sep });
