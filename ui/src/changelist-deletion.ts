// Deleting a Changelist, with no DOM, so when gikli asks first, what it says and when it asks again are tested on their own
// (ADR-0014). Its changes go to the Active changelist, but what the user wrote in it, its description and its comment, is lost.

import type { Changelist } from "./core";
import type { StringKey } from "./strings";

/** What the user wrote in a Changelist, which goes with it. */
export type Written = Pick<Changelist, "description" | "comment">;

/** Whether gikli asks before it deletes `list`: it holds something the user wrote. */
export function deletionAsks(list: Written): boolean {
  return list.description !== null || list.comment !== null;
}

/**
 * The strings of what the question says: what is lost with `list`, then, where it has changes, where they go. A question about
 * a Changelist that is not as it was shown, as one that `changed` while the question before was open, says that first.
 */
export function deletionExplanation(list: Written & { group: Pick<Changelist["group"], "nodes"> }, changed = false): StringKey[] {
  const lost: StringKey =
    list.description === null
      ? "deleteChangelistLosesComment"
      : list.comment === null
        ? "deleteChangelistLosesDescription"
        : "deleteChangelistLosesBoth";
  const said: StringKey[] = changed ? ["deleteChangelistChanged", lost] : [lost];
  return list.group.nodes.length === 0 ? said : [...said, "deleteChangelistMovesChanges"];
}

/** What deleting a Changelist does with the view and the core. */
export interface DeletionSteps {
  /** Asks whether to delete `list`, which is not as it was shown where it `changed`, and answers true once the user confirmed. */
  ask(list: Changelist, changed: boolean): Promise<boolean>;
  /**
   * Has the core delete the Changelist `id` while it holds what `seen` has written. Answers what it is now where it was kept, as
   * it holds something else, which the view then shows, or undefined once it is deleted.
   */
  delete(id: string, seen: Written): Promise<Changelist | undefined>;
}

/**
 * What Delete on a Changelist does: at once where nothing is lost, else once the user confirmed. A description or a comment is not
 * lost unseen, whenever it changed, as while the question was open: the core keeps the Changelist, and this asks about what it is
 * now. Pressing Delete again before it ended does nothing.
 */
export function changelistDeletion(steps: DeletionSteps): (list: Changelist) => Promise<void> {
  const underWay = new Set<string>();

  return async (list) => {
    if (underWay.has(list.id)) {
      return;
    }
    underWay.add(list.id);
    try {
      /** The Changelist as the user knows it: as drawn, then as the core last kept it. */
      let known = list;
      let changed = false;
      while (!deletionAsks(known) || (await steps.ask(known, changed))) {
        const kept = await steps.delete(known.id, known);
        if (kept === undefined) {
          return;
        }
        known = kept;
        changed = true;
      }
    } finally {
      underWay.delete(list.id);
    }
  };
}
