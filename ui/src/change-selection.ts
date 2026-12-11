// The selection of changes in the changes view, and the menu, the forms and the dragging that act on it.

import { addFiles, forceAddFiles, moveChanges, unstageFiles, type Change, type ChangeSet, type MoveTarget, type Repository } from "./core";
import { hasShortcutKey } from "./dom";
import { createModalDialog, modalActions, modalCheck, modalError, modalField } from "./modal-dialog";
import { createRollbackForm } from "./rollback-form";
import { t } from "./strings";

const CHANGE = '[data-testid="change"]';
const CHANGELIST = '[data-testid="changelist"]';
const STAGED_CHANGES = '[data-testid="staged-changes"]';
const UNSTAGED_CHANGES = '[data-testid="unstaged-changes"]';
const UNVERSIONED_FILES = '[data-testid="unversioned-files"]';
const IGNORED_FILES = '[data-testid="ignored-files"]';

/** The groups of rows the user can select in: rows of different groups have different actions, so they are never selected together. */
type RowGroup = "changelist" | "staged" | "unstaged" | "unversioned" | "ignored";

const ROWS_OF: Record<RowGroup, string> = {
  changelist: `${CHANGELIST} ${CHANGE}`,
  staged: `${STAGED_CHANGES} ${CHANGE}`,
  unstaged: `${UNSTAGED_CHANGES} ${CHANGE}`,
  unversioned: `${UNVERSIONED_FILES} ${CHANGE}`,
  ignored: `${IGNORED_FILES} ${CHANGE}`,
};

/** The type of what a drag of changes carries: a {@link DraggedChanges} as JSON. */
const DRAGGED_CHANGES = "application/x-gikli-changes";

interface DraggedChanges {
  root: string;
  paths: string[];
}

/** The value of the option of the move form that creates a Changelist. No Changelist has an empty identifier. */
const NEW_CHANGELIST = "";

/**
 * The root of the Repository of the last drag of changes started in this window. Only a drop can
 * read what a drag carries, and a Changelist has to know earlier whether it can take the changes.
 */
let draggedFrom: string | null = null;

/** What the selection needs from the view of the Repository around it. */
export interface ChangeSelectionHost {
  repository: Repository;
  /** Where the rows of the changes are drawn, again on every read. */
  changes: HTMLElement;
  /** Runs what acts on changes, then reads them again, and shows why when it fails. */
  run(action: () => Promise<unknown>): void;
  /** A form acted on changes, so they need reading again. */
  changed(): void;
  /** What to say about an error from the core. */
  describeError(error: unknown): string;
  /** What to say about a change besides its path. */
  describeChange(change: Change): string;
  /** Opens the history of the file at `path`. */
  showFileHistory(path: string): void;
}

export interface ChangeSelection {
  /** The menu of the selected changes, to place outside the rows. */
  menu: HTMLElement;
  /** The modal dialog that asks where the selected changes go, to place outside the rows. */
  form: HTMLDialogElement;
  /** The modal dialog that confirms a rollback of the selected changes, to place outside the rows. */
  rollbackForm: HTMLDialogElement;
  /** The rows were drawn again for `changeSet`. */
  drawn(changeSet: ChangeSet): void;
}

/** Lets the user select the changes drawn in `host.changes` and act on them. */
export function createChangeSelection(host: ChangeSelectionHost): ChangeSelection {
  const { repository, changes } = host;
  let changeSet: ChangeSet | null = null;
  let selected = new Set<string>();
  /** The group the selected rows are in. */
  let selectedGroup: RowGroup = "changelist";
  /** The row a Shift+click extends the selection from. */
  let anchor: string | null = null;

  const rowAt = (target: EventTarget | null): HTMLElement | null => (target instanceof Element ? target.closest<HTMLElement>(CHANGE) : null);
  const groupOf = (row: HTMLElement): RowGroup =>
    row.closest(CHANGELIST)
      ? "changelist"
      : row.closest(STAGED_CHANGES)
        ? "staged"
        : row.closest(UNSTAGED_CHANGES)
          ? "unstaged"
          : row.closest(UNVERSIONED_FILES)
            ? "unversioned"
            : "ignored";
  const rowsOf = (group: RowGroup): HTMLElement[] => [...changes.querySelectorAll<HTMLElement>(ROWS_OF[group])];
  const pathOf = (row: HTMLElement): string => row.dataset.path as string;

  const showSelection = (): void => {
    for (const row of changes.querySelectorAll<HTMLElement>(CHANGE)) {
      const group = groupOf(row);
      row.draggable = group === "changelist";
      row.classList.toggle("selected", group === selectedGroup && selected.has(pathOf(row)));
    }
  };
  const selectOnly = (row: HTMLElement): void => {
    selected = new Set([pathOf(row)]);
    selectedGroup = groupOf(row);
    anchor = pathOf(row);
    showSelection();
  };
  /** A menu or a drag acts on the selection, or on the row alone when it is outside the selection. */
  const includeInSelection = (row: HTMLElement): void => {
    if (groupOf(row) !== selectedGroup || !selected.has(pathOf(row))) {
      selectOnly(row);
    }
  };

  changes.addEventListener("click", (event) => {
    const row = rowAt(event.target);
    // The box of a row ticks the file for the commit, and leaves the selection as it is.
    if (row === null || (event.target instanceof HTMLInputElement && event.target.type === "checkbox")) {
      return;
    }
    if (groupOf(row) !== selectedGroup) {
      selectOnly(row);
      return;
    }
    const path = pathOf(row);
    if (event.shiftKey && anchor !== null) {
      const paths = rowsOf(selectedGroup).map(pathOf);
      const from = paths.indexOf(anchor);
      const to = paths.indexOf(path);
      selected = new Set(from === -1 ? [path] : paths.slice(Math.min(from, to), Math.max(from, to) + 1));
      anchor = from === -1 ? path : anchor;
      showSelection();
    } else if (hasShortcutKey(event)) {
      if (!selected.delete(path)) {
        selected.add(path);
      }
      anchor = path;
      showSelection();
    } else {
      selectOnly(row);
    }
  });

  const form = moveForm(host);
  const rollback = createRollbackForm({
    repository,
    describeChange: host.describeChange,
    rolledBack: host.changed,
    describeError: host.describeError,
  });

  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.dataset.testid = "change-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  /** The row the menu was opened on, which gets the focus back. */
  let menuRow: HTMLElement | null = null;
  const closeMenu = (): void => {
    menu.hidden = true;
  };
  // So that clicking the item does not take the focus from it, which would close the menu first.
  menu.addEventListener("mousedown", (event) => event.preventDefault());
  menu.addEventListener("focusout", (event) => {
    if (!(event.relatedTarget instanceof Node && menu.contains(event.relatedTarget))) {
      closeMenu();
    }
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeMenu();
      menuRow?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = [...menu.children] as HTMLElement[];
      const from = items.indexOf(document.activeElement as HTMLElement);
      items[(from + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    }
  });
  /**
   * An item of the menu, which runs `act` on the selected paths. The focus goes back to the row the menu was opened on, and so
   * does it from a form the item opens, once the form closes: `backToRow` finds the row again if the rows were drawn again.
   */
  const menuItem = (testId: string, text: string, act: (paths: string[], backToRow: () => HTMLElement | null) => void): HTMLButtonElement => {
    const item = document.createElement("button");
    item.type = "button";
    item.dataset.testid = testId;
    item.setAttribute("role", "menuitem");
    item.textContent = text;
    item.addEventListener("click", () => {
      const path = menuRow?.dataset.path;
      const group = selectedGroup;
      const backToRow = (): HTMLElement | null => rowsOf(group).find((drawn) => pathOf(drawn) === path) ?? null;
      // The row as drawn now: a read since the menu opened can have drawn the rows again.
      backToRow()?.focus();
      closeMenu();
      // A read since the menu opened can have found that nothing selected is a change any more.
      if (selected.size > 0) {
        act([...selected], backToRow);
      }
    });
    return item;
  };
  /** The item that shows the history of the file of the row the menu was opened on. */
  const historyItem = (): HTMLButtonElement =>
    menuItem("show-file-history", t("showFileHistory"), () => {
      const path = menuRow?.dataset.path;
      if (path !== undefined) {
        host.showFileHistory(path);
      }
    });
  // A file git does not track yet has no history.
  const itemsOf: Record<RowGroup, HTMLButtonElement[]> = {
    changelist: [
      menuItem("move-to-another-changelist", t("moveToAnotherChangelist"), (paths, backToRow) => {
        if (changeSet !== null) {
          form.open(changeSet, paths, backToRow);
        }
      }),
      menuItem("rollback-changes", t("rollbackMenu"), (paths, backToRow) => rollback.open(paths, null, backToRow)),
      historyItem(),
    ],
    staged: [
      menuItem("unstage-files", t("unstageFiles"), (paths) => host.run(() => unstageFiles(repository, paths))),
      menuItem("rollback-changes", t("rollbackMenu"), (paths, backToRow) => rollback.open(paths, "staged", backToRow)),
      historyItem(),
    ],
    unstaged: [
      menuItem("stage-files", t("stageFiles"), (paths) => host.run(() => addFiles(repository, paths))),
      menuItem("rollback-changes", t("rollbackMenu"), (paths, backToRow) => rollback.open(paths, "unstaged", backToRow)),
      historyItem(),
    ],
    unversioned: [menuItem("add-to-git", t("addToGit"), (paths) => host.run(() => addFiles(repository, paths)))],
    ignored: [menuItem("force-add-to-git", t("forceAddToGit"), (paths) => host.run(() => forceAddFiles(repository, paths)))],
  };
  changes.addEventListener("contextmenu", (event) => {
    const row = rowAt(event.target);
    if (row === null) {
      return;
    }
    event.preventDefault();
    includeInSelection(row);
    menuRow = row;
    const items = itemsOf[selectedGroup];
    menu.replaceChildren(...items);
    menu.hidden = false;
    menu.style.left = `${Math.min(event.clientX, window.innerWidth - menu.offsetWidth)}px`;
    menu.style.top = `${Math.min(event.clientY, window.innerHeight - menu.offsetHeight)}px`;
    items[0]?.focus();
  });

  changes.addEventListener("dragstart", (event) => {
    const row = rowAt(event.target);
    // Only a change in a Changelist has somewhere to move from.
    if (row === null || groupOf(row) !== "changelist" || event.dataTransfer === null) {
      return;
    }
    includeInSelection(row);
    draggedFrom = repository.root;
    const dragged: DraggedChanges = { root: repository.root, paths: [...selected] };
    event.dataTransfer.setData(DRAGGED_CHANGES, JSON.stringify(dragged));
    event.dataTransfer.effectAllowed = "move";
  });

  let dropTarget: HTMLElement | null = null;
  const markDropTarget = (list: HTMLElement | null): void => {
    dropTarget?.classList.remove("drop-target");
    list?.classList.add("drop-target");
    dropTarget = list;
  };
  /** The Changelist under a drag of changes, if that is what `event` is. */
  const changelistUnderDrag = (event: DragEvent): HTMLElement | null =>
    event.dataTransfer?.types.includes(DRAGGED_CHANGES) && draggedFrom === repository.root && event.target instanceof Element
      ? event.target.closest<HTMLElement>(CHANGELIST)
      : null;

  changes.addEventListener("dragover", (event) => {
    const list = changelistUnderDrag(event);
    markDropTarget(list);
    if (list !== null && event.dataTransfer !== null) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    }
  });
  changes.addEventListener("dragleave", (event) => {
    if (!(event.relatedTarget instanceof Node && changes.contains(event.relatedTarget))) {
      markDropTarget(null);
    }
  });
  changes.addEventListener("dragend", () => markDropTarget(null));
  changes.addEventListener("drop", (event) => {
    markDropTarget(null);
    const list = changelistUnderDrag(event);
    if (list === null || event.dataTransfer === null) {
      return;
    }
    event.preventDefault();
    const dragged = JSON.parse(event.dataTransfer.getData(DRAGGED_CHANGES)) as DraggedChanges;
    // From a window of another Project, as draggedFrom only knows about this window.
    if (dragged.root === repository.root) {
      const target: MoveTarget = { kind: "changelist", id: list.dataset.id as string };
      host.run(() => moveChanges(repository, dragged.paths, target, false));
    }
  });

  return {
    menu,
    form: form.view,
    rollbackForm: rollback.view,
    drawn: (drawnSet) => {
      changeSet = drawnSet;
      const paths = new Set(rowsOf(selectedGroup).map(pathOf));
      selected = new Set([...selected].filter((path) => paths.has(path)));
      showSelection();
    },
  };
}

/** A form that asks where changes go, in a modal dialog that opens when something opens the form. When it cannot move them, it shows why. */
function moveForm(host: ChangeSelectionHost): {
  view: HTMLDialogElement;
  open: (changeSet: ChangeSet, paths: string[], returnTo: () => HTMLElement | null) => void;
} {
  const form = document.createElement("form");
  form.className = "modal-form";
  const title = document.createElement("h2");
  title.textContent = t("moveFormTitle");

  const targetSelect = document.createElement("select");
  targetSelect.dataset.testid = "move-form-target";
  const targetLabel = modalField(t("moveFormTarget"), targetSelect);

  const name = document.createElement("input");
  name.type = "text";
  name.dataset.testid = "move-form-name";
  name.autocomplete = "off";
  // A new Changelist needs a name, so the form starts on it when "New Changelist…" is chosen to begin with.
  name.setAttribute("aria-required", "true");
  const nameLabel = modalField(t("moveFormName"), name);

  const makeActive = document.createElement("input");
  makeActive.type = "checkbox";
  makeActive.dataset.testid = "move-form-make-active";
  const makeActiveLabel = modalCheck(makeActive, t("moveFormMakeActive"));

  const message = modalError("move-form-message");
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "button-primary";
  submit.dataset.testid = "move-form-submit";
  submit.textContent = t("moveFormMove");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.dataset.testid = "move-form-cancel";
  cancel.textContent = t("changelistFormCancel");
  form.append(title, targetLabel, nameLabel, makeActiveLabel, message, modalActions(cancel, submit));

  const showName = (): void => {
    nameLabel.hidden = targetSelect.value !== NEW_CHANGELIST;
  };
  targetSelect.addEventListener("change", showName);

  let moving: string[] | null = null;
  const modal = createModalDialog("move-form", form, {
    title,
    closed: () => {
      moving = null;
    },
  });
  cancel.addEventListener("click", () => modal.close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (moving === null) {
      return;
    }
    const target: MoveTarget =
      targetSelect.value === NEW_CHANGELIST ? { kind: "newChangelist", name: name.value } : { kind: "changelist", id: targetSelect.value };
    // The form can close while the move runs, and open again for other changes: what comes back is only for this opening.
    const thisMove = moving;
    submit.disabled = true;
    message.textContent = "";
    try {
      await moveChanges(host.repository, thisMove, target, makeActive.checked);
      if (moving === thisMove) {
        modal.close();
      }
      host.changed();
    } catch (error) {
      if (moving === thisMove) {
        message.textContent = host.describeError(error);
      }
    } finally {
      submit.disabled = false;
    }
  });
  return {
    view: modal.dialog,
    open: (changeSet, paths, returnTo) => {
      moving = paths;
      const options = changeSet.changelists.map((list) => new Option(list.name, list.id));
      targetSelect.replaceChildren(...options, new Option(t("moveFormNewChangelist"), NEW_CHANGELIST));
      // A move is away from the Changelists the changes are in.
      const elsewhere = changeSet.changelists.find((list) => !list.group.changes.some((change) => paths.includes(change.path)));
      targetSelect.value = elsewhere?.id ?? NEW_CHANGELIST;
      name.value = "";
      makeActive.checked = false;
      message.textContent = "";
      showName();
      modal.open(cancel, returnTo);
    },
  };
}
