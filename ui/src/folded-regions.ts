// Which folded regions of a side of a diff the key that shows unchanged lines brings back, which the diff view draws and this
// decides, with no DOM, so the rule is tested on its own (ADR-0014).

/** The lines of one side that are folded away, the first and the last of them, counted as the cursor's line is. */
export interface FoldedLines {
  first: number;
  last: number;
}

/**
 * The regions of `folded`, those still hidden on a side, that the key brings back with the cursor on `line`: the one right above
 * it, the one right below it, and one that holds it, where Ctrl+Home and Ctrl+End leave the cursor.
 */
export function regionsBesideLine<Region extends FoldedLines>(folded: readonly Region[], line: number): Region[] {
  return folded.filter(({ first, last }) => first <= line + 1 && last >= line - 1);
}
