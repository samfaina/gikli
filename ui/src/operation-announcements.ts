// Which changes of a long operation a screen reader is told about. Its row in the Operation strip changes in place and is no
// live region, so each change that matters is said once: the operation starts, its phase changes, it waits on a hook, it ends.
// Not each new percent. No DOM, so the rules are tested on their own (ADR-0014).

import type { RunningOperation } from "./core";

/** A change of a long operation that a screen reader is told about. */
export type AnnouncedChange =
  | { kind: "start" }
  | { kind: "phase"; phase: string }
  | { kind: "hook"; hook: string }
  | { kind: "end" };

/**
 * What to say of a long operation that went from `before` to `after`, `undefined` when it does not run; null when the change
 * only updates its row.
 */
export function announcedChange(before: RunningOperation | undefined, after: RunningOperation | undefined): AnnouncedChange | null {
  if (after === undefined) {
    return before === undefined ? null : { kind: "end" };
  }
  if (before === undefined) {
    return { kind: "start" };
  }
  if (after.hook !== null && after.hook !== before.hook) {
    return { kind: "hook", hook: after.hook };
  }
  if (after.progress !== null && after.progress.phase !== before.progress?.phase) {
    return { kind: "phase", phase: after.progress.phase };
  }
  return null;
}
