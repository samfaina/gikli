// What the banner of an Operation in progress says and which button is its primary one, with no DOM, so the rule is tested on its
// own (ADR-0014). The core decides which actions apply and in what order (`OperationInProgress.actions`); this reads that order.

import type { OperationAction, OperationInProgress, OperationKind } from "./core";
import type { StringKey } from "./strings";

/** The string that names an operation of `kind` in a sentence, such as "merge". */
export function operationNoun(kind: OperationKind): StringKey {
  switch (kind) {
    case "merge":
      return "operationNounMerge";
    case "rebase":
      return "operationNounRebase";
    case "revert":
      return "operationNounRevert";
    case "cherryPick":
      return "operationNounCherryPick";
  }
}

/** Whether resolving the files in conflict is the next step of `operation`: the core offers it first while any is. */
export function isResolving(operation: OperationInProgress): boolean {
  return operation.actions[0] === "resolve";
}

/** The action of `operation` the banner fills as its primary pill: its next step, which the core offers first. */
export function primaryAction(operation: OperationInProgress): OperationAction | null {
  return operation.actions[0] ?? null;
}

/** The string the banner of `operation` reads from, the noun that fills `{operation}`, and what else fills it in. */
export interface BannerMessage {
  key: StringKey;
  noun: StringKey;
  values: Record<string, string>;
}

/**
 * The message of the banner of `operation`. `repository` is how the tab names its Repository: its path in the Project's folder
 * where the Project holds several, null where it holds one. The message names none for null, as the notifications do.
 */
export function bannerMessage(operation: OperationInProgress, repository: string | null): BannerMessage {
  const noun = operationNoun(operation.kind);
  const resolving = isResolving(operation);
  if (repository === null) {
    return { key: resolving ? "operationBannerResolve" : "operationBannerGoOn", noun, values: {} };
  }
  return { key: resolving ? "operationBannerResolveIn" : "operationBannerGoOnIn", noun, values: { repository } };
}
