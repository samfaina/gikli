// The rules of the folded regions of a side of a diff, which the diff view draws and these decide, with no DOM, so they are
// tested on their own (ADR-0014).

/** A region of one side that is folded away, by the first and the last of its lines, counted as the cursor's line is. */
export interface FoldedRegion {
  first: number;
  last: number;
}

/**
 * The regions of `folded`, those still hidden on a side, that the key brings back with the cursor on `line`: the one right above
 * it, the one right below it, and one that holds it, where Ctrl+Home and Ctrl+End leave the cursor.
 */
export function regionsBesideLine<Region extends FoldedRegion>(folded: readonly Region[], line: number): Region[] {
  return folded.filter(({ first, last }) => first <= line + 1 && last >= line - 1);
}

/**
 * Whether `press`, a keydown with the shortcut key held, is the one that brings back the folded regions beside the cursor: = or
 * NumPad+. The key is taken by what it types, and by where a US keyboard has = when it types something else there, as the
 * Spanish layout does; a bracket it types there is left to indent. Alt is no part of it, as AltGr arrives as Ctrl+Alt and has to
 * type its characters.
 */
export function isShowBesideKey(press: Pick<KeyboardEvent, "key" | "code" | "shiftKey" | "altKey">): boolean {
  if (press.altKey) {
    return false;
  }
  const byPosition =
    !press.shiftKey && (press.code === "NumpadAdd" || (press.code === "Equal" && press.key !== "]" && press.key !== "["));
  return press.key === "=" || byPosition;
}

/** Whether any of a line of this `height`, its top at `top` from that of what shows it, is within `viewHeight`. */
export function isInView(top: number, height: number, viewHeight: number): boolean {
  return top + height > 0 && top < viewHeight;
}
