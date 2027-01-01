// How much of a long tooltip shows, with no DOM so the rule is tested on its own (ADR-0014). The lines are those drawn, wrapped
// ones included.

/** The longest text that shows whole where there is room, in lines. */
const WHOLE_LINES = 12;
/** How many lines of a longer one show. */
const FIRST_LINES = 10;

/**
 * How many of the `total` lines of a tooltip show, and how many are left out, where `room` lines fit. The line that says how
 * many are left out takes one of the room, and at least a line of the text shows.
 */
export function linesShown(total: number, room: number): { shown: number; left: number } {
  if (total <= Math.min(WHOLE_LINES, room)) {
    return { shown: total, left: 0 };
  }
  const shown = Math.max(1, Math.min(FIRST_LINES, room - 1));
  return { shown, left: total - shown };
}
