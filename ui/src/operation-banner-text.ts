// What the banner of an Operation in progress says, a capsule in the view header, and which button is its primary one, with no DOM,
// so the rule is tested on its own (ADR-0014). The core decides which actions apply and in what order (`OperationInProgress.actions`); this reads that order.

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

/**
 * Whether a read of the changes that found `inConflict` files in conflict, null when it failed, has something to show in the banner of
 * `operation`. With none left the operation has moved on, or is over: what the banner says waits for the read of the operation.
 */
export function countShows(operation: OperationInProgress, inConflict: number | null): boolean {
  return isResolving(operation) && inConflict !== 0;
}

/** The action of `operation` the banner fills as its primary pill: its next step, which the core offers first. */
export function primaryAction(operation: OperationInProgress): OperationAction | null {
  return operation.actions[0] ?? null;
}

/** A text the banner says: the string it reads from, and what fills it in. */
export interface Words {
  key: StringKey;
  values: Record<string, string>;
}

/** What the banner says of an operation, each part whole and, where it has one, in short. */
export interface BannerWords {
  /** The operation and the step it is on, as "Rebasing 4 of 12". */
  bullet: Words;
  shortBullet: Words;
  /** What goes onto or into what, or null when git keeps neither. Its values are the names, `source` and `target`. */
  names: Words | null;
  /** How many files are in conflict. */
  files: Words;
  shortFiles: Words;
}

/** The strings that say what an operation is doing, such as "Rebasing". */
export const DOING: Record<OperationKind, StringKey> = {
  merge: "operationInProgressMerge",
  rebase: "operationInProgressRebase",
  revert: "operationInProgressRevert",
  cherryPick: "operationInProgressCherryPick",
};

/** The strings with a step, whole and in short. A merge goes through no commits. */
const DOING_STEP: Record<Exclude<OperationKind, "merge">, [StringKey, StringKey]> = {
  rebase: ["operationStepRebase", "operationStepShortRebase"],
  revert: ["operationStepRevert", "operationStepShortRevert"],
  cherryPick: ["operationStepCherryPick", "operationStepShortCherryPick"],
};

const words = (key: StringKey, values: Record<string, string> = {}): Words => ({ key, values });

/**
 * What the banner of `operation` says. `inConflict` is how many files the last read of the changes found in conflict, null before it.
 * The changes and the operation are read apart, so whether any file is in conflict is what the operation says, as its actions do.
 */
export function bannerWords(operation: OperationInProgress, inConflict: number | null): BannerWords {
  const [bullet, shortBullet] = bulletWords(operation);
  const [files, shortFiles] = filesWords(isResolving(operation), inConflict ?? 0);
  return { bullet, shortBullet, names: namesWords(operation), files, shortFiles };
}

function bulletWords({ kind, step }: OperationInProgress): [Words, Words] {
  if (step === null || kind === "merge") {
    return [words(DOING[kind]), words(DOING[kind])];
  }
  const values = { number: String(step.number), total: String(step.total) };
  const [whole, short] = DOING_STEP[kind];
  return [words(whole, values), words(short, values)];
}

function namesWords({ kind, source, target }: OperationInProgress): Words | null {
  if (target === null) {
    return source === null ? null : words("operationNamesSource", { source });
  }
  if (source === null) {
    return words(kind === "merge" ? "operationNamesIntoTarget" : "operationNamesOntoTarget", { target });
  }
  return words(kind === "merge" ? "operationNamesInto" : "operationNamesOnto", { source, target });
}

function filesWords(resolving: boolean, count: number): [Words, Words] {
  if (!resolving) {
    return [words("operationFilesNone"), words("operationFilesShortNone")];
  }
  switch (count) {
    case 0:
      return [words("operationFilesSome"), words("operationFilesShortSome")];
    case 1:
      return [words("operationFilesOne"), words("operationFilesShortOne")];
    default:
      return [words("operationFilesMany", { count: String(count) }), words("operationFilesShortMany", { count: String(count) })];
  }
}

/**
 * The name of the banner that says `said`, in its parts: all of it whole, as what gives way to the room there is stays here.
 * `repository` is how the tab names its Repository: its path in the Project's folder where the Project holds several, null where it
 * holds one, which the name does not say.
 */
export function bannerName({ bullet, names, files }: BannerWords, repository: string | null): Words[] {
  return [...(repository === null ? [] : [words("operationRepository", { repository })]), bullet, ...(names === null ? [] : [names]), files];
}
