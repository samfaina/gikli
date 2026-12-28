// What the Stashes view decides about the order of what it reads, the words that say it is reading and how far its list scrolls,
// with no DOM, so the rules are tested on their own (ADR-0014). Where its keys go is in list-step.ts.

/** Tells whether what was asked for still is what the user chose. */
export type Answer = () => boolean;

/** The choices of the user in the tree, so that an answer a later choice overtook is dropped. */
export interface Choices {
  /** A stash is chosen, or none: no answer asked for before counts, those for its files included. */
  stash(): Answer;
  /** A file of the stash is chosen: the answer for the file before no longer counts, that for the stash still does. */
  file(): Answer;
}

export function createChoices(): Choices {
  let latestStash = 0;
  let latestFile = 0;
  return {
    stash() {
      const chosen = ++latestStash;
      latestFile += 1;
      return () => chosen === latestStash;
    },
    file() {
      const chosen = ++latestFile;
      return () => chosen === latestFile;
    },
  };
}

/**
 * The time left, in ms, before what was read can take the place of the words that say it is being read, `waited` ms after it
 * was asked for: those words show after `reveal` ms and, once shown, stay at least `hold` ms.
 */
export function readingLeft(waited: number, { reveal, hold }: { reveal: number; hold: number }): number {
  return waited < reveal ? 0 : Math.max(0, reveal + hold - waited);
}

/**
 * How far the list, at `list` on screen, scrolls down to show a stash with its files, at `stash`: what hangs below it, and no
 * further than leaves the row of the stash at its top.
 */
export function roomForFiles(stash: { top: number; bottom: number }, list: { top: number; bottom: number }): number {
  return Math.max(0, Math.min(stash.bottom - list.bottom, stash.top - list.top));
}
