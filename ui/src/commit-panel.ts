// The panel next to the changes where the user commits a Changelist or selected files. It blocks nothing: the changes stay in reach while it is open.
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
import { t } from "./strings";
import { describeTarget, trace } from "./trace";

/** What the panel needs from the view of the Repository around it. */
export interface CommitPanelHost {
  repository: Repository;
  /** The folder of the Project shown, whose window shows the notification of an amend. */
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
  /** The changes were read again and are now `changeSet`. */
  drawn(changeSet: ChangeSet): void;
}

/** The files the panel shows under one heading. */
interface FileGroup {
  /** Tells this group's checkbox from the others, when the panel is drawn again. */
  key: string;
  testId: string;
  name: string;
  changes: Change[];
}

/** Lets the user tick files, with the Active changelist ticked to begin with, and commit them. */
export function createCommitPanel(host: CommitPanelHost): CommitPanel {
  const view = document.createElement("form");
  view.className = "changelist-form commit-panel";
  view.dataset.testid = "commit-panel";
  view.setAttribute("aria-label", t("commitTitle"));
  const title = document.createElement("h3");
  title.textContent = t("commitTitle");
  const files = document.createElement("div");
  files.className = "commit-files";

  const amend = document.createElement("input");
  amend.type = "checkbox";
  amend.dataset.testid = "commit-amend";
  const amendLabel = document.createElement("label");
  amendLabel.className = "changelist-form-check";
  amendLabel.append(amend, document.createTextNode(t("commitAmend")));

  const message = document.createElement("textarea");
  message.dataset.testid = "commit-message";
  message.rows = 4;
  message.spellcheck = false;
  const messageLabel = document.createElement("label");
  messageLabel.append(document.createTextNode(t("commitMessage")), message);

  const previousMessages = document.createElement("select");
  previousMessages.dataset.testid = "commit-previous-messages";
  previousMessages.setAttribute("aria-label", t("commitPreviousMessages"));
  previousMessages.hidden = true;

  const result = document.createElement("div");
  result.dataset.testid = "commit-result";
  result.setAttribute("role", "status");
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.dataset.testid = "commit-submit";
  const submitAndPush = document.createElement("button");
  submitAndPush.type = "button";
  submitAndPush.dataset.testid = "commit-and-push-submit";

  const identity = identityForm(host.repository, host.errorView, () => void commit());
  const warning = warningForm(() => void commitUnlessMergeLeavesOut());
  const mergeCheck = mergeCheckForm(host.describeChange, () => void commit());
  view.append(title, files, amendLabel, messageLabel, previousMessages, identity.view, warning.view, mergeCheck.view, result, submit, submitAndPush);
  // TEMPORARY (#244)
  for (const type of ["pointerdown", "pointerup", "click"]) {
    view.addEventListener(
      type,
      (event) => trace(`${type} ${describeTarget(event.target)} trusted=${event.isTrusted} y=${(event as MouseEvent).clientY} ${where()}`),
      true,
    );
  }
  const where = (): string => `scrollY=${window.scrollY} panelTop=${view.getBoundingClientRect().top} amendTop=${amend.getBoundingClientRect().top}`;
  document.addEventListener("scroll", (event) => trace(`scroll ${describeTarget(event.target)} ${where()}`), true);

  let ticked = new Set<string>();
  /** The files of the Active changelist the last time, so that one the user unticked is told from one that just came in. */
  let shownActivePaths = new Set<string>();
  /** The Active changelist the ticks started from. */
  let activeId: string | null = null;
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
    const nothingToCommit = staging !== null ? staging.staged.changes.length === 0 && !staging.merging : ticked.size === 0;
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
    previousMessages.selectedIndex = 0;
    updateSubmit();
  });

  /** Offers the messages of the user's last commits, when there are any. */
  async function loadPreviousMessages(): Promise<void> {
    try {
      const messages = await previousCommitMessages(host.repository);
      const firstLine = (text: string): string => text.split("\n", 1)[0] ?? text;
      previousMessages.replaceChildren(new Option(t("commitPreviousMessages"), ""), ...messages.map((text) => new Option(firstLine(text), text)));
      previousMessages.hidden = messages.length === 0;
    } catch (error) {
      result.replaceChildren(host.errorView(error));
    }
  }

  amend.addEventListener("change", (event) => {
    trace(`amend change -> ${amend.checked} trusted=${event.isTrusted}`); // TEMPORARY (#244)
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
    const paths = shownChanges.staging !== null ? [] : [...ticked].sort();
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
        trace(`prefill ${JSON.stringify(text)} amend=${amend.checked}`); // TEMPORARY (#244)
        message.value = text ?? "";
        // Read back, as the box gives its line ends its own way.
        prefilled = message.value;
        updateSubmit();
      }
    } catch (error) {
      if (request === prefillRequests) {
        result.replaceChildren(host.errorView(error));
      }
    }
  }

  const tickBox = (key: string, checked: boolean, toggled: (checked: boolean) => void): HTMLInputElement => {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.dataset.tick = key;
    box.checked = checked;
    box.addEventListener("change", (event) => {
      trace(`tick change ${key} -> ${box.checked} trusted=${event.isTrusted} ticked before=${JSON.stringify([...ticked])}`); // TEMPORARY (#244)
      toggled(box.checked);
    });
    return box;
  };

  const setTicked = (path: string, checked: boolean): void => {
    if (checked) {
      ticked.add(path);
    } else {
      ticked.delete(path);
    }
  };

  const groupView = (group: FileGroup): HTMLElement => {
    const section = document.createElement("div");
    section.dataset.testid = group.testId;
    section.dataset.name = group.name;
    const paths = group.changes.map((change) => change.path);
    const tickedPaths = paths.filter((path) => ticked.has(path));
    const box = tickBox(group.key, tickedPaths.length === paths.length, (checked) => {
      paths.forEach((path) => setTicked(path, checked));
      draw();
    });
    box.indeterminate = tickedPaths.length > 0 && tickedPaths.length < paths.length;
    const heading = document.createElement("label");
    heading.className = "changelist-form-check commit-group";
    heading.append(box, document.createTextNode(group.name));
    section.append(heading);
    for (const change of group.changes) {
      const fileBox = tickBox(`file:${change.path}`, ticked.has(change.path), (checked) => {
        setTicked(change.path, checked);
        draw();
      });
      const row = document.createElement("label");
      row.className = "changelist-form-check commit-file";
      row.dataset.testid = "commit-file";
      row.dataset.path = change.path;
      row.append(fileBox, document.createTextNode(t("commitFile", { path: change.path, description: host.describeChange(change) })));
      section.append(row);
    }
    return section;
  };

  /** What a commit in Staging mode takes: the Staged changes, which nothing here can change. */
  const stagedView = (changes: Change[]): HTMLElement => {
    const section = document.createElement("div");
    section.dataset.testid = "commit-staged";
    const heading = document.createElement("div");
    heading.className = "changelist-form-check commit-group";
    heading.textContent = t("stagedChanges");
    section.append(heading);
    for (const change of changes) {
      const row = document.createElement("div");
      row.className = "changelist-form-check commit-file";
      row.dataset.testid = "commit-file";
      row.dataset.path = change.path;
      row.textContent = t("commitFile", { path: change.path, description: host.describeChange(change) });
      section.append(row);
    }
    return section;
  };

  /** Draws the files, keeping the focus on the checkbox that had it. */
  function draw(): void {
    if (shownChanges === null) {
      return;
    }
    if (shownChanges.staging !== null) {
      const staged = shownChanges.staging.staged.changes;
      if (staged.length === 0) {
        const none = document.createElement("p");
        none.textContent = t("commitNothingStaged");
        files.replaceChildren(none);
      } else {
        files.replaceChildren(stagedView(staged));
      }
      updateSubmit();
      void prefillMessage();
      return;
    }
    const focused = files.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.tick : undefined;
    const groups: FileGroup[] = shownChanges.changelists.map((list) => ({
      key: `changelist:${list.id}`,
      testId: "commit-changelist",
      name: list.name,
      changes: list.group.changes,
    }));
    groups.push({ key: "unversioned", testId: "commit-unversioned", name: t("unversionedFiles"), changes: shownChanges.unversionedFiles.changes });
    const shown = groups.filter((group) => group.changes.length > 0);
    if (shown.length === 0) {
      const none = document.createElement("p");
      none.textContent = t("commitNothing");
      files.replaceChildren(none);
    } else {
      files.replaceChildren(...shown.map(groupView));
    }
    if (focused !== undefined) {
      [...files.querySelectorAll<HTMLElement>("input")].find((box) => box.dataset.tick === focused)?.focus();
    }
    updateSubmit();
    void prefillMessage();
  }

  /** Starts a step of committing and clears what the last one showed. False while one is going on. */
  function startCommitting(): boolean {
    if (committing) {
      return false;
    }
    committing = true;
    updateSubmit();
    result.replaceChildren();
    warning.close();
    mergeCheck.close();
    return true;
  }

  /** Commits, unless the Repository is somewhere the user should hear about first. */
  async function commitUnlessWarned(): Promise<void> {
    trace(`submit ticked=${JSON.stringify([...ticked])} amend=${amend.checked} committing=${committing} disabled=${submit.disabled}`); // TEMPORARY (#244)
    if (!startCommitting()) {
      return;
    }
    try {
      const found = await commitWarning(host.repository);
      if (found !== null) {
        warning.ask(found);
        return;
      }
    } catch (error) {
      result.replaceChildren(host.errorView(error, () => void commitUnlessWarned()));
      return;
    } finally {
      committing = false;
      updateSubmit();
    }
    await commitUnlessMergeLeavesOut();
  }

  /** Commits, unless a merge is in progress and the commit leaves out changes, which the user confirms first. */
  async function commitUnlessMergeLeavesOut(): Promise<void> {
    if (!startCommitting()) {
      return;
    }
    let leftOut: Change[];
    try {
      leftOut = await changesLeftOutOfMerge();
    } catch (error) {
      result.replaceChildren(host.errorView(error, () => void commitUnlessMergeLeavesOut()));
      return;
    } finally {
      committing = false;
      updateSubmit();
    }
    if (leftOut.length > 0) {
      mergeCheck.ask(leftOut);
      return;
    }
    await commit();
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
    const leftOut = changes.filter((change) => !ticked.has(change.path));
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
    try {
      // The panel shows only in the window of a Project.
      const project = host.project();
      if (project === null) {
        return;
      }
      /** What kept the next revert from following a commit that went through, if anything did. */
      let nextRevertFailed: unknown = null;
      trace(`commit ticked=${JSON.stringify([...ticked])} amend=${amend.checked}`); // TEMPORARY (#244)
      try {
        if (shownChanges?.staging != null) {
          await (amend.checked
            ? amendWithStaged(project, host.repository, message.value)
            : commitStaged(host.repository, message.value));
        } else {
          await (amend.checked
            ? amendLastCommit(project, host.repository, [...ticked], message.value)
            : commitFiles(host.repository, [...ticked], message.value));
        }
      } catch (error) {
        if (!isFailure(error) || error.kind !== "nextRevertFailed") {
          throw error;
        }
        nextRevertFailed = error;
      }
      // The next commit is a new one unless the user says otherwise.
      amend.checked = false;
      if ((await settings()).clearCommitMessageAfterCommit) {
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
      if (pushAfter) {
        await pushAfterCommitted();
      }
      if (nextRevertFailed !== null) {
        result.prepend(host.errorView(nextRevertFailed));
      }
    } catch (error) {
      if (isFailure(error) && error.kind === "commitIdentityMissing") {
        identity.ask(error.nameMissing, error.emailMissing);
      } else {
        result.replaceChildren(host.errorView(error, () => void commit()));
      }
    } finally {
      committing = false;
      updateSubmit();
    }
  }

  /** The push of Commit and push, once its commit went through. A failed push leaves the commit made, and offers the push again. */
  async function pushAfterCommitted(): Promise<void> {
    try {
      const after = await pushAfterCommit(host.repository);
      if (after.kind === "dialog") {
        host.openPushDialog();
      } else {
        result.textContent = t("commitAndPushPushed", { target: `${after.target.remote}/${after.target.branch}` });
        host.branchesMoved();
      }
    } catch (error) {
      result.replaceChildren(host.errorView(error, () => void pushAgain()));
      // A push that failed may still have moved remote branches.
      host.branchesMoved();
      if (isFailure(error) && error.kind === "pushRejected") {
        const target = { remote: error.remote, branch: error.branch };
        host.pushRejected(target, () => {
          result.textContent = t("commitAndPushPushed", { target: `${target.remote}/${target.branch}` });
        });
      }
    }
  }

  /** Pushes again after Commit and push failed to, holding the panel as a commit would. */
  async function pushAgain(): Promise<void> {
    if (!startCommitting()) {
      return;
    }
    try {
      await pushAfterCommitted();
    } finally {
      committing = false;
      updateSubmit();
    }
  }

  view.addEventListener("submit", (event) => {
    event.preventDefault();
    pushAfter = false;
    void commitUnlessWarned();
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
      trace(`revert ${prepared.commit} ${JSON.stringify(prepared.paths)}`); // TEMPORARY (#244)
      const listed = listedPaths(shownChanges);
      ticked = new Set(prepared.paths.filter((path) => listed.has(path)));
      amend.checked = false;
      message.value = prepared.message;
      prefilled = message.value;
      prefilledFor = "";
      prefillRequests++;
      draw();
    } catch (error) {
      if (request === revertRequests) {
        result.replaceChildren(host.errorView(error));
      }
    }
  }

  updateSubmit();
  void loadPreviousMessages();
  return {
    view,
    drawn: (changeSet) => {
      const tickedBefore = JSON.stringify([...ticked]); // TEMPORARY (#244)
      const active = changeSet.changelists.find((list) => list.active);
      const activePaths = new Set((active?.group.changes ?? []).map((change) => change.path));
      const listed = listedPaths(changeSet);
      if (active !== undefined && active.id !== activeId) {
        activeId = active.id;
        ticked = new Set(activePaths);
      } else {
        // What comes into the Active changelist is ticked, and what leaves it is not.
        [...activePaths].filter((path) => !shownActivePaths.has(path)).forEach((path) => setTicked(path, true));
        [...shownActivePaths].filter((path) => !activePaths.has(path)).forEach((path) => setTicked(path, false));
        ticked = new Set([...ticked].filter((path) => listed.has(path)));
      }
      shownActivePaths = activePaths;
      shownChanges = changeSet;
      // TEMPORARY (#244)
      const lists = changeSet.changelists.map((list) => `${list.name}${list.active ? "*" : ""}${JSON.stringify(list.group.changes.map((change) => `${change.path}:${change.status}`))}`);
      trace(
        `drawn ${lists.join(" ")} unversioned=${JSON.stringify(changeSet.unversionedFiles.changes.map((change) => change.path))} conflicts=${JSON.stringify(changeSet.conflicts.changes.map((change) => change.path))} ticked ${tickedBefore} -> ${JSON.stringify([...ticked])} amend=${amend.checked}`,
      );
      draw();
      trace(`after draw ${where()}`); // TEMPORARY (#244)
      void followRevert();
    },
  };
}

/** The paths of the files the panel can tick in `changeSet`: those of the Changelists and the Unversioned Files. */
function listedPaths(changeSet: ChangeSet): Set<string> {
  return new Set(
    [...changeSet.changelists.flatMap((list) => list.group.changes), ...changeSet.unversionedFiles.changes].map((change) => change.path),
  );
}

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
  view.append(...content, button("proceed", t("commitWarningProceed"), proceed), button("cancel", t("commitWarningCancel"), close));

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

/** A question of the form that asks for the name or email git is missing. */
interface IdentityField {
  label: HTMLLabelElement;
  input: HTMLInputElement;
}

/** A form that asks for the name or email git is missing, saves them and goes on with the commit. */
function identityForm(
  repository: Repository,
  errorView: CommitPanelHost["errorView"],
  saved: () => void,
): { view: HTMLElement; ask: (nameMissing: boolean, emailMissing: boolean) => void; close: () => void } {
  const view = document.createElement("div");
  view.className = "changelist-form";
  view.dataset.testid = "commit-identity";
  view.hidden = true;
  const explanation = document.createElement("p");
  explanation.textContent = t("commitIdentityExplanation");

  const field = (testId: string, text: string): IdentityField => {
    const input = document.createElement("input");
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.dataset.testid = testId;
    const label = document.createElement("label");
    label.append(document.createTextNode(text), input);
    return { label, input };
  };
  const name = field("commit-identity-name", t("commitIdentityName"));
  const email = field("commit-identity-email", t("commitIdentityEmail"));

  const everywhere = document.createElement("input");
  everywhere.type = "checkbox";
  everywhere.dataset.testid = "commit-identity-everywhere";
  const everywhereLabel = document.createElement("label");
  everywhereLabel.className = "changelist-form-check";
  everywhereLabel.append(everywhere, document.createTextNode(t("commitIdentityEverywhere")));

  const message = document.createElement("div");
  message.dataset.testid = "commit-identity-message";
  const save = document.createElement("button");
  save.type = "button";
  save.dataset.testid = "commit-identity-save";
  save.textContent = t("commitIdentitySave");
  view.append(explanation, name.label, email.label, everywhereLabel, message, save);

  const close = (): void => {
    view.hidden = true;
  };
  save.addEventListener("click", async () => {
    const answerTo = ({ label, input }: IdentityField): string | null => (label.hidden ? null : input.value);
    save.disabled = true;
    message.replaceChildren();
    try {
      await setCommitIdentity(repository, answerTo(name), answerTo(email), everywhere.checked);
      close();
      saved();
    } catch (error) {
      message.replaceChildren(errorView(error));
    } finally {
      save.disabled = false;
    }
  });

  // The fields are inside the form of the panel, where Enter would try the commit again.
  view.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      save.click();
    }
  });

  return {
    view,
    close,
    ask: (nameMissing, emailMissing) => {
      name.label.hidden = !nameMissing;
      email.label.hidden = !emailMissing;
      everywhere.checked = true;
      message.textContent = "";
      view.hidden = false;
      (nameMissing ? name.input : email.input).focus();
    },
  };
}
