// The changes of one Repository as the changes view lists them: its files in conflict, its Changelists or its Staged and Unstaged
// changes, its Unversioned Files and its ignored files, and the form that creates and edits a Changelist. Each group is drawn as
// a line, its files the stations along it (the Changelist line of DESIGN.md).

import { changelistLanes, stationRows } from "./changelist-line";
import type { CommitTicks } from "./commit-ticks";
import type { Change, ChangeNode, ChangeSet, ChangeStatus, Changelist, ConflictKind, StagingSide } from "./core";
import { hasShortcutKey, pathNodes } from "./dom";
import { emptyState } from "./empty-state";
import { NO_CHANGES } from "./empty-states";
import { describeError } from "./failures";
import { iconButton, labelWithIcon, type IconName } from "./icons";
import { createModalDialog, modalActions, modalError, modalField } from "./modal-dialog";
import { t, type StringKey } from "./strings";
import type { ClosingTab } from "./tab-lifecycle";

const CHANGE = '[data-testid="change"]';

/** Puts the focus on the row in `container` of the file at `path`, if it has one. */
export function focusChangeRow(container: HTMLElement, path: string): void {
  for (const row of container.querySelectorAll<HTMLElement>(CHANGE)) {
    if (row.dataset.path === path) {
      row.focus();
    }
  }
}

/**
 * The files in conflict when there are any, then the Changelists of a Repository with their changes, or its Staged and Unstaged
 * changes in Staging mode, then Unversioned Files and the ignored files when there are any. Outside Staging mode each file of a
 * Changelist or of Unversioned Files has the box that ticks it for the commit, as in JetBrains IDEs.
 */
export function changeList(changeSet: ChangeSet, actions: ChangelistActions): HTMLElement {
  const view = document.createElement("div");
  view.className = "change-list";
  const { conflicts, unversionedFiles, ignoredFiles, staging } = changeSet;
  const ticks = staging === null ? actions.ticks : null;
  if (conflicts.nodes.length > 0) {
    const resolve = cardButton("resolve-conflicts", "git-merge", t("conflictsResolve"), actions.resolveConflicts);
    // In Staging mode a conflicted file opens its diff on the unstaged side, where the core compares it with HEAD.
    view.append(
      changeGroupView(actions, {
        testId: "conflicts-group",
        name: t("conflictsGroup"),
        line: { color: "status-conflicted", bullet: "conflicts" },
        buttons: [resolve],
        nodes: conflicts.nodes,
        side: staging !== null ? "unstaged" : null,
      }),
    );
  }
  if (staging !== null) {
    const stageButton = (testId: string, symbol: IconName, text: StringKey, enabled: boolean, act: () => void): HTMLButtonElement => {
      const button = cardButton(testId, symbol, t(text), act);
      button.disabled = !enabled;
      return button;
    };
    const hasTrackedChanges = staging.unstaged.changes.length > 0;
    // Staging marks a conflict resolved, markers and all, which takes a decision about each file.
    const canStageAtOnce = changeSet.conflicts.changes.length === 0;
    view.append(
      changeGroupView(actions, {
        testId: "staged-changes",
        name: t("stagedChanges"),
        line: { color: "ink-muted", bullet: "neutral" },
        nodes: staging.staged.nodes,
        side: "staged",
      }),
      changeGroupView(actions, {
        testId: "unstaged-changes",
        name: t("unstagedChanges"),
        line: { color: "ink-muted", bullet: "neutral-outlined" },
        buttons: [
          stageButton("stage-all", "list-plus", "stageAll", canStageAtOnce && (hasTrackedChanges || unversionedFiles.changes.length > 0), actions.stageAll),
          stageButton("stage-tracked", "file-plus", "stageTracked", canStageAtOnce && hasTrackedChanges, actions.stageTracked),
        ],
        nodes: staging.unstaged.nodes,
        side: "unstaged",
      }),
    );
  } else {
    const lanes = changelistLanes(changeSet.changelists);
    for (const list of changeSet.changelists) {
      view.append(changelistView(list, lanes.get(list.id) ?? 1, actions, ticks));
    }
  }
  if (changeSet.changes.length === 0) {
    view.append(emptyState(NO_CHANGES, "full", "message"));
  }
  if (unversionedFiles.nodes.length > 0) {
    // Against the index, which does not have them, in Staging mode, like the Unstaged changes above.
    view.append(
      changeGroupView(actions, {
        testId: "unversioned-files",
        name: t("unversionedFiles"),
        line: { color: "status-untracked", bullet: "outlined", dashed: true },
        nodes: unversionedFiles.nodes,
        side: staging !== null ? "unstaged" : null,
        ticks,
      }),
    );
  }
  if (ignoredFiles.nodes.length > 0) {
    view.append(
      changeGroupView(actions, {
        testId: "ignored-files",
        name: t("ignoredFiles"),
        line: { color: "status-ignored", bullet: "outlined", dashed: true },
        nodes: ignoredFiles.nodes,
      }),
    );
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
  /** The files the commit takes, which the rows tick outside Staging mode. */
  ticks: CommitTicks;
  /** The user ticked or unticked files in the rows. */
  ticked: () => void;
}

/** A button on a card of Changes that runs `act`. */
function actionButton(testId: string, act: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.testid = testId;
  button.addEventListener("click", act);
  return button;
}

/** An action of a group of changes: a ghost button, its icon before its word. */
function cardButton(testId: string, symbol: IconName, text: string, act: () => void): HTMLButtonElement {
  const button = actionButton(testId, act);
  button.className = "button-ghost";
  labelWithIcon(button, symbol, text);
  return button;
}

/** An action that repeats on each Changelist: an icon button, `name` its accessible name and its tooltip. */
function changelistIconButton(testId: string, symbol: IconName, name: string, act: () => void): HTMLButtonElement {
  const button = actionButton(testId, act);
  iconButton(button, symbol, name);
  return button;
}

/** A Changelist and its changes, on the line of `lane`. Any other than the Active changelist offers to become it, and to be deleted. */
function changelistView(list: Changelist, lane: number, actions: ChangelistActions, ticks: CommitTicks | null): HTMLElement {
  const notes: HTMLElement[] = [];
  if (list.active) {
    const active = document.createElement("span");
    active.className = "changelist-active";
    active.textContent = t("activeChangelist");
    notes.push(active);
  }
  if (list.description !== null) {
    notes.push(changelistNote("changelist-description", list.description));
  }
  const buttons: HTMLElement[] = [];
  if (!list.active) {
    buttons.push(changelistIconButton("set-active-changelist", "circle-check", t("setActiveChangelist"), () => actions.setActive(list)));
  }
  buttons.push(changelistIconButton("rename-changelist", "pencil", t("renameChangelist"), () => actions.rename(list)));
  buttons.push(changelistIconButton("comment-changelist", "message-square", t("commentChangelist"), () => actions.comment(list)));
  if (!list.active) {
    // Not danger: its changes go to the Active changelist, so nothing is lost.
    buttons.push(changelistIconButton("delete-changelist", "trash-2", t("deleteChangelist"), () => actions.delete(list)));
  }
  const view = changeGroupView(actions, {
    testId: "changelist",
    name: list.name,
    nameTestId: "changelist-name",
    line: { color: `lane-${lane}`, bullet: "filled" },
    notes,
    below: list.comment === null ? [] : [changelistNote("changelist-comment", list.comment)],
    buttons,
    nodes: list.group.nodes,
    ticks,
  });
  view.dataset.active = String(list.active);
  view.dataset.name = list.name;
  view.dataset.id = list.id;
  return view;
}

/** Something the user wrote about a Changelist, shown in its header. `kind` is its test identifier and its class. */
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
export function changelistForm(saved: () => void, tab: ClosingTab): { view: HTMLDialogElement; open: (request: ChangelistFormRequest) => void } {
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
    let failure: { error: unknown } | null = null;
    try {
      await thisRequest.save({ name: name.input.value, description: description.input.value, comment: comment.input.value });
    } catch (error) {
      failure = { error };
    }
    tab.whenOpen(() => {
      submit.disabled = false;
      if (failure === null) {
        if (request === thisRequest) {
          modal.close();
        }
        saved();
      } else if (request === thisRequest) {
        message.textContent = describeError(failure.error);
      }
    });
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

/**
 * How a group draws its line: the colour token of the line, its stations and its bullet; how the bullet is drawn (filled in the
 * colour as a Changelist, outlined as a line not built yet, neutral where the group is no Changelist); and whether it is dashed.
 */
interface GroupLine {
  color: string;
  bullet: "filled" | "outlined" | "conflicts" | "neutral" | "neutral-outlined";
  dashed?: boolean;
}

/** A group of changes the view shows together, and what its header holds. */
interface GroupRequest {
  testId: string;
  name: string;
  nameTestId?: string;
  line: GroupLine;
  /** What follows the name on its row, and what goes under the header's row. */
  notes?: HTMLElement[];
  below?: HTMLElement[];
  /** The actions of the group, at the right of its header. */
  buttons?: HTMLElement[];
  nodes: ChangeNode[];
  /** The side of the index the diffs of its files show, or null to compare with HEAD. */
  side?: StagingSide | null;
  /** The files the commit takes, when the rows of the group tick them. */
  ticks?: CommitTicks | null;
}

/** Changes the view shows together, under a header that names them with a line bullet, as the stations along their line. */
function changeGroupView(actions: ChangelistActions, request: GroupRequest): HTMLElement {
  const { nodes, line: groupLine } = request;
  const side = request.side ?? null;
  const ticks = request.ticks ?? null;
  const view = document.createElement("section");
  view.className = "change-group";
  view.dataset.testid = request.testId;
  view.dataset.bullet = groupLine.bullet;
  view.style.setProperty("--label-lane", `var(--${groupLine.color})`);
  view.setAttribute("aria-label", request.name);

  const header = document.createElement("div");
  header.className = "change-group-header";
  const files = countFiles(nodes);
  header.append(ticks !== null && files > 0 ? tickBox(actions, ticks, "group", t("commitTickGroup", { name: request.name })) : tickSpace());
  const name = document.createElement("span");
  name.className = "change-group-name";
  name.textContent = request.name;
  name.title = request.name;
  if (request.nameTestId !== undefined) {
    name.dataset.testid = request.nameTestId;
  }
  header.append(name, ...(request.notes ?? []));
  if (files > 0) {
    const count = document.createElement("span");
    count.className = "change-group-count";
    count.textContent = files === 1 ? t("changeCountOne") : t("changeCountMany", { count: String(files) });
    header.append(count);
  }
  const buttons = request.buttons ?? [];
  if (buttons.length > 0) {
    const actionsView = document.createElement("div");
    actionsView.className = "change-group-actions";
    actionsView.append(...buttons);
    header.append(actionsView);
  }
  header.append(...(request.below ?? []));

  const list = nodeList(actions, nodes, "", 0, side, ticks);
  // The line runs from the station of the first file to that of the last; the rows are all as high, so it is placed by them.
  const stations = stationRows(nodes);
  if (stations !== null && stations.last > stations.first) {
    list.classList.add("has-line");
    list.classList.toggle("dashed", groupLine.dashed === true);
    list.style.setProperty("--line-from", String(stations.first));
    list.style.setProperty("--line-to", String(stations.last));
  }
  view.append(header, list);
  return view;
}

/** How many files `nodes` hold, in their folders too. */
function countFiles(nodes: ChangeNode[]): number {
  return nodes.reduce((count, node) => count + (node.kind === "folder" ? countFiles(node.children) : 1), 0);
}

/** The room of a box that ticks files, where a header or a folder has none, so that what follows lines up. */
function tickSpace(): HTMLSpanElement {
  const space = document.createElement("span");
  space.className = "change-tick-space";
  return space;
}

/**
 * A box that ticks files for the commit, or unticks them: the file of its row, the files of a folder or those of a group, after
 * `kind`. {@link showTicks} shows whether they are ticked, once the box is in the rows and after every change.
 */
function tickBox(actions: ChangelistActions, ticks: CommitTicks, kind: "file" | "folder" | "group", label: string): HTMLInputElement {
  const box = document.createElement("input");
  box.type = "checkbox";
  box.className = "change-tick";
  box.dataset.tick = kind;
  box.dataset.testid = kind === "file" ? "commit-tick" : `commit-tick-${kind}`;
  box.setAttribute("aria-label", label);
  box.addEventListener("change", () => {
    ticks.set(tickedPaths(box), box.checked);
    const list = box.closest<HTMLElement>(".change-list");
    if (list !== null) {
      showTicks(list, ticks);
    }
    actions.ticked();
  });
  return box;
}

/** The paths of the files a box ticks: its row's, or those of the rows in its folder or in its group. */
function tickedPaths(box: HTMLInputElement): string[] {
  const kind = box.dataset.tick;
  const scope = box.closest(kind === "file" ? CHANGE : kind === "folder" ? ".change-folder" : ".change-group");
  if (scope === null) {
    return [];
  }
  const rows = kind === "file" ? [scope] : [...scope.querySelectorAll(CHANGE)];
  return rows.map((row) => (row as HTMLElement).dataset.path as string);
}

/** Which box of a folder or a group `element` is, to find it again once the rows are drawn again; null for anything else. */
export function tickFocus(element: HTMLElement): string | null {
  if (!(element instanceof HTMLInputElement) || !element.classList.contains("change-tick") || element.dataset.tick === "file") {
    return null;
  }
  const group = element.closest<HTMLElement>(".change-group");
  const folder = element.dataset.tick === "folder" ? (element.closest<HTMLElement>(".change-folder")?.dataset.path ?? "") : "";
  return JSON.stringify([group?.dataset.testid, group?.dataset.id ?? null, element.dataset.tick, folder]);
}

/** Puts the focus on the box in `container` that {@link tickFocus} gave `key` for, if it is still there. */
export function focusTick(container: HTMLElement, key: string): void {
  [...container.querySelectorAll<HTMLInputElement>("input.change-tick")].find((box) => tickFocus(box) === key)?.focus();
}

/** Shows in every box of `list` whether its files are ticked, as `ticks` holds them now. */
export function showTicks(list: HTMLElement, ticks: CommitTicks): void {
  for (const box of list.querySelectorAll<HTMLInputElement>("input.change-tick")) {
    const state = ticks.stateOf(tickedPaths(box));
    box.checked = state === "all";
    box.indeterminate = state === "some";
  }
}

/** The rows of one folder, whose path is `folder` and which is `depth` folders down, or of a whole group when `folder` is "". */
function nodeList(
  actions: ChangelistActions,
  nodes: ChangeNode[],
  folder: string,
  depth: number,
  side: StagingSide | null,
  ticks: CommitTicks | null,
): HTMLUListElement {
  const list = document.createElement("ul");
  list.className = "changes";
  for (const node of nodes) {
    list.append(node.kind === "folder" ? folderItem(actions, node, depth, side, ticks) : changeItem(actions, node, folder, depth, side, ticks));
  }
  return list;
}

/** A folder and its rows, `depth` folders down. A folder that holds changes, not only ignored files, is highlighted. */
function folderItem(
  actions: ChangelistActions,
  folder: Extract<ChangeNode, { kind: "folder" }>,
  depth: number,
  side: StagingSide | null,
  ticks: CommitTicks | null,
): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "change-folder";
  item.dataset.testid = "change-folder";
  item.dataset.path = folder.path;
  item.classList.toggle("has-changes", folder.hasChanges);
  const row = document.createElement("div");
  row.className = "change-folder-row";
  row.style.setProperty("--depth", String(depth));
  const name = document.createElement("span");
  name.className = "folder-name";
  name.textContent = folder.path.slice(folder.path.lastIndexOf("/") + 1);
  name.title = folder.path;
  row.append(ticks !== null ? tickBox(actions, ticks, "folder", t("commitTickFolder", { path: folder.path })) : tickSpace(), name);
  item.append(row, nodeList(actions, folder.children, folder.path, depth + 1, side, ticks));
  return item;
}

/**
 * A changed file, shown by its path relative to `folder`, `depth` folders down, with its station on the line of its group. A
 * double-click opens its diff on `side` of the index, as do Enter and Ctrl+D, or Cmd+D on a Mac, on the row; Space on the row
 * ticks it for the commit, or unticks it, where it has a box. An ignored file is no change to review.
 */
function changeItem(
  actions: ChangelistActions,
  change: Change,
  folder: string,
  depth: number,
  side: StagingSide | null,
  ticks: CommitTicks | null,
): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "change list-row";
  item.dataset.testid = "change";
  item.dataset.status = change.status;
  item.dataset.path = change.path;
  item.style.setProperty("--depth", String(depth));
  if (side !== null) {
    item.dataset.side = side;
  }
  const station = document.createElement("span");
  station.className = "change-station";
  item.append(station);
  let box: HTMLInputElement | null = null;
  if (ticks !== null) {
    box = tickBox(actions, ticks, "file", t("commitTickFile", { path: change.path }));
    // The row is the stop of the Tab key, and Space on it ticks, so a file takes one stop and not two. A click on the box
    // leaves the focus on the row, so its keys still work.
    box.tabIndex = -1;
    box.addEventListener("mousedown", (event) => {
      event.preventDefault();
      item.focus();
    });
    item.append(box);
  } else {
    item.append(tickSpace());
  }
  if (change.status !== "ignored") {
    item.tabIndex = 0;
    item.addEventListener("dblclick", (event) => {
      if (event.target !== box) {
        actions.openDiff(change.path, side);
      }
    });
    item.addEventListener("keydown", (event) => {
      if (event.target !== item) {
        return;
      }
      if (event.key === "Enter" || (hasShortcutKey(event) && event.key.toLowerCase() === "d")) {
        event.preventDefault();
        actions.openDiff(change.path, side);
      } else if (event.key === " " && box !== null) {
        event.preventDefault();
        box.click();
      }
    });
  }
  const path = document.createElement("span");
  path.className = "change-path";
  path.dataset.testid = "change-path";
  path.title = change.path;
  path.textContent = folder === "" ? change.path : change.path.slice(folder.length + 1);
  item.append(path);
  const details = changeDetails(change);
  if (details.length > 0) {
    const detail = document.createElement("span");
    detail.className = "change-detail";
    // Where it was moved from is a path, which breaks only after a separator.
    detail.append(...pathNodes(details.join(" · "), change.originalPath === null ? [] : [change.originalPath]));
    detail.title = detail.textContent!;
    item.append(detail);
  }
  // The status at the right, in its colour, as a word: the colour only confirms it.
  const status = document.createElement("span");
  status.className = "change-status";
  status.textContent = t(STATUS_LABELS[change.status]);
  item.append(status);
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
