// What the Repository selector marks about each Repository of a Project: the states the tab of the Project marks, told for one
// Repository instead of for the whole Project (#294). Free of the DOM, so that its rules are tested alone.

/** What happens in one Repository, as far as its last reads tell. Notifications are no state of a Repository: they show as notices. */
export interface RepositoryState {
  /** Whether a long operation runs in it. */
  running: boolean;
  /** Whether it has an Operation in progress: a merge, rebase, revert or cherry-pick. */
  operationInProgress: boolean;
  /** Whether it has uncommitted changes, ignored files aside. */
  changes: boolean;
}

/** What a Repository marks, which is the `data-marker` of the tab's marker for the same state. */
export type RepositoryMarker = "running" | "operationInProgress" | "changes";

/** The markers by the priority of the tab's: the first that holds is the one shown. */
export const MARKER_PRIORITY: readonly RepositoryMarker[] = ["running", "operationInProgress", "changes"];

/** Every state that holds for `state`, by priority. */
export function heldStates(state: RepositoryState): RepositoryMarker[] {
  return MARKER_PRIORITY.filter((marker) => state[marker]);
}

/** The marker `state` gives, the first by priority that holds, or null when none does. */
export function markerOf(state: RepositoryState): RepositoryMarker | null {
  return heldStates(state)[0] ?? null;
}

/**
 * Every state that holds in some Repository of `roots` other than the one in view (`inView`, or none when null), by priority. A
 * Repository in `states` that `roots` does not hold counts for nothing, and one with no state yet is calm.
 */
export function heldOutOfView(states: ReadonlyMap<string, RepositoryState>, roots: readonly string[], inView: string | null): RepositoryMarker[] {
  const others = roots.filter((root) => root !== inView).map((root) => states.get(root));
  return MARKER_PRIORITY.filter((marker) => others.some((state) => state?.[marker] === true));
}

/** Whether `a` and `b` hold the same states, a missing one being calm. */
export function sameState(a: RepositoryState | undefined, b: RepositoryState | undefined): boolean {
  return MARKER_PRIORITY.every((marker) => (a?.[marker] ?? false) === (b?.[marker] ?? false));
}
