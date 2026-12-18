// The operation in progress: a merge, rebase, revert or cherry-pick that is half done, as the status area and the branch selector
// name it. What the user can do about it is in its banner (`operation-banner.ts`). The core tells what is half done and what it
// offers, and takes the action; this only names it.

import type { OperationAction, OperationInProgress, OperationKind, Repository } from "./core";
import type { StringKey } from "./strings";
import { t } from "./strings";

/** What the views that show the operations in progress need from the window around them. */
export interface OperationsHost {
  /** The operation half done in `repository`, a Repository of the Project the window shows, or null. */
  read(repository: Repository): Promise<OperationInProgress | null>;
}

const KIND_LABELS: Record<OperationKind, StringKey> = {
  merge: "operationInProgressMerge",
  rebase: "operationInProgressRebase",
  revert: "operationInProgressRevert",
  cherryPick: "operationInProgressCherryPick",
};

const ACTION_LABELS: Record<OperationAction, StringKey> = {
  resolve: "operationActionResolve",
  continue: "operationActionContinue",
  skip: "operationActionSkip",
  commitMerge: "operationActionCommitMerge",
  abort: "operationActionAbort",
};

/** What the user knows the operation of `kind` as, such as "Rebasing". */
export function describeOperationKind(kind: OperationKind): string {
  return t(KIND_LABELS[kind]);
}

/** The label of the button that takes `action`, such as "Commit Merge". */
export function describeOperationAction(action: OperationAction): string {
  return t(ACTION_LABELS[action]);
}

/**
 * The name of `operation`, such as "Merging", as the status area and the branch selector show it. They hold no button for it: its
 * banner holds its actions.
 */
export function operationInProgressView(operation: OperationInProgress): HTMLElement {
  const view = document.createElement("span");
  view.className = "operation-in-progress";
  view.dataset.testid = "operation-in-progress";
  view.dataset.kind = operation.kind;
  const name = document.createElement("span");
  name.className = "operation-in-progress-kind";
  name.textContent = describeOperationKind(operation.kind);
  view.append(name);
  return view;
}
