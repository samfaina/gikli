// Where the arrow keys, Home and End take the selection in a list of the Stashes view, which the view draws and this decides,
// with no DOM, so the rule is tested on its own (ADR-0014).

/**
 * The row `key` selects in a list of `count` rows, from the row `from` (-1 when none is selected): the next or the one before,
 * staying at the ends, or the first or the last. Null for another key, or when the list has no rows.
 */
export function stepSelection(from: number, key: string, count: number): number | null {
  if (count === 0) {
    return null;
  }
  switch (key) {
    case "ArrowDown":
      return Math.min(from + 1, count - 1);
    case "ArrowUp":
      return Math.max(from - 1, 0);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
