// How far a list scrolls, and how much tail it takes under its rows, as an error over it comes and goes, so that the commits
// in view stay where they are: it scrolls by the height the error takes, and back when it goes. Only with commits on screen:
// what stands in the middle of a card with none moves nothing. No DOM: the heights come in, so the rules are tested on their
// own (ADR-0014).

/** The list as it was before the card changed. */
export interface BeforeChange {
  /** How far it was scrolled. */
  scrolled: number;
  /** Whether commits were on screen. */
  stood: boolean;
}

/** The card and its list as they are after the change. */
export interface AfterChange {
  /** How high the error over the list is, 0 with none. */
  error: number;
  /** Whether a full empty state or the words of a read are in the middle of the card, which has no commits then. */
  middle: boolean;
  /** How high the list is. */
  view: number;
  /** How high what the list holds is, its tail not counted. */
  content: number;
}

export interface Placed {
  /** How far the list is scrolled for the error above it: as far as that, it is at its top. */
  room: number;
  /** Where the list scrolls to, or null to leave it. */
  scroll: number | null;
  /** The tail under the rows, or null to leave it as it is. */
  tail: number | null;
}

/** Where a list that had `room` for the error over it goes as the card changes from `before` to `after`. */
export function placeUnderError(room: number, { scrolled, stood }: BeforeChange, { error, middle, view, content }: AfterChange): Placed {
  const height = middle ? 0 : error;
  // Commits that come under an error already there are not moved.
  if (!stood || middle) {
    return { room: height, scroll: null, tail: 0 };
  }
  if (height === room) {
    return { room, scroll: null, tail: null };
  }
  const scroll = Math.max(0, scrolled + height - room);
  // The tail that lets a short list scroll that far, and none once it has no need to.
  return { room: height, scroll, tail: scroll === 0 ? 0 : Math.max(0, scroll + view - content) };
}
