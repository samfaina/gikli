// The panel next to the changes where the user commits the files ticked in their rows, as in JetBrains IDEs: it holds amend, the
// message and the commit actions, and does not list the files again. It blocks nothing: the changes stay in reach while it is open.
// While a revert is in progress, it starts from the inverse commit: the files the reverted commit changed ticked, and the automatic message.
// While a merge is in progress, it asks before a commit that leaves any change out of the merge commit.

import {
  amendLastCommit,
  amendWithStaged,
  commitFiles,
  commitStaged,
  commitWarning,
  isFailure,
  lastCommitMessage,
  operationInProgress,
  prefilledCommitMessage,
  preparedRevert,
  previousCommitMessages,
  pushAfterCommit,
  setCommitIdentity,
  settings,
  type Change,
  type ChangeSet,
  type CommitWarning,
  type PushTarget,
  type Repository,
} from "./core";
import type { CommitTicks } from "./commit-ticks";
import { announcePrimaryActionShortcut, isPrimaryActionShortcut } from "./dom";
import { createModalDialog, modalActions, modalCheck, modalField } from "./modal-dialog";
import { makeSelect } from "./select";
import { t } from "./strings";
import type { ClosingTab } from "./tab-lifecycle";

/** What the panel needs from the view of the Repository around it. */
export interface CommitPanelHost extends ClosingTab {
  repository: Repository;
  /** The files the commit takes, which the rows of the changes tick. */
  ticks: CommitTicks;
  /** The panel changed which files are ticked, as for a revert, so the rows show it. */
  ticksChanged(): void;
  /** The folder of the Project shown, whose tab shows the notifications of a commit, as of an amend. */
  project(): string | null;
  /** What to say about a change besides its path. */
  describeChange(change: Change): string;
  /** A commit went through, so the changes need reading again. */
  committed(): void;
  /** Commit and push went through its commit, and the push dialog is to open for the Repository. */
  openPushDialog(): void;
  /** Commit and push pushed at once, as the settings suppress the dialog, so the branches may have moved, even when the push failed. */
  branchesMoved(): void;
  /**
   * That push was rejected by `target`, the upstream of the current branch, as it has incoming commits, so the user
   * chooses how to integrate them. `pushed` runs once the push went through after all.
   */
  pushRejected(target: PushTarget, pushed: () => void): void;
  /** What to show for an error from the core. `retry` runs once the user has done what it offers. */
  errorView(error: unknown, retry?: () => void): HTMLElement;
}

export interface CommitPanel {
  view: HTMLElement;
  /** The modal dialogs the panel opens, to place beside it rather than in it, so that the panel's styles do not reach them. */
  dialogs: HTMLElement[];
  /** The changes were read again and are now `changeSet`, with the ticks already following them. */
  drawn(changeSet: ChangeSet): void;
  /** The user ticked or unticked files in the rows. */
  ticked(): void;
}

/** Commits the files ticked in the rows of the changes, or the Staged changes in Staging mode. */
export function createCommitPanel(host: CommitPanelHost): CommitPanel {
  const { ticks } = host;
  const view = document.createElement("form");
  view.className = "commit-panel";
  view.dataset.testid = "commit-panel";
  view.setAttribute("aria-label", t("commitTitle"));
  const title = document.createElement("h3");
  title.textContent = t("commitTitle");
  // What Commit takes, in a word, as the rows that tick it can be scrolled out of sight.
  const summary = document.createElement("p");
  summary.className = "commit-summary";
  summary.dataset.testid = "commit-summary";
  // Ticking a row says nothing of itself to a screen reader: what Commit takes now is read out.
  summary.setAttribute("aria-live", "polite");
  const heading = document.createElement("div");
  heading.className = "commit-heading";
  heading.append(title, summary);

  const amend = document.createElement("input");
  amend.type = "checkbox";
  amend.dataset.testid = "commit-amend";
  const amendLabel = document.createElement("label");
  amendLabel.className = "commit-check";
  amendLabel.append(amend, document.createTextNode(t("commitAmend")));

  const message = document.createElement("textarea");
  message.dataset.testid = "commit-message";
  message.rows = 4;
  message.spellcheck = false;
  message.setAttribute("aria-label", t("commitMessage"));
  message.placeholder = t("commitMessage");

  const previousMessages = makeSelect(document.createElement("button"));
  previousMessages.dataset.testid = "commit-previous-messages";
  previousMessages.setAttribute("aria-label", t("commitPreviousMessages"));
  previousMessages.hidden = true;

  const result = document.createElement("div");
  result.dataset.testid = "commit-result";
  result.setAttribute("role", "status");
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "button-primary";
  submit.dataset.testid = "commit-submit";
  const submitAndPush = document.createElement("button");
  submitAndPush.type = "button";
  submitAndPush.dataset.testid = "commit-and-push-submit";

  const identity = identityForm(host, () => void commit());
  const warning = warningForm(() => void commitUnlessMergeLeavesOut());
  const mergeCheck = mergeCheckForm(host.describeChange, () => void commit());
  const options = document.createElement("div");
  options.className = "commit-options";
  options.append(amendLabel, previousMessages);
  const buttons = document.createElement("div");
  buttons.className = "commit-actions";
  buttons.append(submit, submitAndPush);
  view.append(heading, options, message, warning.view, mergeCheck.view, result, buttons);

  let shownChanges: ChangeSet | null = null;
  let committing = false;
  /** Whether the commit the user asked for is Commit and push, so the push follows it. */
  let pushAfter = false;
  /** What gikli last put in the message: while the message is still this, the user has not written over it. Null when what is there has to stay. */
  let prefilled: string | null = "";
  /** The ticked files and comments the message was last pre-filled for, so that reading the changes again asks for nothing new. */
  let prefilledFor = "";
  /** Tells the last request for a pre-filled message from those it replaced. */
  let prefillRequests = 0;
  /** The commit whose revert the ticks and the message were last set for, so that what the user changes in them stays. */
  let revertShown: string | null = null;
  /** Tells the last request for the revert in progress from those it replaced. */
  let revertRequests = 0;

  const updateSubmit = (): void => {
    const staging = shownChanges?.staging ?? null;
    const nothingToCommit = staging !== null ? staging.staged.changes.length === 0 && !staging.merging : ticks.paths().length === 0;
    submit.disabled = committing || nothingToCommit || message.value.trim() === "";
    submit.textContent = t(amend.checked ? "commitSubmitAmend" : "commitSubmit");
    submitAndPush.disabled = submit.disabled;
    submitAndPush.textContent = t(amend.checked ? "commitAndPushSubmitAmend" : "commitAndPushSubmit");
  };
  message.addEventListener("input", () => {
    if (message.value === "") {
      prefilled = "";
    }
    updateSubmit();
  });

  previousMessages.addEventListener("change", () => {
    message.value = previousMessages.value;
    previousMessages.value = "";
    updateSubmit();
  });

  /** Offers the messages of the user's last commits, when there are any. */
  async function loadPreviousMessages(): Promise<void> {
    try {
      const messages = await previousCommitMessages(host.repository);
      const firstLine = (text: string): string => text.split("\n", 1)[0] ?? text;
      const prompt = { value: "", label: t("commitPreviousMessages") };
      previousMessages.offer([prompt, ...messages.map((text) => ({ value: text, label: firstLine(text) }))]);
      previousMessages.hidden = messages.length === 0;
    } catch (error) {
      showResult(host.errorView(error));
    }
  }

  amend.addEventListener("change", () => {
    updateSubmit();
    void prefillMessage();
  });

  /** Starts the message from the last commit when amending, or else from what the ticked files call for, unless the user has written one. */
  async function prefillMessage(): Promise<void> {
    // A read while a commit goes on can show the committed files gone before the commit is over: the message stays the one
    // being committed, and the commit decides what comes after it.
    if (shownChanges === null || committing || message.value !== prefilled) {
      return;
    }
    // Staging mode commits no Changelist, so no comment of one starts the message.
    const paths = shownChanges.staging !== null ? [] : ticks.paths();
    const askedFor = JSON.stringify([amend.checked, paths, shownChanges.changelists.map((list) => [list.id, list.comment])]);
    // The last commit can change whenever the changes are read again, so an amend asks each time.
    if (askedFor === prefilledFor && !amend.checked) {
      return;
    }
    prefilledFor = askedFor;
    const request = ++prefillRequests;
    try {
      const text = await (amend.checked ? lastCommitMessage(host.repository) : prefilledCommitMessage(host.repository, paths));
      if (request === prefillRequests && !committing && message.value === prefilled) {
        message.value = text ?? "";
        // Read back, as the box gives its line ends its own way.
        prefilled = message.value;
        updateSubmit();
      }
    } catch (error) {
      if (request === prefillRequests) {
        showResult(host.errorView(error));
      }
    }
  }

  /** Puts `text` in the summary, which is read out only when it changes. */
  const say = (text: string): void => {
    if (summary.textContent !== text) {
      summary.textContent = text;
    }
  };

  /** Says what Commit takes, then updates the buttons and the message for it. */
  function draw(): void {
    if (shownChanges === null) {
      return;
    }
    if (shownChanges.staging !== null) {
      const staged = shownChanges.staging.staged.changes.length;
      say(staged === 0 ? t("commitNothingStaged") : staged === 1 ? t("commitStagedOne") : t("commitStagedMany", { count: String(staged) }));
    } else {
      const tickable = shownChanges.changelists.some((list) => list.group.changes.length > 0) || shownChanges.unversionedFiles.changes.length > 0;
      const count = ticks.paths().length;
      say(
        !tickable
          ? t("commitNothing")
          : count === 0
            ? t("commitNothingTicked")
            : count === 1
              ? t("commitTickedOne")
              : t("commitTickedMany", { count: String(count) }),
      );
    }
    updateSubmit();
    void prefillMessage();
  }

  /**
   * Shows `content` in place of what the panel last said. What it said can hold the focus, as the block of a hook's output: the
   * focus then stays in the panel, on the message.
   */
  function showResult(...content: (Node | string)[]): void {
    const hadFocus = result.contains(document.activeElement);
    result.replaceChildren(...content);
    if (hadFocus) {
      message.focus();
    }
  }

  /** Starts a step of committing and clears what the last one showed. False while one is going on. */
  function startCommitting(): boolean {
    if (committing) {
      return false;
    }
    committing = true;
    updateSubmit();
    showResult();
    warning.close();
    mergeCheck.close();
    return true;
  }

  /** Ends a step of committing, so that the next one can start. */
  function endCommitting(): void {
    committing = false;
    updateSubmit();
  }

  /** Commits, unless the Repository is somewhere the user should hear about first. */
  async function commitUnlessWarned(): Promise<void> {
    if (!startCommitting()) {
      return;
    }
    let checked: { found: CommitWarning | null } | { error: unknown };
    try {
      checked = { found: await commitWarning(host.repository) };
    } catch (error) {
      checked = { error };
    }
    // With nothing to ask, the commit goes on whatever became of the tab: the user asked for it.
    if ("found" in checked && checked.found === null) {
      endCommitting();
      await commitUnlessMergeLeavesOut();
      return;
    }
    host.whenOpen(() => {
      endCommitting();
      if ("error" in checked) {
        showResult(host.errorView(checked.error, () => void commitUnlessWarned()));
      } else if (checked.found !== null) {
        warning.ask(checked.found);
      }
    });
  }

  /** Commits, unless a merge is in progress and the commit leaves out changes, which the user confirms first. */
  async function commitUnlessMergeLeavesOut(): Promise<void> {
    if (!startCommitting()) {
      return;
    }
    let checked: { leftOut: Change[] } | { error: unknown };
    try {
      checked = { leftOut: await changesLeftOutOfMerge() };
    } catch (error) {
      checked = { error };
    }
    if ("leftOut" in checked && checked.leftOut.length === 0) {
      endCommitting();
      await commit();
      return;
    }
    host.whenOpen(() => {
      endCommitting();
      if ("error" in checked) {
        showResult(host.errorView(checked.error, () => void commitUnlessMergeLeavesOut()));
      } else {
        mergeCheck.ask(checked.leftOut);
      }
    });
  }

  /**
   * The changes of the Changelists the commit leaves out while a merge is in progress, none otherwise. Staging mode commits what
   * the user staged, and a cherry-pick, a revert or a rebase is no merge commit, so they ask nothing. As in JetBrains, only a commit
   * with a change of the Changelists ticked asks: one of Unversioned Files alone does not.
   */
  async function changesLeftOutOfMerge(): Promise<Change[]> {
    const project = host.project();
    if (shownChanges === null || shownChanges.staging !== null || project === null) {
      return [];
    }
    const changes = shownChanges.changelists.flatMap((list) => list.group.changes);
    const leftOut = changes.filter((change) => !ticks.has(change.path));
    if (leftOut.length === 0 || leftOut.length === changes.length) {
      return [];
    }
    const operation = await operationInProgress(project, host.repository);
    return operation?.kind === "merge" ? leftOut : [];
  }

  async function commit(): Promise<void> {
    if (!startCommitting()) {
      return;
    }
    // The panel shows only in the window of a Project.
    const project = host.project();
    if (project === null) {
      endCommitting();
      return;
    }
    let outcome: CommitOutcome;
    try {
      /** What kept the next revert from following a commit that went through, if anything did. */
      let nextRevertFailed: unknown = null;
      try {
        if (shownChanges?.staging != null) {
          await (amend.checked
            ? amendWithStaged(project, host.repository, message.value)
            : commitStaged(project, host.repository, message.value));
        } else {
          await (amend.checked
            ? amendLastCommit(project, host.repository, ticks.paths(), message.value)
            : commitFiles(project, host.repository, ticks.paths(), message.value));
        }
      } catch (error) {
        if (!isFailure(error) || error.kind !== "nextRevertFailed") {
          throw error;
        }
        nextRevertFailed = error;
      }
      outcome = { clear: (await settings()).clearCommitMessageAfterCommit, nextRevertFailed };
    } catch (error) {
      outcome = { error };
    }
    const pushes = pushAfter && !("error" in outcome);
    /** What is left to show once the commit, and the push after it, ended. */
    const done = (): void => {
      if (!("error" in outcome) && outcome.nextRevertFailed !== null) {
        result.prepend(host.errorView(outcome.nextRevertFailed));
      }
      endCommitting();
    };
    // While its tab is closing, the panel goes on committing until the tab stays or closes.
    host.whenOpen(() => {
      showCommit(outcome);
      if (!pushes) {
        done();
      }
    });
    // The push of Commit and push is part of what the user asked for: it goes on whatever became of the tab.
    if (pushes) {
      await pushAfterCommitted(done);
    }
  }

  /** Shows how a commit ended. */
  function showCommit(outcome: CommitOutcome): void {
    if ("error" in outcome) {
      const { error } = outcome;
      if (isFailure(error) && error.kind === "commitIdentityMissing") {
        identity.ask(error.nameMissing, error.emailMissing);
      } else {
        showResult(host.errorView(error, () => void commit()));
      }
      return;
    }
    // The next commit is a new one unless the user says otherwise.
    amend.checked = false;
    if (outcome.clear) {
      message.value = "";
      prefilled = "";
      prefilledFor = "";
      // What a read made during the commit asked for would fill the box that was just cleared.
      prefillRequests++;
    } else {
      prefilled = null;
    }
    identity.close();
    void loadPreviousMessages();
    host.committed();
  }

  /**
   * The push of Commit and push, once its commit went through, with `then` once it showed how it ended. A failed push leaves the
   * commit made, and offers the push again.
   */
  async function pushAfterCommitted(then: () => void): Promise<void> {
    let pushed: { after: Awaited<ReturnType<typeof pushAfterCommit>> } | { error: unknown };
    try {
      pushed = { after: await pushAfterCommit(host.repository) };
    } catch (error) {
      pushed = { error };
    }
    host.whenOpen(() => {
      showPush(pushed);
      then();
    });
  }

  function showPush(pushed: { after: Awaited<ReturnType<typeof pushAfterCommit>> } | { error: unknown }): void {
    if ("after" in pushed) {
      const { after } = pushed;
      if (after.kind === "dialog") {
        host.openPushDialog();
      } else {
        showResult(t("commitAndPushPushed", { target: `${after.target.remote}/${after.target.branch}` }));
        host.branchesMoved();
      }
    } else {
      const { error } = pushed;
      const failed = host.errorView(error, () => void pushAgain());
      // A refused push says it was not started, which alone would read as if the commit was not made either.
      if (isFailure(error) && error.kind === "operationRunning") {
        showResult(t("commitAndPushNotPushed"), failed);
      } else {
        showResult(failed);
      }
      // A push that failed may still have moved remote branches.
      host.branchesMoved();
      if (isFailure(error) && error.kind === "pushRejected") {
        const target = { remote: error.remote, branch: error.branch };
        host.pushRejected(target, () => {
          showResult(t("commitAndPushPushed", { target: `${target.remote}/${target.branch}` }));
        });
      }
    }
  }

  /** Pushes again after Commit and push failed to, holding the panel as a commit would. */
  async function pushAgain(): Promise<void> {
    if (!startCommitting()) {
      return;
    }
    await pushAfterCommitted(endCommitting);
  }

  view.addEventListener("submit", (event) => {
    event.preventDefault();
    pushAfter = false;
    void commitUnlessWarned();
  });
  // Ctrl+Enter, Cmd+Enter on a Mac, anywhere in the panel does what Commit does, never Commit and Push; nothing while Commit is
  // disabled. The form of the commit identity, a modal dialog beside the panel, takes it for its own Save and Commit.
  announcePrimaryActionShortcut(submit);
  view.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || !isPrimaryActionShortcut(event)) {
      return;
    }
    event.preventDefault();
    if (!event.repeat) {
      submit.click();
    }
  });
  submitAndPush.addEventListener("click", () => {
    pushAfter = true;
    void commitUnlessWarned();
  });

  /**
   * Starts from the revert in progress, once for each commit it undoes: ticks the files the commit changed, and only those, and
   * puts its automatic message in, so the user unticks what they keep out of the inverse commit.
   */
  async function followRevert(): Promise<void> {
    const request = ++revertRequests;
    try {
      const prepared = await preparedRevert(host.repository);
      if (request !== revertRequests || shownChanges === null) {
        return;
      }
      if (prepared === null || prepared.commit === revertShown) {
        revertShown = prepared?.commit ?? null;
        return;
      }
      revertShown = prepared.commit;
      ticks.only(prepared.paths);
      host.ticksChanged();
      amend.checked = false;
      message.value = prepared.message;
      prefilled = message.value;
      prefilledFor = "";
      prefillRequests++;
      draw();
    } catch (error) {
      if (request === revertRequests) {
        showResult(host.errorView(error));
      }
    }
  }

  updateSubmit();
  void loadPreviousMessages();
  return {
    view,
    dialogs: [identity.view],
    drawn: (changeSet) => {
      shownChanges = changeSet;
      draw();
      void followRevert();
    },
    ticked: draw,
  };
}

/** How a commit ended: whether to clear its message and what kept the next revert from following it, or why it failed. */
type CommitOutcome = { clear: boolean; nextRevertFailed: unknown } | { error: unknown };

/** A form that asks before a commit, with `content` above its buttons, and lets the user commit anyway or leave it. */
function askingForm(testId: string, content: HTMLElement[], proceed: () => void): { view: HTMLElement; open: () => void; close: () => void } {
  const view = document.createElement("div");
  view.className = "changelist-form";
  view.dataset.testid = testId;
  view.setAttribute("role", "alert");
  view.hidden = true;

  const close = (): void => {
    view.hidden = true;
  };
  const button = (suffix: string, label: string, clicked: () => void): HTMLButtonElement => {
    const element = document.createElement("button");
    element.type = "button";
    element.dataset.testid = `${testId}-${suffix}`;
    element.textContent = label;
    element.addEventListener("click", clicked);
    return element;
  };
  view.append(
    ...content,
    modalActions(button("cancel", t("commitWarningCancel"), close), button("proceed", t("commitWarningProceed"), proceed)),
  );

  return {
    view,
    close,
    open: () => {
      view.hidden = false;
    },
  };
}

/** Says where a commit would go and lets the user go on with it or leave it. */
function warningForm(proceed: () => void): { view: HTMLElement; ask: (found: CommitWarning) => void; close: () => void } {
  const text = document.createElement("p");
  text.dataset.testid = "commit-warning-text";
  const form = askingForm("commit-warning", [text], proceed);

  return {
    view: form.view,
    close: form.close,
    ask: (found) => {
      text.textContent = t(found === "rebase" ? "commitWarningRebase" : "commitWarningDetachedHead");
      form.open();
    },
  };
}

/** Lists the changes a merge commit would leave out and lets the user commit anyway or leave it. */
function mergeCheckForm(
  describeChange: CommitPanelHost["describeChange"],
  proceed: () => void,
): { view: HTMLElement; ask: (leftOut: Change[]) => void; close: () => void } {
  const text = document.createElement("p");
  text.textContent = t("commitMergeLeavesOut");
  const list = document.createElement("ul");
  list.dataset.testid = "commit-merge-check-files";
  const form = askingForm("commit-merge-check", [text, list], proceed);

  return {
    view: form.view,
    close: form.close,
    ask: (leftOut) => {
      list.replaceChildren(
        ...leftOut.map((change) => {
          const item = document.createElement("li");
          item.dataset.testid = "commit-merge-check-file";
          item.dataset.path = change.path;
          item.textContent = t("commitFile", { path: change.path, description: describeChange(change) });
          return item;
        }),
      );
      form.open();
    },
  };
}

/** A form that asks for the name or email git is missing, in a modal dialog, saves them and goes on with the commit. */
function identityForm(
  host: CommitPanelHost,
  saved: () => void,
): { view: HTMLElement; ask: (nameMissing: boolean, emailMissing: boolean) => void; close: () => void } {
  const form = document.createElement("form");
  form.className = "modal-form";
  form.dataset.testid = "commit-identity";
  const title = document.createElement("h2");
  title.textContent = t("commitIdentityTitle");
  const explanation = document.createElement("p");
  explanation.textContent = t("commitIdentityExplanation");

  const field = (testId: string, text: string): { label: HTMLLabelElement; input: HTMLInputElement } => {
    const input = document.createElement("input");
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.dataset.testid = testId;
    // The commit needs what git is missing, so the form starts on the first one empty.
    input.setAttribute("aria-required", "true");
    return { label: modalField(text, input), input };
  };
  const name = field("commit-identity-name", t("commitIdentityName"));
  const email = field("commit-identity-email", t("commitIdentityEmail"));

  const everywhere = document.createElement("input");
  everywhere.type = "checkbox";
  everywhere.dataset.testid = "commit-identity-everywhere";

  const message = document.createElement("div");
  message.className = "modal-message";
  message.dataset.testid = "commit-identity-message";
  message.setAttribute("role", "alert");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.dataset.testid = "commit-identity-cancel";
  cancel.textContent = t("commitIdentityCancel");
  const save = document.createElement("button");
  save.type = "submit";
  save.className = "button-primary";
  save.dataset.testid = "commit-identity-save";
  save.textContent = t("commitIdentitySave");
  form.append(title, explanation, name.label, email.label, modalCheck(everywhere, t("commitIdentityEverywhere")), message, modalActions(cancel, save));
  const modal = createModalDialog("commit-identity-dialog", form, { title, description: explanation });

  const close = (): void => modal.close();
  cancel.addEventListener("click", close);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const answerTo = ({ label, input }: { label: HTMLLabelElement; input: HTMLInputElement }): string | null =>
      label.hidden ? null : input.value;
    save.disabled = true;
    message.textContent = "";
    let failure: { error: unknown } | null = null;
    try {
      await setCommitIdentity(host.repository, answerTo(name), answerTo(email), everywhere.checked);
    } catch (error) {
      failure = { error };
    }
    host.whenOpen(() => {
      save.disabled = false;
      if (failure !== null) {
        message.replaceChildren(host.errorView(failure.error));
        return;
      }
      // Closed meanwhile, the commit was cancelled: the name and email are saved, and nothing is committed.
      if (modal.isOpen()) {
        close();
        saved();
      }
    });
  });

  return {
    view: modal.dialog,
    close,
    ask: (nameMissing, emailMissing) => {
      name.label.hidden = !nameMissing;
      email.label.hidden = !emailMissing;
      everywhere.checked = true;
      message.textContent = "";
      modal.open(cancel);
    },
  };
}
