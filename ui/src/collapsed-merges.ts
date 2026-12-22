// Which merges the Log collapses, as the user collapses and expands them one at a time, or all at once. The Log keeps one
// for each Repository while gikli runs, and the core reads the log with it; this works it out, with no DOM, so the rules
// are tested on their own (ADR-0014).

import type { CollapsedMerges } from "./core";

/** No merge collapsed, as the log opens. */
export const NONE_COLLAPSED: CollapsedMerges = { all: false, collapsed: [], expanded: [] };

/** Whether `merge`, a merge commit, is collapsed. */
export function isCollapsed(merges: CollapsedMerges, merge: string): boolean {
  return merges.all ? !merges.expanded.includes(merge) : merges.collapsed.includes(merge);
}

/** Whether any merge is collapsed, so the log may hide commits. */
export function anyCollapsed(merges: CollapsedMerges): boolean {
  return merges.all || merges.collapsed.length > 0;
}

/**
 * Which of Expand all merges and Collapse all merges, the pair of toggles of the Log's header, is pressed: the first while every
 * merge is expanded, the second while every one is collapsed (those that arrive later too), and neither while some are of each.
 */
export function pressedOfMerges(merges: CollapsedMerges): "expanded" | "collapsed" | null {
  if (merges.all) {
    return merges.expanded.length === 0 ? "collapsed" : null;
  }
  return merges.collapsed.length === 0 ? "expanded" : null;
}

/** `merges` with `merge` collapsed. After Collapse all, it is no longer an exception. */
export function collapse(merges: CollapsedMerges, merge: string): CollapsedMerges {
  if (merges.all) {
    return { ...merges, expanded: merges.expanded.filter((expanded) => expanded !== merge) };
  }
  return merges.collapsed.includes(merge) ? merges : { ...merges, collapsed: [...merges.collapsed, merge] };
}

/** `merges` with each of `toExpand` expanded. After Collapse all, they become exceptions and the mode stays. */
export function expand(merges: CollapsedMerges, toExpand: string[]): CollapsedMerges {
  if (merges.all) {
    const added = toExpand.filter((merge) => !merges.expanded.includes(merge));
    return { ...merges, expanded: [...merges.expanded, ...added] };
  }
  return { ...merges, collapsed: merges.collapsed.filter((merge) => !toExpand.includes(merge)) };
}

/** Every merge collapsed, those that arrive later too, until the user expands one. */
export function collapseAll(): CollapsedMerges {
  return { all: true, collapsed: [], expanded: [] };
}

/** Every merge expanded, and every collapsed one forgotten. */
export function expandAll(): CollapsedMerges {
  return NONE_COLLAPSED;
}
