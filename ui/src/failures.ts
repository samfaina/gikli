// What the UI shows for an error from the core: its message, and for an explained failure what gikli can do about it.

import {
  formatVersion,
  isFailure,
  takeFailureAction,
  type ExplainedMessage,
  type Explanation,
  type Failure,
  type FailureAction,
  type NextStep,
  type StashUnavailable,
} from "./core";
import { line } from "./dom";
import { SHORT_HASH_LENGTH } from "./log-details";
import { messageActions, messageInPlace, setMessageTone, type Tone } from "./message-in-place";
import { describeOperationAction, describeOperationKind } from "./operation-in-progress";
import { describeOperation } from "./operations-view";
import { ask, type Question } from "./question-dialog";
import { STASH_UNAVAILABLE_LABELS } from "./stash-dialog";
import { t, type StringKey } from "./strings";

/** Something more the user can do about a failure, offered under it as a button. */
export interface FailureOffer {
  /** What the button says. */
  label: string;
  /** The test id the button goes by. */
  testId: string;
  /** Does it, and resolves with what to say, in place of the failure, once done. Rejects with why it could not. */
  act: () => Promise<string>;
}

/**
 * The message in place for an error from the core. An explained failure offers what gikli can do about it;
 * `retry`, if given, runs once it is done. `offer`, if given, comes under it all, until what the
 * explained failure offers is done.
 */
export function errorView(error: unknown, retry?: () => void, offer?: FailureOffer): HTMLElement {
  return messageInPlace("error", errorContent(error, retry, offer));
}

/**
 * The message in place for `error`, with `button` inside it, under what it says, as a way out of it. What an explained `error` offers
 * takes the place of the explanation alone, so `button` stays; `retry`, if given, runs once that is done.
 */
export function errorViewWithButton(error: unknown, button: HTMLButtonElement, retry?: () => void): HTMLElement {
  return messageInPlace("error", withButton(error, button, retry));
}

/** The message in place that only says `error`, for a place that offers nothing about it, as a form: see {@link describeError}. */
export function errorMessage(error: unknown, tone: Tone = "error"): HTMLElement {
  if (!isFailure(error) || error.kind !== "explained") {
    return messageInPlace(tone, describeError(error));
  }
  const view = document.createElement("div");
  view.className = "failure-explanation";
  view.append(...explanationTexts(error.explanation));
  return messageInPlace(tone, view);
}

/**
 * What {@link errorView} says inside its message, for a notice, which has a look of its own. While `error` is not over, it is or holds
 * an element of the class `failure`.
 */
export function errorContent(error: unknown, retry?: () => void, offer?: FailureOffer): HTMLElement {
  return offer === undefined ? failureContent(error, retry) : withOffer(error, retry, offer);
}

/** `error` with `button` under it. */
function withButton(error: unknown, button: HTMLButtonElement, retry?: () => void): HTMLElement {
  const view = document.createElement("div");
  view.className = "failure-parts";
  view.append(failureContent(error, retry), messageActions(button));
  return view;
}

/**
 * `error` with the button of `offer` under it. Once the offer is done, a plain note of what it did takes the place of the whole, and
 * the focus if the button had it; when it fails, why takes the place of the whole. Once what an explained `error` offers is done,
 * the offer goes, as the failure it answered is over, before `retry` runs.
 */
function withOffer(error: unknown, retry: (() => void) | undefined, offer: FailureOffer): HTMLElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.testid = offer.testId;
  button.textContent = offer.label;
  button.addEventListener("click", async () => {
    const hadFocus = document.activeElement === button;
    button.disabled = true;
    try {
      const done = note(await offer.act());
      done.tabIndex = -1;
      view.replaceWith(done);
      failureOver(done);
      if (hadFocus) {
        done.focus();
      }
    } catch (error) {
      view.replaceWith(errorContent(error));
    }
  });
  const view = withButton(error, button, () => {
    button.parentElement?.remove();
    failureOver(view.querySelector<HTMLElement>(".message-note")!);
    retry?.();
  });
  return view;
}

/** What was done about a failure, in its place. */
function note(text: string): HTMLParagraphElement {
  const said = line("message", text);
  said.className = "message-note";
  return said;
}

/**
 * The failure `done` stands for is over: `done` takes the place of its message, as a plain note, or, while the message holds more, as a
 * button still of use, the message stays as news. A notice gives itself its tone.
 */
function failureOver(done: HTMLElement): void {
  const message = done.closest<HTMLElement>(".message");
  if (message === null) {
    return;
  }
  if (message.querySelector(".message-body")!.textContent === done.textContent) {
    message.replaceWith(done);
  } else {
    setMessageTone(message, "info");
  }
}

function failureContent(error: unknown, retry?: () => void): HTMLElement {
  if (isFailure(error) && error.kind === "explained") {
    return explanationView(error.explanation, retry);
  }
  if (isFailure(error) && error.kind === "operationCancelled" && error.leftBehind !== null) {
    const view = document.createElement("div");
    view.className = "failure-parts";
    view.append(line("message", t("failureOperationCancelled")), explanationView(error.leftBehind, retry));
    return view;
  }
  const said = line("message", describeError(error));
  said.className = "failure";
  return said;
}

function explanationView(explanation: Explanation, retry?: () => void): HTMLElement {
  const view = document.createElement("div");
  view.className = "failure failure-explanation";
  view.dataset.testid = "failure-explanation";
  view.dataset.message = explanation.message.kind;
  const [wentWrong, next] = explanationTexts(explanation);
  view.append(wentWrong);
  const shown = shownOutput(explanation.message);
  if (shown !== null) {
    // A region in the tab order, so the keyboard can scroll output longer than the block.
    const output = document.createElement("pre");
    output.dataset.testid = shown.testid;
    output.tabIndex = 0;
    output.setAttribute("role", "region");
    output.setAttribute("aria-label", t(shown.label));
    output.textContent = shown.output;
    view.append(output);
  }
  view.append(next);
  const buttons = explanation.actions.map((action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.testid = "failure-action";
    button.dataset.action = action.action;
    button.textContent = t(FAILURE_ACTION_LABELS[action.action]);
    button.addEventListener("click", async () => {
      if (!(await ask(button, questionBefore(action)))) {
        return;
      }
      buttons.forEach((other) => (other.disabled = true));
      try {
        await takeFailureAction(action);
        const done = note(t("failureActionDone"));
        view.replaceWith(done);
        failureOver(done);
        retry?.();
      } catch (error) {
        view.replaceWith(failureContent(error, retry));
      }
    });
    return button;
  });
  if (buttons.length > 0) {
    view.append(messageActions(...buttons));
  }
  return view;
}

/** What went wrong, then what to do next. */
function explanationTexts({ message, nextStep }: Explanation): [HTMLParagraphElement, HTMLParagraphElement] {
  return [paragraph(describeExplainedMessage(message)), paragraph(t(NEXT_STEPS[nextStep]))];
}

function paragraph(text: string): HTMLParagraphElement {
  const said = document.createElement("p");
  said.textContent = text;
  return said;
}

/**
 * The part of a run an explained failure shows below its message, the one part of git's output
 * shown outside the operation log: what a hook wrote, or what git and the signing program wrote,
 * with the name screen readers give the block it shows in.
 */
function shownOutput(message: ExplainedMessage): { testid: string; label: StringKey; output: string } | null {
  switch (message.kind) {
    case "hookFailed":
      return { testid: "hook-output", label: "hookOutput", output: message.output };
    case "signingFailed":
      return { testid: "signing-output", label: "signingOutput", output: message.output };
    default:
      return null;
  }
}

function describeExplainedMessage(message: ExplainedMessage): string {
  switch (message.kind) {
    case "hookFailed":
      return t("failureHookFailed", { hook: message.hook });
    case "signingFailed":
      return t("failureSigningFailed");
    case "dubiousOwnership":
      return t("failureDubiousOwnership", { folder: message.folder });
    case "indexLocked":
      return t("failureIndexLocked", { lock: message.lock });
    case "shallowLocked":
      return t("failureShallowLocked", { lock: message.lock });
    case "mergeNotUndone":
      return t(message.localChangesInStash ? "failureMergeNotUndoneWithStash" : "failureMergeNotUndone");
    case "longPaths":
      return t("failureLongPaths");
    case "authenticationFailed":
      return t("failureAuthenticationFailed");
    case "hostKeyUnknown":
      return t("failureHostKeyUnknown");
    case "hostKeyChanged":
      return t("failureHostKeyChanged");
    case "serverUnreachable":
      return t("failureServerUnreachable");
    case "remoteWithoutRepository":
      return message.remote === null
        ? t("failureUrlWithoutRepository", { url: message.url })
        : t("failureRemoteWithoutRepository", { remote: message.remote, url: message.url });
    case "cloneTargetNotEmpty":
      return t("failureCloneTargetNotEmpty", { folder: message.folder });
    case "submodulesNotCloned": {
      const notCloned = t("failureSubmodulesNotCloned", { folder: message.folder });
      return message.cause === null
        ? notCloned
        : t("failureSubmodulesNotClonedCause", { message: notCloned, cause: describeExplainedMessage(message.cause) });
    }
  }
}

/** What the user reads when the local changes of a Repository cannot be saved in a stash. */
const LOCAL_CHANGES_NOT_SAVABLE_LABELS: Record<StashUnavailable, StringKey> = {
  noCommits: "failureLocalChangesNotSavableNoCommits",
};

const NEXT_STEPS: Record<NextStep, StringKey> = {
  fixHook: "nextStepFixHook",
  checkSigning: "nextStepCheckSigning",
  trustFolder: "nextStepTrustFolder",
  removeIndexLock: "nextStepRemoveIndexLock",
  removeShallowLock: "nextStepRemoveShallowLock",
  waitForOtherGitOperation: "nextStepWaitForOtherGitOperation",
  reviewStagedMerge: "nextStepReviewStagedMerge",
  enableLongPaths: "nextStepEnableLongPaths",
  checkCredentials: "nextStepCheckCredentials",
  verifyHostKey: "nextStepVerifyHostKey",
  checkChangedHostKey: "nextStepCheckChangedHostKey",
  checkConnection: "nextStepCheckConnection",
  checkRemoteUrl: "nextStepCheckRemoteUrl",
  chooseEmptyFolder: "nextStepChooseEmptyFolder",
  useOrDeleteClone: "nextStepUseOrDeleteClone",
};

const FAILURE_ACTION_LABELS: Record<FailureAction["action"], StringKey> = {
  trustFolder: "trustFolder",
  removeIndexLock: "removeLock",
  removeShallowLock: "removeLock",
};

/** What gikli asks before `action`: what it changes, as it loses nothing of the user's. */
function questionBefore(action: FailureAction): Question {
  switch (action.action) {
    case "trustFolder":
      return {
        about: action.action,
        title: t("trustFolderTitle"),
        explanation: t("trustFolderExplanation", { folder: action.folder }),
        paths: [action.folder],
        action: t("trustFolderConfirm"),
        loses: false,
      };
    case "removeIndexLock":
    case "removeShallowLock": {
      const { root } = action.repository;
      return {
        about: action.action,
        title: t("removeLockTitle"),
        explanation: t(action.action === "removeIndexLock" ? "removeIndexLockExplanation" : "removeShallowLockExplanation", { repository: root }),
        paths: [root],
        action: t("removeLockConfirm"),
        loses: false,
      };
    }
  }
}

/** The message for an error from the core: a {@link Failure}, or anything unexpected. */
export function describeError(error: unknown): string {
  return isFailure(error) ? describeFailure(error) : t("unexpectedError", { message: String(error) });
}

function describeFailure(failure: Failure): string {
  switch (failure.kind) {
    case "explained":
      return t("failureExplained", {
        message: describeExplainedMessage(failure.explanation.message),
        nextStep: t(NEXT_STEPS[failure.explanation.nextStep]),
      });
    case "operationCancelled":
      return t("failureOperationCancelled");
    case "cancelledCloneNotRemoved":
      return t("failureCancelledCloneNotRemoved", { folder: failure.folder, message: failure.message });
    case "gitNotFound":
      return t("failureGitNotFound");
    case "gitTooOld":
      return t("failureGitTooOld", {
        version: formatVersion(failure.version),
        minimum: formatVersion(failure.minimum),
      });
    case "gitUnrecognized":
      return t("failureGitUnrecognized");
    case "gitFailedToStart":
      return t("failureGitFailedToStart", { message: failure.message });
    case "settingsNotSaved":
      return t("failureSettingsNotSaved", { message: failure.message });
    case "projectNotSaved":
      return t("failureProjectNotSaved", { message: failure.message });
    case "folderNotCreated":
      return t("failureFolderNotCreated", { folder: failure.folder, message: failure.message });
    case "repositoryExists":
      return t("failureRepositoryExists", { folder: failure.folder });
    case "repositoryNotCreated":
      return t("failureRepositoryNotCreated", { folder: failure.folder });
    case "repositoryOutsideProject":
      return t("failureRepositoryOutsideProject", { folder: failure.folder });
    case "notARepositoryRoot":
      return t("failureNotARepositoryRoot", { folder: failure.folder });
    case "folderNotFound":
      return t("failureFolderNotFound", { folder: failure.folder });
    case "notInRepository":
      return t("failureNotInRepository", { folder: failure.folder });
    case "notAWorkingTree":
      return t("failureNotAWorkingTree", { folder: failure.folder });
    case "projectNotOpened":
      return t("failureProjectNotOpened", { folder: failure.folder });
    case "changesUnreadable":
      return t("failureChangesUnreadable", { folder: failure.folder });
    case "diffUnreadable":
      return t("failureDiffUnreadable", { path: failure.path });
    case "localFileUnreadable":
      return t("failureLocalFileUnreadable", { path: failure.path, message: failure.message });
    case "localSideNotEditable":
      return t("failureLocalSideNotEditable", { path: failure.path });
    case "localFileChanged":
      return t("failureLocalFileChanged", { path: failure.path });
    case "localFileNotSaved":
      return t("failureLocalFileNotSaved", { path: failure.path, message: failure.message });
    case "changelistGone":
      return t("failureChangelistGone");
    case "changelistNameEmpty":
      return t("failureChangelistNameEmpty");
    case "changelistNameTaken":
      return t("failureChangelistNameTaken", { name: failure.name });
    case "activeChangelistNotDeletable":
      return t("failureActiveChangelistNotDeletable");
    case "changelistsUnreadable":
      return t("failureChangelistsUnreadable", { file: failure.file, message: failure.message });
    case "activeChangelistMissing":
      return t("failureActiveChangelistMissing", { file: failure.file });
    case "changelistsFromNewerGikli":
      return t("failureChangelistsFromNewerGikli", { file: failure.file });
    case "changelistsNotSaved":
      return t("failureChangelistsNotSaved", { file: failure.file, message: failure.message });
    case "changesNotWatched":
      return t("failureChangesNotWatched", { folder: failure.folder, message: failure.message });
    case "cloneFailed":
      return t("failureCloneFailed", { url: failure.url, folder: failure.folder });
    case "filesNotAdded":
      return t("failureFilesNotAdded", { folder: failure.folder });
    case "filesNotUnstaged":
      return t("failureFilesNotUnstaged", { folder: failure.folder });
    case "filesNotRolledBack":
      return t("failureFilesNotRolledBack", { folder: failure.folder });
    case "rollbackListOutdated":
      return t("failureRollbackListOutdated");
    case "commitMessageEmpty":
      return t("failureCommitMessageEmpty");
    case "nothingToCommit":
      return t("failureNothingToCommit");
    case "nothingToAmend":
      return t("failureNothingToAmend");
    case "amendDuringOperation":
      // git amends during most of a rebase, so one is refused only when it stopped on a merge, and says so.
      if (failure.operation === "rebase") {
        return t("failureAmendDuringRebaseStoppedOnMerge");
      }
      return t("failureAmendDuringOperation", { operation: describeOperationKind(failure.operation) });
    case "commitFailed":
      return t("failureCommitFailed", { folder: failure.folder });
    case "notLastCommit":
      return t("failureNotLastCommit", { hash: failure.commit.slice(0, SHORT_HASH_LENGTH) });
    case "commitPushedToProtectedBranch":
      return t("failureCommitPushedToProtectedBranch", { hash: failure.commit.slice(0, SHORT_HASH_LENGTH), branch: failure.branch });
    case "backupNotSaved":
      return t("failureBackupNotSaved", { folder: failure.folder });
    case "backupNotRestored":
      return t("failureBackupNotRestored", { folder: failure.folder });
    case "branchMovedSinceRewrite":
      return t("failureBranchMovedSinceRewrite", { branch: failure.branch ?? "HEAD" });
    case "commitNotUndone":
      return t("failureCommitNotUndone", { folder: failure.folder });
    case "commitInputNotWritten":
      return t("failureCommitInputNotWritten", { folder: failure.folder, message: failure.message });
    case "logUnreadable":
      return t("failureLogUnreadable", { folder: failure.folder });
    case "logChanged":
      return t("failureLogChanged");
    case "noRemoteToFetchFrom":
      return t("failureNoRemoteToFetchFrom", { folder: failure.folder });
    case "historyNotFetched":
      return t("failureHistoryNotFetched", { folder: failure.folder, remote: failure.remote });
    case "noUpstream":
      return t("failureNoUpstream", { branch: failure.branch });
    case "fetchFailed":
      return t("failureFetchFailed", { folder: failure.folder });
    case "remoteNotFound":
      return t("failureRemoteNotFound", { remote: failure.remote });
    case "branchNameInvalid":
      return t("failureBranchNameInvalid", { name: failure.name });
    case "branchNameTaken":
      return t("failureBranchNameTaken", { name: failure.name });
    case "branchNotCreated":
      return t("failureBranchNotCreated", { folder: failure.folder, name: failure.name });
    case "checkoutFailed":
      return t("failureCheckoutFailed", { folder: failure.folder });
    case "checkoutBlocked":
      return t("failureCheckoutBlocked", { folder: failure.folder, files: [...failure.localChanges, ...failure.untrackedFiles].join(", ") });
    case "localCommitsWouldBeLost":
      return t(failure.commits === 1 ? "failureLocalCommitWouldBeLost" : "failureLocalCommitsWouldBeLost", {
        branch: failure.branch,
        remoteBranch: failure.remoteBranch,
        commits: String(failure.commits),
      });
    case "branchNotRenamed":
      return t("failureBranchNotRenamed", { folder: failure.folder, name: failure.name });
    case "upstreamNotUnset":
      return t("failureUpstreamNotUnset", { folder: failure.folder, name: failure.name });
    case "currentBranchNotDeleted":
      return t("failureCurrentBranchNotDeleted", { name: failure.name });
    case "branchNotDeleted":
      return t("failureBranchNotDeleted", { folder: failure.folder, name: failure.name });
    case "remoteBranchNotDeleted":
      return t("failureRemoteBranchNotDeleted", { folder: failure.folder, remote: failure.remote, branch: failure.branch });
    case "detachedHeadNotPushed":
      return t("failureDetachedHeadNotPushed");
    case "branchWithoutCommits":
      return t("failureBranchWithoutCommits", { branch: failure.branch });
    case "pushFailed":
      return t("failurePushFailed", { folder: failure.folder });
    case "pushRejected":
      return t("failurePushRejected", { folder: failure.folder, remote: failure.remote, branch: failure.branch });
    case "updateStoppedOnConflicts":
      return t("failureUpdateStoppedOnConflicts", { folder: failure.folder });
    case "detachedHeadNotPulled":
      return t("failureDetachedHeadNotPulled");
    case "pullFailed":
      return t("failurePullFailed", { folder: failure.folder });
    case "mergeBlocked":
      return t("failureMergeBlocked", { folder: failure.folder, files: [...failure.localChanges, ...failure.untrackedFiles].join(", ") });
    case "mergeFailed":
      return t("failureMergeFailed", { folder: failure.folder });
    case "commitOnCurrentBranch":
      return t("failureCommitOnCurrentBranch", { hash: failure.commit.slice(0, SHORT_HASH_LENGTH) });
    case "operationAlreadyInProgress":
      return t("failureOperationAlreadyInProgress", { operation: describeOperationKind(failure.operation) });
    case "commitsToPickNotKept":
      return t("failureCommitsToPickNotKept", { file: failure.file, message: failure.message });
    case "cherryPickFailed":
      return t("failureCherryPickFailed", { folder: failure.folder });
    case "commitNotOnCurrentBranch":
      return t("failureCommitNotOnCurrentBranch", { hash: failure.commit.slice(0, SHORT_HASH_LENGTH) });
    case "commitsToRevertNotKept":
      return t("failureCommitsToRevertNotKept", { file: failure.file, message: failure.message });
    case "stagedChangesBlockRevert":
      return t("failureStagedChangesBlockRevert", { folder: failure.folder, files: failure.paths.join(", ") });
    case "nextRevertFailed": {
      const hash = failure.commit.slice(0, SHORT_HASH_LENGTH);
      const reason = describeFailure(failure.failure);
      return failure.left.length === 0
        ? t("failureNextRevertFailed", { hash, reason })
        : t("failureNextRevertFailedWithLeft", { hash, reason, left: failure.left.map((left) => left.slice(0, SHORT_HASH_LENGTH)).join(", ") });
    }
    case "revertFailed":
      return t("failureRevertFailed", { folder: failure.folder });
    case "localChangesNotKeptForMerge":
      return t("failureLocalChangesNotKeptForMerge", { file: failure.file, message: failure.message });
    case "pullOptionsIncompatible":
      return t("failurePullOptionsIncompatible", { first: failure.first, second: failure.second });
    case "remoteNameTaken":
      return t("failureRemoteNameTaken", { name: failure.name });
    case "remoteNameInvalid":
      return t("failureRemoteNameInvalid", { name: failure.name });
    case "remoteUrlEmpty":
      return t("failureRemoteUrlEmpty");
    case "remoteNotAdded":
      return t("failureRemoteNotAdded", { folder: failure.folder, name: failure.name });
    case "branchesUnreadable":
      return t("failureBranchesUnreadable", { folder: failure.folder });
    case "revisionNotFound":
      return t("failureRevisionNotFound", { revision: failure.revision });
    case "fileVersionNotRestored":
      return t("failureFileVersionNotRestored", { path: failure.path });
    case "stashUnavailable":
      return t(STASH_UNAVAILABLE_LABELS[failure.reason]);
    case "localChangesNotSavable":
      return t(LOCAL_CHANGES_NOT_SAVABLE_LABELS[failure.reason], { folder: failure.folder });
    case "nothingToStash":
      return t("failureNothingToStash", { folder: failure.folder });
    case "notStashed":
      return t("failureNotStashed", { folder: failure.folder });
    case "stashesUnreadable":
      return t("failureStashesUnreadable", { folder: failure.folder });
    case "stashNotFound":
      return t("failureStashNotFound", { hash: failure.hash.slice(0, SHORT_HASH_LENGTH) });
    case "stashNotDropped":
      return t("failureStashNotDropped", { folder: failure.folder });
    case "stashesChanged":
      return t("failureStashesChanged", { folder: failure.folder });
    case "stashesNotCleared":
      return t("failureStashesNotCleared", { folder: failure.folder });
    case "stashNotApplied":
      return t("failureStashNotApplied", { folder: failure.folder });
    case "searchPatternInvalid":
      return t("failureSearchPatternInvalid", { message: failure.message });
    case "commitMessagesUnreadable":
      return t("failureCommitMessagesUnreadable", { folder: failure.folder });
    case "commitIdentityMissing":
      return t("failureCommitIdentityMissing");
    case "commitIdentityEmpty":
      return t("failureCommitIdentityEmpty");
    case "commitIdentityNotSaved":
      return t("failureCommitIdentityNotSaved", { folder: failure.folder });
    case "lockNotRemoved":
      return t("failureLockNotRemoved", { lock: failure.lock, message: failure.message });
    case "folderNotTrusted":
      return t("failureFolderNotTrusted", { folder: failure.folder });
    case "noOperationInProgress":
      return t("failureNoOperationInProgress");
    case "operationActionNotOffered":
      return t("failureOperationActionNotOffered", { action: describeOperationAction(failure.action) });
    case "conflictsNotResolved":
      return t("failureConflictsNotResolved");
    case "fileNotInConflict":
      return t("failureFileNotInConflict", { path: failure.path });
    case "filesNotResolved":
      return t("failureFilesNotResolved", { folder: failure.folder });
    case "operationActionFailed":
      return t("failureOperationActionFailed", {
        action: describeOperationAction(failure.action),
        operation: describeOperationKind(failure.operation),
        folder: failure.folder,
      });
    case "notificationGone":
      return t("failureNotificationGone");
    case "notificationActionNotOffered":
      return t("failureNotificationActionNotOffered");
    case "promptGone":
      return t("failurePromptGone");
    case "operationRunning":
      // In the words of its row in the Operation strip, which names no Repository where the tab names the only one.
      return t("failureOperationRunning", { operation: describeOperation(failure.operation, null).text });
  }
}
