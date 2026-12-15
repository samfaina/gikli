// Which string a notification takes and what fills it in, with no DOM, so the rule is tested on its own (ADR-0014). The view
// looks the string up with `t`.

import type { Notification } from "./core";
import type { StringKey } from "./strings";

/** The string a notification reads from, and the values it fills in. */
export interface NotificationMessage {
  key: StringKey;
  values: Record<string, string>;
}

/**
 * The text of `notification`. `repository` is how the tab names the Repository it is about: its path in the Project's folder
 * where the Project holds several, null where it holds one, as the tab names the Project. The text names none for null, as the
 * Operation strip does. `hashLength` is how many characters of a hash it shows.
 */
export function notificationMessage(notification: Notification, repository: string | null, hashLength: number): NotificationMessage {
  // The string without the Repository, or its pair that names it, `…In`, which takes `{repository}`.
  const said = (alone: StringKey, within: StringKey, values: Record<string, string> = {}): NotificationMessage =>
    repository === null ? { key: alone, values } : { key: within, values: { ...values, repository } };
  switch (notification.kind.kind) {
    case "hookNotFinished":
      return said("notificationHookNotFinished", "notificationHookNotFinishedIn", { hook: notification.kind.hook });
    case "hookFailed":
      return said("notificationHookFailed", "notificationHookFailedIn", { hook: notification.kind.hook });
    case "branchesDeleted": {
      const { branches } = notification.kind;
      const names = branches.map((branch) => branch.name).join(", ");
      const unmerged = branches.filter((branch) => branch.unmerged).map((branch) => branch.name);
      return unmerged.length === 0
        ? said("notificationBranchesDeleted", "notificationBranchesDeletedIn", { branches: names })
        : said("notificationBranchesDeletedUnmerged", "notificationBranchesDeletedUnmergedIn", { branches: names, unmerged: unmerged.join(", ") });
    }
    case "rebaseStopped":
      return said("notificationRebaseStopped", "notificationRebaseStoppedIn");
    case "conflictsUnresolved":
      return said("notificationConflictsUnresolved", "notificationConflictsUnresolvedIn");
    case "historyRewritten": {
      const { rewrite, backup } = notification.kind;
      const values = { hash: backup.commit.slice(0, hashLength), branch: backup.branch ?? "HEAD", backup: backup.reference };
      switch (rewrite) {
        case "undoCommit":
          return said("notificationCommitUndone", "notificationCommitUndoneIn", values);
        case "amend":
          return said("notificationCommitAmended", "notificationCommitAmendedIn", values);
        case "dropLocalCommits":
          return said("notificationLocalCommitsDropped", "notificationLocalCommitsDroppedIn", values);
      }
    }
    case "stashKept": {
      const { stash } = notification.kind;
      return said("notificationStashKept", "notificationStashKeptIn", { name: stash.name, message: stash.message });
    }
  }
}
