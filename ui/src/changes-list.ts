// The changes of one Repository as the changes view lists them: its files in conflict, its Changelists or its Staged and Unstaged
// changes, its Unversioned Files and its ignored files, and the form that creates and edits a Changelist.

import type { Change, ChangeNode, ChangeSet, ChangeStatus, Changelist, ConflictKind, StagingSide } from "./core";
import { hasShortcutKey, line } from "./dom";
import { describeError } from "./failures";
import { createModalDialog, modalActions, modalError, modalField } from "./modal-dialog";
import { t, type StringKey } from "./strings";

/** Puts the focus on the row in `container` of the file at `path`, if it has one. */
export function focusChangeRow(container: HTMLElement, path: string): void {
  for (const row of container.querySelectorAll<HTMLElement>('[data-testid="change"]')) {
    if (row.dataset.path === path) {
      row.focus();
    }
  }
}

/**
 * The files in conflict when there are any, then the Changelists of a Repository with their changes, or its Staged and Unstaged
 * changes in Staging mode, then Unversioned Files and the ignored files when there are any.
 */
export function changeList(changeSet: ChangeSet, actions: ChangelistActions): HTMLElement {
  const view = document.createElement("div");
  const { conflicts, unversionedFiles, ignoredFiles, staging } = changeSet;
  if (conflicts.nodes.length > 0) {
    const resolve = changelistButton("resolve-conflicts", t("conflictsResolve"), actions.resolveConflicts);
    // Staged, a conflicted file is marked resolved, as git does, so its row offers that in Staging mode.
    view.append(changeGroupView(actions, "conflicts-group", [groupName(t("conflictsGroup")), resolve], conflicts.nodes, staging !== null ? "unstaged" : null));
  }
  if (staging !== null) {
    const stageButton = (testId: string, text: StringKey, enabled: boolean, act: () => void): HTMLButtonElement => {
      const button = changelistButton(testId, t(text), act);
      button.disabled = !enabled;
      return button;
    };
    const hasTrackedChanges = staging.unstaged.changes.length > 0;
    // Staging marks a conflict resolved, markers and all, which takes a decision about each file.
    const canStageAtOnce = changeSet.conflicts.changes.length === 0;
    view.append(
      changeGroupView(actions, "staged-changes", [groupName(t("stagedChanges"))], staging.staged.nodes, "staged"),
      changeGroupView(
        actions,
        "unstaged-changes",
        [
          groupName(t("unstagedChanges")),
          stageButton("stage-all", "stageAll", canStageAtOnce && (hasTrackedChanges || unversionedFiles.changes.length > 0), actions.stageAll),
          stageButton("stage-tracked", "stageTracked", canStageAtOnce && hasTrackedChanges, actions.stageTracked),
        ],
        staging.unstaged.nodes,
        "unstaged",
      ),
    );
  } else {
    for (const list of changeSet.changelists) {
      view.append(changelistView(list, actions));
    }
  }
  if (changeSet.changes.length === 0) {
    view.append(line("message", t("noChanges")));
  }
  if (unversionedFiles.nodes.length > 0) {
    // Against the index, which does not have them, in Staging mode, like the Unstaged changes above.
    view.append(changeGroupView(actions, "unversioned-files", [groupName(t("unversionedFiles"))], unversionedFiles.nodes, staging !== null ? "unstaged" : null));
  }
  if (ignoredFiles.nodes.length > 0) {
    view.append(changeGroupView(actions, "ignored-files", [groupName(t("ignoredFiles"))], ignoredFiles.nodes));
  }
  return view;
}

/** What the user can do in the changes view of a Repository: to its Changelists, its index and its changed files. */
export interface ChangelistActions {
  setActive: (list: Changelist) => void;
  rename: (list: Changelist) => void;
  comment: (list: Changelist) => void;
  delete: (list: Changelist) => void;
  stageAll: () => void;
  stageTracked: () => void;
  /** Opens the diff of the file at `path` on `side` of the index, or against HEAD when it is null. */
  openDiff: (path: string, side: StagingSide | null) => void;
  /** Opens the conflicts dialog. */
  resolveConflicts: () => void;
}

/** A button of the changes view that manages Changelists or the index. */
export function changelistButton(testId: string, text: string, act: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button-ghost";
  button.dataset.testid = testId;
  button.textContent = text;
  button.addEventListener("click", act);
  return button;
}

/** A Changelist and its changes. Any other than the Active changelist offers to become it, and to be deleted. */
function changelistView(list: Changelist, actions: ChangelistActions): HTMLElement {
  const name = groupName(list.name);
  name.dataset.testid = "changelist-name";
  const header: HTMLElement[] = [name];
  if (list.description !== null) {
    header.push(changelistNote("changelist-description", list.description));
  }
  if (list.comment !== null) {
    header.push(changelistNote("changelist-comment", list.comment));
  }
  if (list.active) {
    const active = document.createElement("span");
    active.className = "changelist-active";
    active.textContent = t("activeChangelist");
    header.push(active);
  } else {
    header.push(changelistButton("set-active-changelist", t("setActiveChangelist"), () => actions.setActive(list)));
  }
  header.push(changelistButton("rename-changelist", t("renameChangelist"), () => actions.rename(list)));
  header.push(changelistButton("comment-changelist", t("commentChangelist"), () => actions.comment(list)));
  if (!list.active) {
    const remove = changelistButton("delete-changelist", t("deleteChangelist"), () => actions.delete(list));
    remove.classList.add("button-danger");
    header.push(remove);
  }
  const view = changeGroupView(actions, "changelist", header, list.group.nodes);
  view.dataset.active = String(list.active);
  view.dataset.name = list.name;
  view.dataset.id = list.id;
  return view;
}

/** Something the user wrote about a Changelist, shown beside its name. `kind` is its test identifier and its class. */
function changelistNote(kind: string, text: string): HTMLSpanElement {
  const note = document.createElement("span");
  note.className = `changelist-note ${kind}`;
  note.dataset.testid = kind;
  note.textContent = text;
  return note;
}

/** What the user wrote in the Changelist form. */
interface ChangelistFormAnswers {
  name: string;
  description: string;
  comment: string;
}

/** What the Changelist form asks, and what saves the answer. A field that is null is not asked. */
export interface ChangelistFormRequest {
  title: string;
  submit: string;
  name: string | null;
  description: string | null;
  comment: string | null;
  save: (answers: ChangelistFormAnswers) => Promise<unknown>;
}

/**
 * A form about a Changelist, in a modal dialog that opens when something opens the form. Once saved it closes and calls `saved`;
 * when it cannot save, it shows why.
 */
export function changelistForm(saved: () => void): { view: HTMLDialogElement; open: (request: ChangelistFormRequest) => void } {
  const form = document.createElement("form");
  form.className = "modal-form";
  const title = document.createElement("h2");
  const field = <T extends HTMLInputElement | HTMLTextAreaElement>(input: T, testId: string, text: string): { label: HTMLLabelElement; input: T } => {
    input.dataset.testid = testId;
    input.autocomplete = "off";
    return { label: modalField(text, input), input };
  };
  const name = field(document.createElement("input"), "changelist-form-name", t("changelistFormName"));
  const description = field(document.createElement("input"), "changelist-form-description", t("changelistFormDescription"));
  const comment = field(document.createElement("textarea"), "changelist-form-comment", t("changelistFormComment"));
  // A Changelist needs a name, so a form that asks for an empty one starts on it.
  name.input.setAttribute("aria-required", "true");
  const message = modalError("changelist-form-message");
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "button-primary";
  submit.dataset.testid = "changelist-form-submit";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.dataset.testid = "changelist-form-cancel";
  cancel.textContent = t("changelistFormCancel");
  form.append(title, name.label, description.label, comment.label, message, modalActions(cancel, submit));

  let request: ChangelistFormRequest | null = null;
  const modal = createModalDialog("changelist-form", form, {
    title,
    closed: () => {
      request = null;
    },
  });
  cancel.addEventListener("click", () => modal.close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (request === null) {
      return;
    }
    // The form can close while it saves, and open again for something else: what comes back is only for this request.
    const thisRequest = request;
    submit.disabled = true;
    message.textContent = "";
    try {
      await thisRequest.save({ name: name.input.value, description: description.input.value, comment: comment.input.value });
      if (request === thisRequest) {
        modal.close();
      }
      saved();
    } catch (error) {
      if (request === thisRequest) {
        message.textContent = describeError(error);
      }
    } finally {
      submit.disabled = false;
    }
  });
  return {
    view: modal.dialog,
    open: (opened) => {
      request = opened;
      title.textContent = opened.title;
      submit.textContent = opened.submit;
      const asked = [
        { field: name, value: opened.name },
        { field: description, value: opened.description },
        { field: comment, value: opened.comment },
      ];
      for (const { field: { label, input }, value } of asked) {
        label.hidden = value === null;
        input.value = value ?? "";
      }
      message.textContent = "";
      modal.open(cancel);
    },
  };
}

function groupName(text: string): HTMLSpanElement {
  const name = document.createElement("span");
  name.className = "change-group-name";
  name.textContent = text;
  return name;
}

/** Changes the view shows together, under a `header`. Their diffs show `side` of the index, or compare with HEAD when it is null. */
function changeGroupView(actions: ChangelistActions, testId: string, header: HTMLElement[], nodes: ChangeNode[], side: StagingSide | null = null): HTMLElement {
  const view = document.createElement("section");
  view.className = "change-group";
  view.dataset.testid = testId;
  const title = document.createElement("div");
  title.className = "change-group-header";
  title.append(...header);
  view.append(title, nodeList(actions, nodes, "", side));
  return view;
}

/** The rows of one folder, whose path is `folder`, or of a whole group when `folder` is "". */
function nodeList(actions: ChangelistActions, nodes: ChangeNode[], folder: string, side: StagingSide | null): HTMLUListElement {
  const list = document.createElement("ul");
  list.className = "changes";
  for (const node of nodes) {
    list.append(node.kind === "folder" ? folderItem(actions, node, side) : changeItem(actions, node, folder, side));
  }
  return list;
}

/** A folder and its rows. A folder that holds changes, not only ignored files, is highlighted. */
function folderItem(actions: ChangelistActions, folder: Extract<ChangeNode, { kind: "folder" }>, side: StagingSide | null): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "change-folder";
  item.dataset.testid = "change-folder";
  item.classList.toggle("has-changes", folder.hasChanges);
  const name = document.createElement("span");
  name.className = "folder-name";
  name.textContent = folder.path.slice(folder.path.lastIndexOf("/") + 1);
  item.append(name, nodeList(actions, folder.children, folder.path, side));
  return item;
}

/**
 * A changed file, shown by its path relative to `folder`. A double-click opens its
 * diff on `side` of the index, as do Enter and Ctrl+D, or Cmd+D on a Mac, on the row. An ignored file
 * is no change to review.
 */
function changeItem(actions: ChangelistActions, change: Change, folder: string, side: StagingSide | null): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "change";
  item.dataset.testid = "change";
  item.dataset.status = change.status;
  item.dataset.path = change.path;
  if (side !== null) {
    item.dataset.side = side;
  }
  if (change.status !== "ignored") {
    item.tabIndex = 0;
    item.addEventListener("dblclick", () => actions.openDiff(change.path, side));
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || (hasShortcutKey(event) && event.key.toLowerCase() === "d")) {
        event.preventDefault();
        actions.openDiff(change.path, side);
      }
    });
  }
  const status = document.createElement("span");
  status.className = "change-status";
  status.textContent = t(STATUS_LABELS[change.status]);
  const path = document.createElement("span");
  path.className = "change-path";
  path.dataset.testid = "change-path";
  path.title = change.path;
  path.textContent = folder === "" ? change.path : change.path.slice(folder.length + 1);
  item.append(status, path);
  const details = changeDetails(change);
  if (details.length > 0) {
    const detail = document.createElement("span");
    detail.className = "change-detail";
    detail.textContent = details.join(" · ");
    item.append(detail);
  }
  return item;
}

/** What else the view says about a change: where it came from, the conflict, the submodule. */
export function changeDetails(change: Change): string[] {
  const details: string[] = [];
  if (change.originalPath !== null) {
    details.push(t(change.status === "copied" ? "copiedFrom" : "renamedFrom", { path: change.originalPath }));
  }
  if (change.conflict !== null) {
    details.push(t(CONFLICT_LABELS[change.conflict]));
  }
  if (change.submodule !== null) {
    const state: string[] = [];
    if (change.submodule.commitChanged) {
      state.push(t("submoduleCommitChanged"));
    }
    if (change.submodule.hasTrackedChanges) {
      state.push(t("submoduleTrackedChanges"));
    }
    if (change.submodule.hasUntrackedFiles) {
      state.push(t("submoduleUntrackedFiles"));
    }
    details.push(state.length === 0 ? t("submodule") : t("submoduleWithState", { state: state.join(", ") }));
  }
  return details;
}

export const STATUS_LABELS: Record<ChangeStatus, StringKey> = {
  modified: "statusModified",
  added: "statusAdded",
  deleted: "statusDeleted",
  renamed: "statusRenamed",
  copied: "statusCopied",
  untracked: "statusUntracked",
  ignored: "statusIgnored",
  conflicted: "statusConflicted",
};

const CONFLICT_LABELS: Record<ConflictKind, StringKey> = {
  bothModified: "conflictBothModified",
  bothAdded: "conflictBothAdded",
  bothDeleted: "conflictBothDeleted",
  addedByUs: "conflictAddedByUs",
  addedByThem: "conflictAddedByThem",
  deletedByUs: "conflictDeletedByUs",
  deletedByThem: "conflictDeletedByThem",
};
