// The changes of one Repository as the changes view lists them: its files in conflict, its Changelists or its Staged and Unstaged
// changes, its Unversioned Files and its ignored files, the form that creates and edits a Changelist, and the path of the
// Repository under them. Each group opens with a band (Group headers in DESIGN.md).

import { deletionAsks } from "./changelist-deletion";
import type { CommitTicks } from "./commit-ticks";
import type { Change, ChangeNode, ChangeSet, Changelist, StagingSide } from "./core";
import { hasShortcutKey } from "./dom";
import { emptyState } from "./empty-state";
import { NO_CHANGES } from "./empty-states";
import { errorMessage } from "./failures";
import { changedFile, fillFileRow, folderLabel } from "./file-row";
import { commentLine, groupCount } from "./group-band";
import { icon, iconButton, labelWithIcon, type IconName } from "./icons";
import { createModalDialog, modalActions, modalError, modalField } from "./modal-dialog";
import { splitRepositoryPath } from "./path-parts";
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
        symbol: "triangle-alert",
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
        symbol: "check",
        nodes: staging.staged.nodes,
        side: "staged",
      }),
      changeGroupView(actions, {
        testId: "unstaged-changes",
        name: t("unstagedChanges"),
        symbol: "circle",
        buttons: [
          stageButton("stage-all", "list-plus", "stageAll", canStageAtOnce && (hasTrackedChanges || unversionedFiles.changes.length > 0), actions.stageAll),
          stageButton("stage-tracked", "file-plus", "stageTracked", canStageAtOnce && hasTrackedChanges, actions.stageTracked),
        ],
        nodes: staging.unstaged.nodes,
        side: "unstaged",
      }),
    );
  } else {
    for (const list of changeSet.changelists) {
      view.append(changelistView(list, actions, ticks));
    }
  }
  // The ignored files are no change: with them shown and nothing else, what says there are no changes stays over their group.
  if (!hasUncommittedChanges(changeSet)) {
    view.append(emptyState(NO_CHANGES, "full", "message"));
  }
  if (unversionedFiles.nodes.length > 0) {
    // Against the index, which does not have them, in Staging mode, like the Unstaged changes above.
    view.append(
      changeGroupView(actions, {
        testId: "unversioned-files",
        name: t("unversionedFiles"),
        symbol: "circle-dashed",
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
        symbol: "circle-slash",
        nodes: ignoredFiles.nodes,
      }),
    );
  }
  return view;
}

/** Whether `changes` holds anything to commit or to resolve: the files git ignores do not count. */
export function hasUncommittedChanges(changes: ChangeSet): boolean {
  return changes.conflicts.changes.length > 0 || changes.changes.some((change) => change.status !== "ignored");
}

/**
 * The path of the Repository at `root`, at the foot of the card of its changes: its folders, which are cut from their start where
 * there is no room, then its name, whole. A screen reader gets what the path is before it.
 */
export function repositoryFoot(root: string): HTMLElement {
  const foot = document.createElement("p");
  foot.className = "repository-foot";
  const word = document.createElement("span");
  word.className = "visually-hidden";
  word.textContent = `${t("repositoryRoot")} `;
  const path = document.createElement("span");
  path.className = "repository-path";
  path.dataset.testid = "repository-root";
  path.title = root;
  const text = document.createElement("bdi");
  text.dir = "ltr";
  const { folders, name } = splitRepositoryPath(root);
  for (const [className, shown] of [["repository-folders", folders], ["repository-name", name]] as const) {
    const part = document.createElement("span");
    part.className = className;
    part.textContent = shown;
    text.append(part);
  }
  path.append(text);
  foot.append(word, path);
  return foot;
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

/**
 * An action that repeats on each Changelist: an icon button, `tooltip` its tooltip. Its accessible name, `name`, says the Changelist
 * too, which the tooltip need not, as it comes on the button, in sight of the band.
 */
function changelistIconButton(testId: string, symbol: IconName, tooltip: string, name: string, act: () => void): HTMLButtonElement {
  const button = actionButton(testId, act);
  iconButton(button, symbol, tooltip);
  button.setAttribute("aria-label", name);
  return button;
}

/** A Changelist and its changes. Any other than the Active changelist offers to become it, and to be deleted. */
function changelistView(list: Changelist, actions: ChangelistActions, ticks: CommitTicks | null): HTMLElement {
  const named = { name: list.name };
  const notes: HTMLElement[] = [];
  if (list.description !== null) {
    const description = document.createElement("span");
    description.className = "changelist-description";
    description.dataset.testid = "changelist-description";
    description.textContent = list.description;
    description.title = list.description;
    notes.push(description);
  }
  const buttons: HTMLElement[] = [];
  if (!list.active) {
    const name = t("setActiveChangelistOf", named);
    buttons.push(changelistIconButton("set-active-changelist", "circle-check", t("setActiveChangelist"), name, () => actions.setActive(list)));
  }
  buttons.push(changelistIconButton("rename-changelist", "pencil", t("renameChangelist"), t("renameChangelistOf", named), () => actions.rename(list)));
  const comment = t("commentChangelistOf", named);
  buttons.push(changelistIconButton("comment-changelist", "message-square", t("commentChangelist"), comment, () => actions.comment(list)));
  if (!list.active) {
    // Not danger: it tidies gikli's own lists (The Red Means Loss Rule). With a description or a comment, it asks first.
    const asks = deletionAsks(list);
    const tooltip = t(asks ? "deleteChangelistAsks" : "deleteChangelist");
    const name = t(asks ? "deleteChangelistAsksOf" : "deleteChangelistOf", named);
    buttons.push(changelistIconButton("delete-changelist", "trash-2", tooltip, name, () => actions.delete(list)));
  }
  const view = changeGroupView(actions, {
    testId: "changelist",
    name: list.name,
    nameTestId: "changelist-name",
    symbol: "list",
    active: list.active,
    notes,
    comment: list.comment,
    buttons,
    nodes: list.group.nodes,
    ticks,
  });
  view.dataset.active = String(list.active);
  view.dataset.name = list.name;
  view.dataset.id = list.id;
  return view;
}

/** The mark of the Active changelist, after its name. */
function activeMark(): HTMLSpanElement {
  const mark = document.createElement("span");
  mark.className = "changelist-active";
  mark.textContent = t("activeChangelist");
  mark.title = t("activeChangelistTitle");
  return mark;
}

/** The comment of a Changelist, on a line under its name: it becomes the commit message, which its tooltip says before it. */
function commentView(comment: string): HTMLDivElement {
  const view = document.createElement("div");
  view.className = "changelist-comment";
  view.dataset.testid = "changelist-comment";
  view.title = t("changelistCommentTitle", { comment });
  const text = document.createElement("span");
  text.textContent = commentLine(comment);
  view.append(icon("message-square"), text);
  return view;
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
        message.replaceChildren(errorMessage(failure.error));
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

/** A group of changes the view shows together, and what its band holds. */
interface GroupRequest {
  testId: string;
  name: string;
  nameTestId?: string;
  /** The icon of its kind, before its name. */
  symbol: IconName;
  /** Whether it is the Active changelist. */
  active?: boolean;
  /** What follows the count on the line of the name, and the comment that goes on a line under it. */
  notes?: HTMLElement[];
  comment?: string | null;
  /** The actions of the group, at the right of its band. */
  buttons?: HTMLElement[];
  nodes: ChangeNode[];
  /** The side of the index the diffs of its files show, or null to compare with HEAD. */
  side?: StagingSide | null;
  /** The files the commit takes, when the rows of the group tick them. */
  ticks?: CommitTicks | null;
}

/**
 * Changes the view shows together, under a band that names them, says how many of their files the commit takes and holds their
 * actions. The band stays at the top of what scrolls while its files do.
 */
function changeGroupView(actions: ChangelistActions, request: GroupRequest): HTMLElement {
  const { nodes } = request;
  const side = request.side ?? null;
  const ticks = request.ticks ?? null;
  const view = document.createElement("section");
  view.className = "change-group";
  view.dataset.testid = request.testId;
  view.setAttribute("aria-label", request.name);

  const header = document.createElement("div");
  header.className = "change-group-header";
  const band = document.createElement("div");
  band.className = "change-group-band";
  const files = countFiles(nodes);
  if (ticks !== null && files > 0) {
    band.append(tickBox(actions, ticks, "group", t("commitTickGroup", { name: request.name })));
  }
  const about = document.createElement("div");
  about.className = "change-group-about";
  const line = document.createElement("div");
  line.className = "change-group-line";
  const kind = document.createElement("span");
  kind.className = "change-group-icon";
  kind.append(icon(request.symbol));
  const name = document.createElement("span");
  name.className = "change-group-name";
  name.textContent = request.name;
  name.title = request.name;
  if (request.nameTestId !== undefined) {
    name.dataset.testid = request.nameTestId;
  }
  const count = document.createElement("span");
  count.className = "change-group-count";
  count.dataset.testid = "change-group-count";
  line.append(kind, name, ...(request.active === true ? [activeMark()] : []), count, ...(request.notes ?? []));
  const buttons = request.buttons ?? [];
  if (buttons.length > 0) {
    const actionsView = document.createElement("div");
    actionsView.className = "change-group-actions";
    actionsView.append(...buttons);
    line.append(actionsView);
  }
  about.append(line);
  if (request.comment !== undefined && request.comment !== null) {
    about.append(commentView(request.comment));
  }
  band.append(about);
  header.append(band);

  view.append(header, nodeList(actions, nodes, "", 0, side, ticks));
  showCount(view, files, null);
  return view;
}

/** Says in the band of the group `view` how many files it has, `ticked` of them ticked, or null where it has no boxes. */
function showCount(view: HTMLElement, files: number, ticked: number | null): void {
  const count = view.querySelector<HTMLElement>(".change-group-count");
  if (count === null) {
    return;
  }
  const said = groupCount(files, ticked);
  count.textContent = t(said.key, said.values);
  count.classList.toggle("partly", said.partly);
}

/** How many files `nodes` hold, in their folders too. */
function countFiles(nodes: ChangeNode[]): number {
  return nodes.reduce((count, node) => count + (node.kind === "folder" ? countFiles(node.children) : 1), 0);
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

/** What of a band or a folder `element` is: a box that ticks several files, or an action of a band. null for anything else. */
function keptControl(element: Element): { group: HTMLElement; kind: string; which: string } | null {
  const group = element.closest<HTMLElement>(".change-group");
  if (group === null) {
    return null;
  }
  if (element.matches(".change-group-actions button")) {
    return { group, kind: "action", which: (element as HTMLElement).dataset.testid ?? "" };
  }
  const kind = (element as HTMLElement).dataset.tick;
  if (!element.classList.contains("change-tick") || kind === undefined || kind === "file") {
    return null;
  }
  const which = kind === "folder" ? (element.closest<HTMLElement>(".change-folder")?.dataset.path ?? "") : "";
  return { group, kind, which };
}

/**
 * Which box of a folder or a group, or which action of a band, `element` is, to find it again once the rows are drawn again; null
 * for anything else.
 */
export function keptFocus(element: Element): string | null {
  const found = keptControl(element);
  return found === null ? null : JSON.stringify([found.group.dataset.testid, found.group.dataset.id ?? null, found.kind, found.which]);
}

/**
 * Puts the focus on the control in `container` that {@link keptFocus} gave `key` for. An action its band no longer offers, as Set
 * active once its Changelist is the Active one, leaves it on the first action the same band still has. One that is there and
 * disabled keeps nothing: the focus of Stage Tracked, once it has staged all it takes, is not moved to Stage All, which would
 * take the untracked files too at the next Enter. The list stays where
 * the user scrolled it: a redraw the user did not ask for, as one after a file changes on disk, does not take them back to the
 * control.
 */
export function restoreFocus(container: HTMLElement, key: string): void {
  const [testId, id, kind] = JSON.parse(key) as [string, string | null, string];
  const controls = [...container.querySelectorAll<HTMLElement>("input.change-tick, .change-group-actions button")];
  const sameAction = (control: HTMLElement): boolean => {
    const other = keptControl(control);
    const sameBand = other?.group.dataset.testid === testId && (other.group.dataset.id ?? null) === id;
    return kind === "action" && other?.kind === kind && sameBand && !control.matches(":disabled");
  };
  (controls.find((control) => keptFocus(control) === key) ?? controls.find(sameAction))?.focus({ preventScroll: true });
}

/** Shows in every box of `list` whether its files are ticked, as `ticks` holds them now, and in each band how many are. */
export function showTicks(list: HTMLElement, ticks: CommitTicks): void {
  for (const box of list.querySelectorAll<HTMLInputElement>("input.change-tick")) {
    const paths = tickedPaths(box);
    const state = ticks.stateOf(paths);
    box.checked = state === "all";
    box.indeterminate = state === "some";
    const group = box.dataset.tick === "group" ? box.closest<HTMLElement>(".change-group") : null;
    if (group !== null) {
      showCount(group, paths.length, paths.filter((path) => ticks.has(path)).length);
    }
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
  if (ticks !== null) {
    row.append(tickBox(actions, ticks, "folder", t("commitTickFolder", { path: folder.path })));
  }
  row.append(...folderLabel(folder.path));
  item.append(row, nodeList(actions, folder.children, folder.path, depth + 1, side, ticks));
  return item;
}

/**
 * A changed file, shown by its path relative to `folder`, `depth` folders down. A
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
  item.className = "list-row";
  item.dataset.testid = "change";
  item.style.setProperty("--depth", String(depth));
  if (side !== null) {
    item.dataset.side = side;
  }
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
  fillFileRow(item, changedFile(change), { folder }).dataset.testid = "change-path";
  if (side === "staged") {
    // Marked on the row itself, as a file can be on both sides.
    const staged = document.createElement("span");
    staged.className = "change-staged";
    item.append(staged);
  }
  return item;
}
