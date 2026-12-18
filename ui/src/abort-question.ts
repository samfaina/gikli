// The question Abort asks first, with no DOM, so what it says and when it closes are tested on their own (ADR-0014). The dialog
// shows it; this decides.

import type { OperationInProgress, OperationKind } from "./core";
import type { StringKey } from "./strings";

/**
 * The string that says what aborting an operation of `kind` throws away: the conflicts resolved so far, and, for a sequence of
 * commits, the ones it already applied. A merge applies none before it stops.
 */
export function lostByAborting(kind: OperationKind): StringKey {
  return kind === "merge" ? "abortQuestionLostMerge" : "abortQuestionLostCommits";
}

/** The string that titles the question, which names the Repository, as the banner does, where the Project holds several. */
export function abortQuestionTitle(repository: string | null): StringKey {
  return repository === null ? "abortQuestionTitle" : "abortQuestionTitleIn";
}

/**
 * Whether the question asked about an operation of kind `asked` still holds, given what the Repository has half done `now`. An
 * operation that ended, as from a terminal, leaves nothing to abort, and aborting one that took its place would be a decision
 * the user never made.
 */
export function abortQuestionHolds(asked: OperationKind, now: OperationInProgress | null): boolean {
  return now !== null && now.kind === asked;
}
