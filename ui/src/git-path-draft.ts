// What the path to git shows each time Settings open. Settings show what is saved, but a path the user typed and did not save
// stays until it is saved or cleared, so leaving Settings, with Escape or any other way, never loses it. This decides from the
// text of the field, with no DOM, so the rule is tested on its own (ADR-0014).

/** The path to git as Settings open. */
export interface GitPathOnOpen {
  /** The text the field holds: what the user typed and did not save, else the saved path. */
  typed: string;
  /** The saved path the field showed the last time it was filled, or null before Settings first opened. */
  shownSaved: string | null;
  /** The path saved now, or null for the git found automatically. */
  saved: string | null;
}

/** What the field of the path to git shows as Settings open, and whether that is a path the user has not saved. */
export function gitPathOnOpen({ typed, shownSaved, saved }: GitPathOnOpen): { value: string; unsaved: boolean } {
  const draft = typed.trim();
  if (draft !== "" && draft !== (shownSaved ?? "") && draft !== saved) {
    return { value: typed, unsaved: true };
  }
  return { value: saved ?? "", unsaved: false };
}
